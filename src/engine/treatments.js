// 処置（Phase 4B）。純粋関数。状態（state.slow）を書き換えた新しい状態を返す。
// 薬の名前や用量は扱わない（docs/PHASE4.md 8 の K）。効果の大きさと時間は教育用モデルの仮定。
//
// state.slow.care = { sedation: 'light' | 'moderate' | 'deep', prone: true | false }
// state.slow.paralysisLeft  筋弛緩の残り時間（秒）
// state.slow.proneEffect    腹臥位の効果（0〜1。時間をかけて出て、仰臥位に戻すと時間をかけて消える）
// state.slow.bronchoEffect  気管支拡張薬の効果（0〜1。使うと 1 になり、時間とともに消える）
// state.slow.secretions     分泌物（0〜1。時間とともにたまり、吸引で 0 に戻る）

// model: 筋弛緩の効果が続く時間 60 分
export const PARALYSIS_DURATION = 3600;
// model: 腹臥位の効果が出る・消える時定数 30 分
export const PRONE_TAU = 1800;
// model: 腹臥位の効果がいちばん出たとき、開放圧が 6 cmH2O、閉鎖圧が 3 cmH2O 下がり（開きやすく、閉じにくくなる）、
//        虚脱・浸潤した肺への血流がさらに 25 % 減る
export const PRONE = { pOpenDrop: 6, pCloseDrop: 3, perfusionDrop: 0.25 };
// model: 気管支拡張薬の効果が消える時定数 4 時間
export const BRONCHODILATOR_TAU = 4 * 3600;
// model: 分泌物がいちばんたまったとき、気道抵抗が 30 % 上がる
export const SECRETION_RESISTANCE = 0.3;

const withSlow = (state, patch) => (state.slow ? { ...state, slow: { ...state.slow, ...patch } } : state);
const hasDynamics = (state) => Boolean(state.slow && state.slow.care);

export function setSedation(state, sedation) {
  if (!hasDynamics(state)) return state;
  return withSlow(state, { care: { ...state.slow.care, sedation } });
}
export function setProne(state, prone) {
  if (!hasDynamics(state)) return state;
  return withSlow(state, { care: { ...state.slow.care, prone } });
}
// 筋弛緩：すぐに自発呼吸がなくなり、効果が切れると戻る
export function giveParalytic(state) {
  if (!hasDynamics(state)) return state;
  return withSlow(state, { paralysisLeft: PARALYSIS_DURATION, effort: null });
}
export function giveBronchodilator(state) {
  if (!hasDynamics(state)) return state;
  return withSlow(state, { bronchoEffect: 1 });
}
export function suction(state) {
  if (!hasDynamics(state)) return state;
  return withSlow(state, { secretions: 0 });
}

// 処置の効果を dtSec 秒進める。dynamics = patient.dynamics
export function advanceCare(slow, dtSec, dynamics) {
  const target = slow.care.prone ? 1 : 0;
  return {
    paralysisLeft: Math.max(0, slow.paralysisLeft - dtSec),
    proneEffect: target + (slow.proneEffect - target) * Math.exp(-dtSec / PRONE_TAU),
    bronchoEffect: slow.bronchoEffect * Math.exp(-dtSec / BRONCHODILATOR_TAU),
    secretions: Math.min(1, slow.secretions + (dynamics.secretionRatePerHour ?? 0) * (dtSec / 3600)),
  };
}

// 気道抵抗にかかる倍率：分泌物で上がり、気管支拡張薬で下がる
export function resistanceScale(slow, dynamics) {
  return (1 + SECRETION_RESISTANCE * slow.secretions) * (1 - (dynamics.bronchoResponse ?? 0) * slow.bronchoEffect);
}
