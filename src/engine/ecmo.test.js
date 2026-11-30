import { describe, it, expect } from 'vitest';
import {
  maxDrainFlow, ecmoFlowState, recirculationFraction, arterialOxygenWithEcmo, recirculationFromSaturations,
  postOxygenatorPo2, sweepVentilation, drainPressure, DRAIN_SIZES,
} from './ecmo.js';
import { arterialOxygen, alveolarPO2, o2ContentAtPo2, paco2Steady } from './gasExchange.js';
import { deriveVitals, advanceSlowState } from './gasDynamics.js';
import { getScenario } from '../scenarios/index.js';
import { initialPbSettings } from '../ui/vent/pb980/scenarioSettings.js';
import { toEngineSettings } from '../ui/vent/pb980/settingsMap.js';
import { createState, run } from './simulator.js';
import { jump } from './clock.js';
import { GAS, relErr } from './testHelpers.js';

const femIJ = (over = {}) => ({ config: 'femIJ', drainFr: 25, returnFr: 19, tipDistance: 15, dlAligned: true, flowSet: 4.5, sweep: 4, fdo2: 1.0, ...over });

describe('ecmo：流れ', () => {
  it('引ける最大の流量は、脱血カニューレが太いほど大きい（21 Fr で 4.5 L/min）', () => {
    expect(maxDrainFlow(femIJ({ drainFr: 21 }))).toBeCloseTo(4.5, 10);
    let previous = 0;
    for (const fr of DRAIN_SIZES) {
      const q = maxDrainFlow(femIJ({ drainFr: fr }));
      expect(q).toBeGreaterThan(previous);
      previous = q;
    }
    expect(maxDrainFlow(femIJ({ config: 'dl', drainFr: 31 }))).toBeLessThan(maxDrainFlow(femIJ({ drainFr: 25 })));
  });

  it('設定した流量が最大を超えると脱血不良になり、実際の流量が下がり、脱血圧が大きく下がる', () => {
    const ok = ecmoFlowState(femIJ({ drainFr: 21, flowSet: 4.0 }), 5);
    const over = ecmoFlowState(femIJ({ drainFr: 21, flowSet: 5.5 }), 5);
    expect(ok.insufficient).toBe(false);
    expect(ok.flow).toBe(4.0);
    expect(over.insufficient).toBe(true);
    expect(over.flow).toBeCloseTo(4.5 * 0.9, 10);
    expect(over.drainPressure).toBeLessThan(ok.drainPressure);
    expect(drainPressure(4.5, 4.5, false)).toBeCloseTo(-100, 10);
  });

  it('再循環率：先端が近いほど多く、流量が心拍出量に近づくほど多く、大腿－大腿は大腿－内頸より多い', () => {
    const at = (over, flow = 4, co = 6) => recirculationFraction(femIJ(over), flow, co);
    expect(at({ tipDistance: 5 })).toBeGreaterThan(at({ tipDistance: 15 }));
    expect(at({ tipDistance: 15 })).toBeGreaterThan(at({ tipDistance: 25 }));
    expect(at({ tipDistance: 15 }, 5.5)).toBeGreaterThan(at({ tipDistance: 15 }, 3));
    expect(at({ config: 'femFem', tipDistance: 15 })).toBeGreaterThan(at({ tipDistance: 15 }));
    expect(at({ config: 'dl', dlAligned: false })).toBeGreaterThan(at({ config: 'dl', dlAligned: true }));
    expect(at({ tipDistance: 0 }, 10, 3)).toBeLessThanOrEqual(0.9);
  });

  it('有効な血流量 = 流量 ×（1 − 再循環率）。心拍出量を超えない', () => {
    const s = ecmoFlowState(femIJ(), 6);
    expect(s.effectiveFlow).toBeCloseTo(s.flow * (1 - s.recirculation), 10);
    expect(ecmoFlowState(femIJ({ flowSet: 6, tipDistance: 40 }), 3).effectiveFlow).toBeLessThanOrEqual(3);
  });
});

describe('ecmo：酸素化', () => {
  const base = { pAO2: alveolarPO2(0.4, 40), hb: 12, vo2: 250, co: 5 };
  const flowState = (effectiveFlow, recirculation = 0) => ({ effectiveFlow, recirculation });

  it('有効な血流量が 0 なら、ECMO なしと同じ', () => {
    const a = arterialOxygenWithEcmo({ ...base, shunt: 0.3 }, femIJ(), flowState(0));
    const b = arterialOxygen({ ...base, shunt: 0.3 });
    expect(a.ca).toBeCloseTo(b.ca, 10);
    expect(a.cv).toBeCloseTo(b.cv, 10);
  });

  // 肺がまったく働かない（シャント率 1 に近い）とき：Ca = Cpost −（1 − a）÷ a × 動静脈の差。a = 有効な血流量 ÷ 心拍出量
  it('肺が働かないとき：有効な血流量が心拍出量と同じなら Ca = Cpost。半分なら Ca = Cpost − 動静脈の差', () => {
    const cPost = o2ContentAtPo2(12, postOxygenatorPo2(1.0));
    const d = 250 / (5 * 10);
    const all = arterialOxygenWithEcmo({ ...base, shunt: 0.95 }, femIJ(), flowState(5));
    const half = arterialOxygenWithEcmo({ ...base, shunt: 0.95 }, femIJ(), flowState(2.5));
    // シャント率の上限 0.95 のぶん、5 % は肺を通る。式どおりの値と比べる
    const expected = (a) => ((1 - 0.95) * all.cc + 0.95 * a * cPost - 0.95 * (1 - a) * d) / (1 - 0.95 * (1 - a));
    expect(all.ca).toBeCloseTo(expected(1), 10);
    expect(half.ca).toBeCloseTo(expected(0.5), 10);
    expect(relErr(half.ca, cPost - d)).toBeLessThan(0.05); // 5 % は肺を通るので、少しだけ違う
    expect(half.ca - half.cv).toBeCloseTo(d, 10); // Fick の関係
  });

  it('シャントが大きい肺でも、ECMO の有効な血流量が増えるほど SaO2 が上がる', () => {
    let previous = 0;
    for (const qe of [0, 1, 2, 3, 4]) {
      const r = arterialOxygenWithEcmo({ ...base, shunt: 0.5 }, femIJ(), flowState(qe));
      expect(r.sao2).toBeGreaterThan(previous);
      previous = r.sao2;
    }
  });

  it('再循環率の計算式：脱血側・送血側・混合静脈血の酸素含量から、設定した再循環率に戻る', () => {
    for (const r of [0.1, 0.3, 0.5]) {
      const x = arterialOxygenWithEcmo({ ...base, shunt: 0.5 }, femIJ(), flowState(3, r));
      expect((x.cPre - x.cv) / (x.cPost - x.cv)).toBeCloseTo(r, 10);
      // 酸素飽和度で計算すると、近い値になる。人工肺を出た血液には溶けている酸素が多い（PO2 400 mmHg で 1.2 mL/dL）ので、
      // そのぶん少し大きく出る（計算式は近似）
      const bySat = recirculationFromSaturations(x.sPre, x.sPost, x.svo2);
      expect(bySat).toBeGreaterThanOrEqual(r);
      expect(bySat - r).toBeLessThan(0.15);
    }
  });
});

describe('ecmo：CO2 とシナリオ', () => {
  it('PaCO2 は、肺の換気とスイープガスの相当換気量の和で決まる', () => {
    const gas = { ...GAS, ecmo: femIJ({ sweep: 4 }) };
    const sv = sweepVentilation(4, ecmoFlowState(gas.ecmo, 5 * (1 - 0.015 * 7.5)).effectiveFlow);
    expect(sv).toBeGreaterThan(2.5);
    let slow = { paCO2: 60, pAO2: 100, palvMean: 7.5, lastN: 0 };
    for (let i = 0; i < 600; i += 1) slow = advanceSlowState(slow, { dtSec: 60, alvVolL: 2.0, palvMean: 7.5 }, gas, 0.4);
    expect(relErr(slow.paCO2, paco2Steady(200, 2.0 + sv))).toBeLessThan(0.02);
    // スイープガスを増やすと下がる。血流量を増やしても、あまり変わらない
    expect(sweepVentilation(8, 3)).toBeCloseTo(2 * sweepVentilation(4, 3), 10);
    expect(sweepVentilation(4, 5) / sweepVentilation(4, 3)).toBeLessThan(1.1);
  });

  it('重症 ARDS に VV ECMO を入れると SpO2 が上がり、人工呼吸器の設定を下げても保てる', () => {
    const sc = getScenario('ards');
    const st = toEngineSettings(initialPbSettings(sc).confirmed);
    const before = run(createState(sc.patient, st, 'pb980'), sc.patient, st, 'pb980', null, 300).state;
    const v0 = deriveVitals(before.slow, sc.patient.gas);
    const onEcmo = { ...sc.patient, gas: { ...sc.patient.gas, ecmo: femIJ({ flowSet: 4.5, sweep: 4 }) } };
    const after = jump(before, onEcmo, st, 'pb980', null, 1800).state;
    const v1 = deriveVitals(after.slow, onEcmo.gas);
    expect(v0.ecmo).toBeNull();
    expect(v1.spO2).toBeGreaterThan(v0.spO2 + 0.05);
    expect(v1.paCO2).toBeLessThan(v0.paCO2);
    expect(v1.ecmo.recirculation).toBeGreaterThan(0);
    expect(v1.ecmo.recirculationBySat - v1.ecmo.recirculation).toBeLessThan(0.15);
    // 人工呼吸器の設定を下げる（一回換気量 250 mL、呼吸回数 10、PEEP 10、O2 40 %）
    const rest = { ...st, vt: 0.25, rr: 10, peep: 10, fio2: 0.4, ti: 0.25 + 0.5 };
    const resting = jump(after, onEcmo, rest, 'pb980', null, 3600).state;
    const v2 = deriveVitals(resting.slow, onEcmo.gas);
    expect(v2.spO2).toBeGreaterThan(v0.spO2);
    expect(resting.slow.pEndInsp).toBeLessThan(after.slow.pEndInsp - 5);
    expect(resting.slow.injuryRatePerHour).toBeLessThan(after.slow.injuryRatePerHour);
  }, 120000);

  it('同じ入力で 2 回計算すると、出力が完全に一致する', () => {
    const sc = getScenario('ards');
    const st = toEngineSettings(initialPbSettings(sc).confirmed);
    const p = { ...sc.patient, gas: { ...sc.patient.gas, ecmo: femIJ() } };
    const once = () => { const a = run(createState(p, st, 'pb980'), p, st, 'pb980', null, 60); return [a, jump(a.state, p, st, 'pb980', null, 3600)]; };
    expect(once()).toEqual(once());
  }, 60000);
});
