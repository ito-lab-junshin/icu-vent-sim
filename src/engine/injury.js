// 肺損傷（VILI）の蓄積と回復（Phase 4B）。純粋関数。
// 肺損傷指数（0 以上）を時間で積分する。どの要因も、値が大きいほどなだらかに増える関数で表し、
// ガイドラインの上限値を境目に使わない。係数はすべて教育用モデルの仮定（伊藤先生の確認待ち）。
import { openTarget, keepLimit } from './recruitment.js';

// メカニカルパワー（J/min）の簡略式（docs/PHASE4.md 8 の I の案。references.js の physiologyMechanicalPower。原典では未確認）
//   0.098 × 呼吸回数 × 一回換気量（L）×（PIP − ドライビングプレッシャー ÷ 2）
export function mechanicalPower({ rr, vt, pip, drivingPressure }) {
  return Math.max(0, 0.098 * rr * vt * (pip - drivingPressure / 2));
}

// 虚脱と再開放のくり返しの大きさ（0〜1）：
// 吸気終末の圧では開くが、呼気終末の圧では開いたままでいられない肺の割合（リクルート可能区画のうち）
export function tidalRecruitment(pEndInsp, pEndExp, recruitment) {
  return Math.max(0, openTarget(pEndInsp, recruitment) - keepLimit(pEndExp, recruitment));
}

// model: 肺損傷指数が増える速さ（1 時間あたり）。5 つの要因の和。
//   ドライビングプレッシャー（弾性による圧の振れ。自発努力による大きな一回換気量もここに入る）：0.004 ×（ΔP ÷ 15）⁴
//   吸気終末の肺胞圧（プラトー圧）：0.002 ×（圧 ÷ 30）⁴
//   メカニカルパワー：0.001 ×（パワー ÷ 20）²
//   虚脱と再開放のくり返し：0.2 × リクルート可能区画 × くり返しの大きさ ×（呼吸回数 ÷ 20）
//   高い FiO2：0.004 ×（（FiO2 − 0.21）÷ 0.79）²
export const INJURY = {
  drivingPressure: { k: 0.004, ref: 15, power: 4 },
  plateau: { k: 0.002, ref: 30, power: 4 },
  power: { k: 0.001, ref: 20, power: 2 },
  cyclic: { k: 0.2, rrRef: 20 },
  oxygen: { k: 0.004 },
  // model: 回復。損傷指数は、時定数 24 時間で 0 に向かって減る（増える速さとの差し引きで決まる）
  recoveryTauHours: 24,
  // model: 肺への反映。損傷指数の変化は、時定数 2 時間の遅れで肺に出る
  damageTauHours: 2,
  // model: 肺に出た損傷 D = 1 − e^(−損傷指数) のとき、正常区画の 50 % × D が非リクルート区画に移り、肺全体のコンプライアンスが 30 % × D 下がる
  normalLoss: 0.5,
  complianceLoss: 0.3,
};

// 要因ごとの速さ（1 時間あたり）。obs = { drivingPressure, pEndInsp, pEndExp, power, rr, fio2 }、lung = いまの肺
export function injuryRates(obs, lung) {
  const I = INJURY;
  const pos = (x) => Math.max(0, x);
  return {
    drivingPressure: I.drivingPressure.k * (pos(obs.drivingPressure) / I.drivingPressure.ref) ** I.drivingPressure.power,
    plateau: I.plateau.k * (pos(obs.pEndInsp) / I.plateau.ref) ** I.plateau.power,
    power: I.power.k * (pos(obs.power) / I.power.ref) ** I.power.power,
    cyclic: I.cyclic.k * lung.fRecruitable * tidalRecruitment(obs.pEndInsp, obs.pEndExp, lung.recruitment) * (pos(obs.rr) / I.cyclic.rrRef),
    oxygen: I.oxygen.k * (pos((obs.fio2 ?? 0.21) - 0.21) / 0.79) ** 2,
  };
}
export const injuryRate = (obs, lung) => Object.values(injuryRates(obs, lung)).reduce((a, b) => a + b, 0);

// 損傷指数と、肺に出た分（damage）を dtSec 秒進める。増える速さを一定として、微分方程式を解析的に解く。
//   d(損傷指数)/dt = 増える速さ − 損傷指数 ÷ 回復の時定数
//   d(damage)/dt =（損傷指数 − damage）÷ 反映の時定数
// options.recovery = false で回復を止める（テスト用）
export function advanceInjury({ injury, damage }, rate, dtSec, options = {}) {
  const dtH = dtSec / 3600;
  let next;
  if (options.recovery === false) {
    next = injury + rate * dtH;
  } else {
    const eq = rate * INJURY.recoveryTauHours;
    next = eq + (injury - eq) * Math.exp(-dtH / INJURY.recoveryTauHours);
  }
  const nextDamage = next + (damage - next) * Math.exp(-dtH / INJURY.damageTauHours);
  return { injury: Math.max(0, next), damage: Math.max(0, nextDamage) };
}

// 肺に出た損傷（0〜1）
export const damageFraction = (damage) => 1 - Math.exp(-Math.max(0, damage));
