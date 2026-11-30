// 腎臓による代償（Phase 4B）。純粋関数。
// PaCO2 が高い状態が続くと HCO3 が上がり、低い状態が続くと下がる。数時間〜数日かけて進む。
//
// renal = { hco3Ref, paco2Ref }：PaCO2 が paco2Ref のまま続いたときに落ち着く HCO3 が hco3Ref

// model: PaCO2 が 1 mmHg 変わると、落ち着く HCO3 が 0.35 mEq/L 変わる（慢性の呼吸性の変化での代償の大きさとして置いた。出典は未確認）
export const RENAL_HCO3_PER_PACO2 = 0.35;
// model: 代償の時定数 36 時間
export const RENAL_TAU_HOURS = 36;
// model: HCO3 の範囲（計算が壊れないようにする）
export const HCO3_MIN = 8;
export const HCO3_MAX = 50;

export function hco3Target(paco2, renal) {
  return Math.min(HCO3_MAX, Math.max(HCO3_MIN, renal.hco3Ref + RENAL_HCO3_PER_PACO2 * (paco2 - renal.paco2Ref)));
}

export function advanceHco3(hco3, paco2, dtSec, renal) {
  const target = hco3Target(paco2, renal);
  return target + (hco3 - target) * Math.exp(-(dtSec / 3600) / RENAL_TAU_HOURS);
}
