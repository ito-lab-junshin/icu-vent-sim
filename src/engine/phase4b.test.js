// Phase 4B のテスト（docs/PHASE4.md の受け入れ条件 17〜33）
import { describe, it, expect } from 'vitest';
import { getScenario } from '../scenarios/index.js';
import { initialPbSettings } from '../ui/vent/pb980/scenarioSettings.js';
import { toEngineSettings } from '../ui/vent/pb980/settingsMap.js';
import { createState, run } from './simulator.js';
import { requestExpHold } from './maneuvers.js';
import { jump } from './clock.js';
import { deriveVitals, effectivePatient } from './gasDynamics.js';
import { injuryRate, injuryRates, advanceInjury, damageFraction, mechanicalPower, tidalRecruitment, INJURY } from './injury.js';
import { advanceHco3, hco3Target, RENAL_TAU_HOURS } from './acidBase.js';
import { effortFromDrive, chemicalDrive } from './respiratoryDrive.js';
import { setSedation, setProne, giveParalytic, giveBronchodilator, suction, PARALYSIS_DURATION } from './treatments.js';
import { effectiveLung } from './patientDynamics.js';
import { resolvedFraction } from './diseaseCourse.js';
import { imagingFindings } from './imaging.js';
import { phFromHco3 } from './gasExchange.js';
import { baseExcess } from './bloodGas.js';
import { RECRUITMENT_DEFAULT as R } from './recruitment.js';

const lung = { cFull: 0.06, fNormal: 0.35, fRecruitable: 0.3, fNon: 0.35, o0: 0.3, shuntBase: 0.03, vdAlvBase: 0.25, recruitment: R };
const quiet = { drivingPressure: 0, pEndInsp: 0, pEndExp: 0, power: 0, rr: 0, fio2: 0.21 };
const initial = (id) => { const sc = getScenario(id); return { sc, st: toEngineSettings(initialPbSettings(sc).confirmed) }; };
const start = (id, over = {}) => { const { sc, st } = initial(id); const s = { ...st, ...over }; return { sc, st: s, state: createState(sc.patient, s, 'pb980') }; };

describe('injury（肺損傷）', () => {
  // 受け入れ条件 17
  it('No.17 損傷を増やす要因がすべて最小なら、肺損傷指数は増えない', () => {
    expect(injuryRate(quiet, lung)).toBe(0);
    expect(advanceInjury({ injury: 0, damage: 0 }, 0, 12 * 3600)).toEqual({ injury: 0, damage: 0 });
  });

  // 受け入れ条件 18
  it('No.18 ドライビングプレッシャーだけを変えると、増える速さが単調に大きくなる', () => {
    let previous = -1;
    for (let dp = 0; dp <= 30; dp += 2) {
      const r = injuryRate({ ...quiet, drivingPressure: dp }, lung);
      expect(r).toBeGreaterThan(previous);
      previous = r;
    }
    // ほかの要因も、それぞれ単調
    expect(injuryRates({ ...quiet, power: 30 }, lung).power).toBeGreaterThan(injuryRates({ ...quiet, power: 10 }, lung).power);
    expect(injuryRates({ ...quiet, fio2: 1.0 }, lung).oxygen).toBeGreaterThan(injuryRates({ ...quiet, fio2: 0.4 }, lung).oxygen);
    expect(injuryRates({ ...quiet, pEndInsp: 35 }, lung).plateau).toBeGreaterThan(injuryRates({ ...quiet, pEndInsp: 25 }, lung).plateau);
  });

  // 受け入れ条件 19
  it('No.19 同じ条件を 2 倍の時間続けると、増える量が 2 倍（回復を止めた条件で）', () => {
    const rate = injuryRate({ ...quiet, drivingPressure: 20, fio2: 0.8 }, lung);
    const one = advanceInjury({ injury: 0, damage: 0 }, rate, 3600, { recovery: false }).injury;
    const two = advanceInjury({ injury: 0, damage: 0 }, rate, 7200, { recovery: false }).injury;
    expect(two).toBeCloseTo(2 * one, 12);
    expect(one).toBeCloseTo(rate, 12);
  });

  // 受け入れ条件 20
  it('No.20 虚脱と再開放：1 呼吸ごとに開いたり閉じたりする条件のほうが、速く増える', () => {
    // 吸気終末 30（開く）・呼気終末 3（閉じる）と、吸気終末 30・呼気終末 16（開いたまま）。ドライビングプレッシャーは同じにして比べる
    const cycling = { ...quiet, pEndInsp: 30, pEndExp: 3, rr: 20, drivingPressure: 14 };
    const stable = { ...quiet, pEndInsp: 30, pEndExp: 16, rr: 20, drivingPressure: 14 };
    expect(tidalRecruitment(30, 3, R)).toBeGreaterThan(0.5);
    expect(tidalRecruitment(30, 16, R)).toBe(0);
    expect(injuryRate(cycling, lung)).toBeGreaterThan(injuryRate(stable, lung));
    expect(injuryRates(stable, lung).cyclic).toBe(0);
  });

  // 受け入れ条件 21
  it('No.21 損傷がたまると、正常区画が減り、非リクルート区画が増え、C が下がり、シャント率が上がる', () => {
    const { sc, state } = start('ards');
    const before = effectiveLung(sc.patient.lung, state.slow, sc.patient.dynamics);
    const hurt = { ...state.slow, damage: 0.8 };
    const after = effectiveLung(sc.patient.lung, hurt, sc.patient.dynamics);
    expect(after.fNormal).toBeLessThan(before.fNormal);
    expect(after.fNon).toBeGreaterThan(before.fNon);
    expect(after.cFull).toBeLessThan(before.cFull);
    expect(after.fNormal + after.fRecruitable + after.fNon).toBeCloseTo(1, 10);
    const D = damageFraction(0.8);
    expect(after.fNormal).toBeCloseTo(before.fNormal * (1 - INJURY.normalLoss * D), 10);
    // エンジンで動かしても、C が下がり、シャント率が上がる
    const st = toEngineSettings(initialPbSettings(sc).confirmed);
    const healthy = run(state, sc.patient, st, 'pb980', null, 120).state;
    const injured = run({ ...state, slow: hurt }, sc.patient, st, 'pb980', null, 120).state;
    expect(injured.slow.cEff).toBeLessThan(healthy.slow.cEff);
    expect(injured.slow.shunt).toBeGreaterThan(healthy.slow.shunt);
  }, 60000);

  // 受け入れ条件 22
  it('No.22 損傷を増やす要因を小さくすると、肺損傷指数が単調に減る（24 時間で e 分の 1）', () => {
    let s = { injury: 1, damage: 1 };
    let previous = 1;
    for (let h = 1; h <= 48; h += 1) {
      s = advanceInjury(s, 0, 3600);
      expect(s.injury).toBeLessThan(previous);
      previous = s.injury;
    }
    expect(advanceInjury({ injury: 1, damage: 1 }, 0, 24 * 3600).injury).toBeCloseTo(Math.exp(-1), 10);
    // 半分になる時間は 24 × ln 2 = 16.6 時間
    expect(advanceInjury({ injury: 1, damage: 1 }, 0, 24 * Math.LN2 * 3600).injury).toBeCloseTo(0.5, 10);
  });

  it('メカニカルパワーの簡略式', () => {
    expect(mechanicalPower({ rr: 20, vt: 0.5, pip: 30, drivingPressure: 10 })).toBeCloseTo(0.098 * 20 * 0.5 * 25, 10);
    expect(mechanicalPower({ rr: 0, vt: 0, pip: 5, drivingPressure: 0 })).toBe(0);
  });
});

describe('処置と呼吸ドライブ', () => {
  // 受け入れ条件 23
  it('No.23 筋弛緩：Pmus が 0 になり、効果が切れると戻る', () => {
    const { sc, st, state } = start('copd');
    const breathing = run(state, sc.patient, st, 'pb980', null, 60);
    expect(breathing.state.slow.effort.pmusMax).toBeGreaterThan(3);
    expect(breathing.breaths.some((b) => b.trigger === 'patient')).toBe(true);
    const paralysed = giveParalytic(breathing.state);
    expect(paralysed.slow.effort).toBeNull();
    const during = run(paralysed, sc.patient, st, 'pb980', null, 120);
    expect(during.samples.every((x) => x.pmus === 0)).toBe(true);
    expect(during.breaths.slice(1).every((b) => b.trigger === 'time')).toBe(true);
    const after = jump(during.state, sc.patient, st, 'pb980', null, PARALYSIS_DURATION);
    expect(after.state.slow.paralysisLeft).toBe(0);
    expect(after.state.slow.effort.pmusMax).toBeGreaterThan(3);
    expect(run(after.state, sc.patient, st, 'pb980', null, 30).breaths.some((b) => b.trigger === 'patient')).toBe(true);
  }, 60000);

  // 受け入れ条件 24
  it('No.24 鎮静を深くすると、同じ pH での Pmus が小さくなる', () => {
    const drive = { pmusBase: 5, rateBase: 18, tiEffort: 0.8, phRef: 7.4 };
    const at = (sedation) => effortFromDrive(drive, { ph: 7.3, spo2: 0.95, sedation, paralyzed: false });
    expect(at('light').pmusMax).toBeGreaterThan(at('moderate').pmusMax);
    expect(at('moderate').pmusMax).toBeCloseTo(at('light').pmusMax / 2, 10);
    expect(at('deep')).toBeNull();
    expect(effortFromDrive(drive, { ph: 7.3, spo2: 0.95, sedation: 'light', paralyzed: true })).toBeNull();
    // エンジンでも：正常肺の鎮静を浅くすると、自発呼吸が出る
    const { sc, st, state } = start('normal');
    expect(state.slow.effort).toBeNull();
    const awake = run(setSedation(state, 'light'), sc.patient, st, 'pb980', null, 60);
    expect(awake.state.slow.effort.pmusMax).toBeGreaterThan(2);
  }, 60000);

  // 受け入れ条件 25
  it('No.25 PaCO2 を上げる（pH が下がる）と、Pmus と自発呼吸回数が単調に上がる', () => {
    const drive = { pmusBase: 5, rateBase: 18, tiEffort: 0.8, phRef: 7.4 };
    let pmus = 0;
    let rate = 0;
    for (const paco2 of [35, 40, 45, 50, 55, 60]) {
      const e = effortFromDrive(drive, { ph: phFromHco3(24, paco2), spo2: 0.97, sedation: 'light', paralyzed: false });
      expect(e.pmusMax).toBeGreaterThan(pmus);
      expect(e.rate).toBeGreaterThan(rate);
      pmus = e.pmusMax;
      rate = e.rate;
    }
    expect(chemicalDrive(7.4, 0.97, 7.4)).toBe(1);
    expect(chemicalDrive(7.4, 0.8, 7.4)).toBeCloseTo(1.5, 10); // SpO2 が 90 % を 10 % 下回る
    expect(chemicalDrive(6.5, 0.5, 7.4)).toBe(3);
  });

  // 受け入れ条件 26
  it('No.26 腹臥位：同じ PEEP での開いている割合が上がり、SpO2 が上がる', () => {
    const { sc, st, state } = start('ards');
    const supine = jump(state, sc.patient, st, 'pb980', null, 2 * 3600).state;
    const prone = jump(setProne(state, true), sc.patient, st, 'pb980', null, 2 * 3600).state;
    expect(prone.slow.proneEffect).toBeGreaterThan(0.95);
    expect(prone.slow.o).toBeGreaterThan(supine.slow.o + 0.05);
    expect(deriveVitals(prone.slow, sc.patient.gas).spO2).toBeGreaterThan(deriveVitals(supine.slow, sc.patient.gas).spO2);
    // 効果は時定数 30 分で出る
    expect(jump(setProne(state, true), sc.patient, st, 'pb980', null, 1800).state.slow.proneEffect).toBeCloseTo(1 - Math.exp(-1), 2);
    // 仰臥位に戻すと、効果は消えていく
    expect(jump(setProne(prone, false), sc.patient, st, 'pb980', null, 2 * 3600).state.slow.proneEffect).toBeLessThan(0.05);
  }, 120000);

  // 受け入れ条件 27
  it('No.27 気管支拡張薬（COPD）：呼気抵抗が下がり、auto-PEEP が減る', () => {
    const { sc, st, state } = start('copd');
    const paralysed = giveParalytic(state); // 測るときは自発呼吸なし
    const autoPeep = (s0) => {
      const settled = run(s0, sc.patient, st, 'pb980', null, 120).state;
      return run(requestExpHold(settled, 1), sc.patient, st, 'pb980', null, 15).breaths.find((b) => b.autoPeep != null).autoPeep;
    };
    const before = autoPeep(paralysed);
    const treated = giveBronchodilator(paralysed);
    expect(effectivePatient(sc.patient, treated.slow).rExp).toBeCloseTo(30 * 0.6, 6);
    expect(autoPeep(treated)).toBeLessThan(before * 0.6);
    // ほかのシナリオでは、ほとんど効かない
    const n = start('normal');
    expect(effectivePatient(n.sc.patient, giveBronchodilator(n.state).slow).rExp).toBeCloseTo(8 * 0.95, 6);
  }, 60000);

  it('分泌物は時間とともにたまって気道抵抗が上がり、吸引で戻る', () => {
    const { sc, st, state } = start('copd');
    const later = jump(state, sc.patient, st, 'pb980', null, 4 * 3600).state;
    expect(later.slow.secretions).toBeCloseTo(0.2, 2); // 1 時間あたり 0.05
    expect(effectivePatient(sc.patient, later.slow).rExp).toBeCloseTo(30 * (1 + 0.15 * 0.2), 1);
    const cleaned = suction(later);
    expect(cleaned.slow.secretions).toBe(0);
    expect(effectivePatient(sc.patient, cleaned.slow).rExp).toBeCloseTo(30, 6);
  }, 60000);
});

describe('腎臓による代償と BE', () => {
  // 受け入れ条件 28
  it('No.28 PaCO2 60 mmHg を続けると、HCO3 が単調に上がり、pH が 7.40 に近づく', () => {
    const renal = { hco3Ref: 24, paco2Ref: 40 };
    let hco3 = 24;
    let previousPh = phFromHco3(hco3, 60);
    expect(previousPh).toBeCloseTo(7.225, 2);
    for (let h = 6; h <= 144; h += 6) {
      const next = advanceHco3(hco3, 60, 6 * 3600, renal);
      expect(next).toBeGreaterThan(hco3);
      hco3 = next;
      const ph = phFromHco3(hco3, 60);
      expect(ph).toBeGreaterThan(previousPh);
      previousPh = ph;
    }
    expect(hco3Target(60, renal)).toBeCloseTo(31, 10); // 24 + 0.35 × 20
    expect(hco3).toBeCloseTo(31, 0);
    expect(previousPh).toBeLessThan(7.4); // 代償は完全ではない
    expect(advanceHco3(24, 60, RENAL_TAU_HOURS * 3600, renal)).toBeCloseTo(24 + 7 * (1 - Math.exp(-1)), 10);
  });

  // 受け入れ条件 29
  it('No.29 BE：式どおりの値（pH 7.40、HCO3 24 付近で 0 に近い）', () => {
    expect(baseExcess(24, 7.4)).toBeCloseTo(0.93 * (24 - 24.4), 10);
    expect(Math.abs(baseExcess(24, 7.4))).toBeLessThan(0.5);
    expect(baseExcess(31, phFromHco3(31, 60))).toBeGreaterThan(4); // 代償のあとは正
  });

  it('シナリオの中でも HCO3 が動く：COPD 増悪で呼吸回数を上げて PaCO2 を下げると、HCO3 がゆっくり下がる', () => {
    const { sc, st, state } = start('copd');
    const later = jump(state, sc.patient, st, 'pb980', null, 24 * 3600).state;
    const washed = jump(giveParalytic(state), sc.patient, { ...st, rr: 24 }, 'pb980', null, 3600).state;
    const washed24 = jump(washed, sc.patient, { ...st, rr: 24 }, 'pb980', null, 23 * 3600).state;
    expect(washed24.slow.hco3).toBeLessThan(later.slow.hco3 - 1);
    expect(Math.abs(later.slow.hco3 - 32)).toBeLessThan(2); // 最初の状態が落ち着いた状態なので、大きくは動かない
    expect(deriveVitals(later.slow, sc.patient.gas).hco3).toBe(later.slow.hco3);
  }, 60000);
});

describe('病態の経過と画像', () => {
  it('病態の経過：重症 ARDS は、非リクルート区画の半分が、時定数 7 日でリクルート可能区画に変わる', () => {
    const course = getScenario('ards').patient.dynamics.course;
    expect(resolvedFraction(course, 0)).toBe(0);
    expect(resolvedFraction(course, 168 * 3600)).toBeCloseTo(0.5 * (1 - Math.exp(-1)), 10);
    expect(resolvedFraction(null, 1e6)).toBe(0);
  });

  // 受け入れ条件 30
  it('No.30 画像：非リクルート区画が増えると白い領域が増え、開くと減る。腹臥位で分布が入れ替わる', () => {
    const { sc, state } = start('ards');
    const base = imagingFindings(state.slow, sc.patient, sc.imaging);
    expect(base.consolidation + base.atelectasis + base.aerated).toBeCloseTo(1, 10);
    expect(base.dependentShare).toBe(1);
    let previous = base.opacity;
    for (const damage of [0.2, 0.5, 1, 2]) {
      const f = imagingFindings({ ...state.slow, damage }, sc.patient, sc.imaging);
      expect(f.opacity).toBeGreaterThan(previous);
      previous = f.opacity;
    }
    previous = base.opacity;
    for (const o of [0.5, 0.7, 0.9, 1]) {
      const f = imagingFindings({ ...state.slow, o }, sc.patient, sc.imaging);
      expect(f.opacity).toBeLessThan(previous);
      previous = f.opacity;
    }
    const prone = imagingFindings({ ...state.slow, proneEffect: 1, care: { ...state.slow.care, prone: true } }, sc.patient, sc.imaging);
    expect(prone.dependentShare).toBe(0);
    expect(prone.prone).toBe(true);
    // COPD は過膨張が強い
    const copd = start('copd');
    expect(imagingFindings(copd.state.slow, copd.sc.patient, copd.sc.imaging).hyperinflation).toBeGreaterThan(base.hyperinflation + 0.3);
  });
});

describe('時間経過と決定性', () => {
  it('重症 ARDS を最初の設定のまま 24 時間進めても、分泌物だけでは PaCO2 が大きく上がらない', () => {
    const { sc, st, state } = start('ards');
    const h1 = jump(state, sc.patient, st, 'pb980', null, 3600).state;
    const h24 = jump(h1, sc.patient, st, 'pb980', null, 23 * 3600).state;
    expect(h24.slow.paCO2 - h1.slow.paCO2).toBeLessThan(8); // 1 時間後（落ち着いた値）からの上がり方
    expect(h24.slow.secretions).toBeCloseTo(0.72, 2);
  }, 120000);

  // 受け入れ条件 31（2 つの設定の具体的な値は、報告の表を参照）
  // 12 時間では、肺損傷指数と C がはっきり分かれる。シャント率は、損傷で増える分と、圧が上がって肺が開く分が打ち消し合い、
  // 24 時間で分かれる。SpO2 は、負担の大きい設定のほうが FiO2 と心拍出量が高いため、この時間では下がらない（報告を参照）
  it('No.31 重症 ARDS を 2 つの設定で進めると、肺損傷指数と C は 12 時間で、シャント率は 24 時間で分かれる', () => {
    const gentle = start('ards');
    const harsh = start('ards', { vt: 0.66, rr: 14, peep: 5, fio2: 1.0, pPeakAlarm: 60, ti: 0.66 + 0.5 });
    const a = jump(gentle.state, gentle.sc.patient, gentle.st, 'pb980', null, 12 * 3600).state;
    const b = jump(harsh.state, harsh.sc.patient, harsh.st, 'pb980', null, 12 * 3600).state;
    expect(b.slow.injury).toBeGreaterThan(a.slow.injury * 2);
    expect(b.slow.cEff).toBeLessThan(a.slow.cEff * 0.9);
    expect(b.slow.damage).toBeGreaterThan(a.slow.damage * 2);
    const a24 = jump(a, gentle.sc.patient, gentle.st, 'pb980', null, 12 * 3600).state;
    const b24 = jump(b, harsh.sc.patient, harsh.st, 'pb980', null, 12 * 3600).state;
    expect(b24.slow.shunt).toBeGreaterThan(a24.slow.shunt);
    expect(b24.slow.cEff).toBeLessThan(a24.slow.cEff * 0.6);
  }, 120000);

  // 受け入れ条件 32
  it('No.32 12 時間の時間経過：計算が 3 秒以内に終わる', () => {
    const { sc, st, state } = start('copd');
    const t0 = performance.now();
    const r = jump(state, sc.patient, st, 'pb980', null, 12 * 3600);
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(r.points.length).toBe(720);
  }, 60000);

  // 受け入れ条件 33
  it('No.33 同じ入力で 2 回計算すると、出力が完全に一致する（処置を含む）', () => {
    const once = () => {
      const { sc, st, state } = start('ards');
      const a = run(setSedation(state, 'light'), sc.patient, st, 'pb980', null, 60);
      const b = jump(setProne(giveBronchodilator(a.state), true), sc.patient, st, 'pb980', null, 3 * 3600);
      return { a, b, c: run(giveParalytic(b.state), sc.patient, st, 'pb980', null, 20) };
    };
    expect(once()).toEqual(once());
  }, 120000);

  it('dynamics のない患者では、処置は何もしない（Phase 4A までと同じ）', () => {
    const plain = { c: 0.05, rInsp: 10, rExp: 10 };
    const st = { mode: 'VC-AC', rr: 12, vt: 0.5, flow: 1, flowPattern: 'square', ti: 1, peep: 5 };
    const s = createState(plain, st, 'pb980');
    expect(giveParalytic(s)).toBe(s);
    expect(setProne(s, true)).toBe(s);
    expect(suction(s)).toBe(s);
  });
});
