// VV ECMO（Phase 6）。純粋関数。
// 脱血した静脈血を人工肺で酸素化し、静脈側（右房付近）に戻す。心拍出量は変えない。
// 係数はすべて教育用モデルの仮定（DESIGN.md 5.4。伊藤先生の確認待ち）。カニューレは一般名とサイズだけを扱い、製品名は出さない。
//
// ecmo = {
//   config        'femIJ'（大腿静脈脱血－内頸静脈送血）| 'femFem'（大腿静脈脱血－大腿静脈送血）| 'dl'（内頸静脈ダブルルーメン）
//   drainFr       脱血カニューレの太さ（Fr）。ダブルルーメンではカニューレの太さ
//   returnFr      送血カニューレの太さ（Fr）。ダブルルーメンでは使わない
//   tipDistance   脱血と送血の先端の間の距離（cm）。ダブルルーメンでは使わない
//   dlAligned     ダブルルーメンの送血口が三尖弁の方を向いているか
//   flowSet       設定した血流量（L/min）
//   sweep         スイープガス流量（L/min）
//   fdo2          人工肺に流すガスの酸素濃度（0.21〜1）
// }
import { GAS_CONSTANTS, o2ContentAtPo2, po2FromContent, so2FromPo2 } from './gasExchange.js';

export const ECMO_CONFIGS = [
  { id: 'femIJ', label: '大腿静脈脱血－内頸静脈送血' },
  { id: 'femFem', label: '大腿静脈脱血－大腿静脈送血' },
  { id: 'dl', label: '内頸静脈ダブルルーメン' },
];
export const DRAIN_SIZES = [21, 23, 25];
export const RETURN_SIZES = [15, 17, 19, 21];
export const DL_SIZES = [27, 31];

// model: 脱血カニューレで引ける最大の血流量（L/min）= 4.5 ×（太さ ÷ 21 Fr）^2.5。
//        ダブルルーメンは、脱血に使える断面が小さいので、太さに 0.72 を掛けて同じ式で計算する（27 Fr で 3.7、31 Fr で 5.2 L/min）
export function maxDrainFlow(ecmo) {
  const fr = ecmo.config === 'dl' ? ecmo.drainFr * 0.72 : ecmo.drainFr;
  return 4.5 * (fr / 21) ** 2.5;
}

// model: 設定した血流量が、引ける最大の流量を超えると脱血不良になり、実際の流量は最大の 90 % に落ちる
export const DRAINAGE_FAILURE_FLOW = 0.9;
// model: 脱血圧（mmHg）= −100 ×（流量 ÷ 最大の流量）²。脱血不良では −150 より下がる
export function drainPressure(flow, qMax, insufficient) {
  return insufficient ? -180 : -100 * (flow / qMax) ** 2;
}
// model: 送血圧（mmHg）= 100 ×（流量 ÷（4.5 ×（太さ ÷ 17 Fr）^2.5））² + 30
export function returnPressure(flow, ecmo) {
  const fr = ecmo.config === 'dl' ? ecmo.drainFr * 0.6 : ecmo.returnFr;
  return 30 + 100 * (flow / (4.5 * (fr / 17) ** 2.5)) ** 2;
}

// model: 再循環率（送血した血液のうち、体をめぐらずに脱血側へ戻る割合）。
//   2 本のカニューレ：先端が近いほど多い。r0 × e^(−距離 ÷ λ)。大腿－内頸は r0 0.6・λ 8 cm、大腿－大腿は r0 0.8・λ 10 cm
//   ダブルルーメン：送血口が三尖弁の方を向いていれば 0.05、ずれていれば 0.35
//   どの構成でも、ECMO の流量が心拍出量の 60 % を超えた分、0.25 ×（流量 ÷ 心拍出量 − 0.6）だけ増える。上限 0.9
export const RECIRCULATION = {
  femIJ: { r0: 0.6, lambda: 8 }, femFem: { r0: 0.8, lambda: 10 }, dlAligned: 0.05, dlMisaligned: 0.35,
  flowRatioThreshold: 0.6, flowRatioGain: 0.25, max: 0.9,
};
export function recirculationFraction(ecmo, flow, co) {
  const R = RECIRCULATION;
  let base;
  if (ecmo.config === 'dl') base = ecmo.dlAligned ? R.dlAligned : R.dlMisaligned;
  else base = R[ecmo.config].r0 * Math.exp(-Math.max(0, ecmo.tipDistance) / R[ecmo.config].lambda);
  const byFlow = R.flowRatioGain * Math.max(0, flow / co - R.flowRatioThreshold);
  return Math.min(R.max, Math.max(0, base + byFlow));
}

// model: 人工肺を出た血液の PO2 = FdO2 ×（760 − 47）− 40。ただし 400 mmHg を上限とする（人工肺は十分に働くとする）
export const POST_OXYGENATOR_PO2_MAX = 400;
export const postOxygenatorPo2 = (fdo2) => Math.min(POST_OXYGENATOR_PO2_MAX, Math.max(40, fdo2 * (GAS_CONSTANTS.pAtm - GAS_CONSTANTS.pH2O) - 40));

// model: スイープガスによる CO2 の除去を、肺胞換気量と同じ扱いで足す。
//        相当する換気量（L/min）= スイープガス流量 × 0.8 ×（1 − e^(−有効な血流量 ÷ 1 L/min)）
//        （CO2 の除去は主にスイープガス流量で決まり、血流量にはあまりよらない）
export const SWEEP_EFFICIENCY = 0.8;
export const sweepVentilation = (sweep, effectiveFlow) => sweep * SWEEP_EFFICIENCY * (1 - Math.exp(-Math.max(0, effectiveFlow) / 1));

// ECMO の流れの状態。co は心拍出量（L/min）
export function ecmoFlowState(ecmo, co) {
  const qMax = maxDrainFlow(ecmo);
  const insufficient = ecmo.flowSet > qMax;
  const flow = insufficient ? qMax * DRAINAGE_FAILURE_FLOW : ecmo.flowSet;
  const recirculation = recirculationFraction(ecmo, flow, co);
  // 有効な血流量 = 流量 ×（1 − 再循環率）。心拍出量を超える分は、体をめぐる血液の酸素化に効かない
  const effectiveFlow = Math.min(co, flow * (1 - recirculation));
  return {
    qMax, flow, insufficient, recirculation, effectiveFlow,
    drainPressure: drainPressure(flow, qMax, insufficient),
    returnPressure: returnPressure(flow, ecmo),
    sweepVentilation: sweepVentilation(ecmo.sweep, effectiveFlow),
  };
}

// VV ECMO があるときの動脈血の酸素化。
//   肺動脈に入る血液 = ECMO で酸素化された血液（割合 a = 有効な血流量 ÷ 心拍出量）＋ 体から戻った静脈血（1 − a）
//     Cpa = a × Cpost +（1 − a）× Cv
//   肺：換気されている部分は肺胞気とつり合い（Cc'）、シャントの部分は Cpa のまま
//     Ca =（1 − s）× Cc' + s × Cpa
//   Fick の関係：Cv = Ca − 酸素消費量 ÷（心拍出量 × 10）
// 連立して解くと Ca =［（1 − s）Cc' + s a Cpost − s（1 − a）× 動静脈の差］÷［1 − s（1 − a）］
export function arterialOxygenWithEcmo({ pAO2, shunt, hb, vo2, co }, ecmo, flowState) {
  const s = Math.min(Math.max(shunt, 0), 0.95);
  const a = Math.min(1, flowState.effectiveFlow / co);
  const cc = o2ContentAtPo2(hb, pAO2);
  const cPost = o2ContentAtPo2(hb, postOxygenatorPo2(ecmo.fdo2));
  const avDiff = vo2 / (co * 10);
  let ca = ((1 - s) * cc + s * a * cPost - s * (1 - a) * avDiff) / (1 - s * (1 - a));
  let cv = ca - avDiff;
  if (cv < 0) {
    cv = 0;
    ca = (1 - s) * cc + s * a * cPost;
  }
  // 脱血した血液（人工肺の前）= 再循環した血液 ＋ 静脈血
  const r = flowState.recirculation;
  const cPre = r * cPost + (1 - r) * cv;
  const pao2 = po2FromContent(hb, ca);
  const pvo2 = po2FromContent(hb, cv);
  return {
    cc, ca, cv, pao2, sao2: so2FromPo2(pao2), pvo2, svo2: so2FromPo2(pvo2),
    cPost, cPre,
    sPost: so2FromPo2(postOxygenatorPo2(ecmo.fdo2)),
    sPre: so2FromPo2(po2FromContent(hb, cPre)),
  };
}

// 再循環率の計算式（学習用）：（脱血側の酸素飽和度 − 混合静脈血の酸素飽和度）÷（送血側の酸素飽和度 − 混合静脈血の酸素飽和度）
// references.js の ecmoRecirculationFormula（出典は未確認）
export function recirculationFromSaturations(sPre, sPost, sv) {
  return sPost - sv > 1e-9 ? (sPre - sv) / (sPost - sv) : 0;
}
