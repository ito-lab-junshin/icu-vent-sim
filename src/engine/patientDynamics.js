// 患者の遅い変化をまとめる（Phase 4B）：肺損傷、病態の経過、処置の効果、腎臓の代償、呼吸ドライブ。純粋関数。
// patient.dynamics があるときだけ働く（なければ Phase 4A までと同じ動き）。
//
// patient.dynamics = {
//   drive        呼吸ドライブ（respiratoryDrive.js）
//   renal        腎臓の代償（acidBase.js）
//   course       病態の経過（diseaseCourse.js）
//   care         最初の処置の状態 { sedation, prone }
//   bronchoResponse      気管支拡張薬で気道抵抗が下がる割合（効果が最大のとき）
//   secretionRatePerHour 分泌物がたまる速さ（1 時間あたり、0〜1 のうち）
// }
import { INJURY, injuryRate, advanceInjury, damageFraction, mechanicalPower } from './injury.js';
import { advanceHco3 } from './acidBase.js';
import { effortFromDrive } from './respiratoryDrive.js';
import { advanceCare, resistanceScale, PRONE } from './treatments.js';
import { resolvedFraction } from './diseaseCourse.js';
import { RECRUITMENT_DEFAULT } from './recruitment.js';
import { PERFUSION_WEIGHT_COLLAPSED } from './lungUnits.js';

export function initialDynamics(patient) {
  const d = patient.dynamics;
  const care = { sedation: 'deep', prone: false, ...(d.care ?? {}) };
  return {
    tSec: 0,
    injury: 0,
    damage: 0,
    hco3: patient.gas.hco3,
    care,
    paralysisLeft: 0,
    proneEffect: care.prone ? 1 : 0,
    bronchoEffect: 0,
    secretions: 0,
    // 最初の自発呼吸：pH が基準、SpO2 が十分なときの値
    // drive がないときは undefined（エンジンに渡された自発呼吸をそのまま使う）
    effort: d.drive ? effortFromDrive(d.drive, { ph: d.drive.phRef, spo2: 1, sedation: care.sedation, paralyzed: false }) : undefined,
  };
}

// いまの肺：肺損傷、病態の経過、腹臥位の効果を入れた区画の割合・コンプライアンス・リクルートの値
export function effectiveLung(lung, slow, dynamics) {
  if (!dynamics || !slow || slow.injury == null) return lung;
  // 病態の経過：非リクルート区画の一部が、リクルート可能区画に変わる
  const resolved = lung.fNon * resolvedFraction(dynamics.course, slow.tSec);
  // 肺損傷：正常区画の一部が、非リクルート区画に変わる
  const D = damageFraction(slow.damage);
  const lost = lung.fNormal * INJURY.normalLoss * D;
  const base = lung.recruitment ?? RECRUITMENT_DEFAULT;
  const e = slow.proneEffect;
  return {
    ...lung,
    fNormal: lung.fNormal - lost,
    fRecruitable: lung.fRecruitable + resolved,
    fNon: lung.fNon - resolved + lost,
    cFull: lung.cFull * (1 - INJURY.complianceLoss * D),
    recruitment: { ...base, pOpen: base.pOpen - PRONE.pOpenDrop * e, pClose: base.pClose - PRONE.pCloseDrop * e },
    perfusionWeight: (lung.perfusionWeight ?? PERFUSION_WEIGHT_COLLAPSED) * (1 - PRONE.perfusionDrop * e),
  };
}

// いまの気道抵抗にかかる倍率
export function effectiveResistanceScale(slow, dynamics) {
  if (!dynamics || !slow || slow.secretions == null) return 1;
  return resistanceScale(slow, dynamics);
}

// 遅い変化を dtSec 秒進める。
// obs = { dtSec, rr, vt, pip, pEndInsp, pEndExp, fio2, vitals }（その間の換気と、いまのガス交換の値。無呼吸のときは rr = 0）
export function advanceDynamics(slow, obs, patient) {
  const d = patient.dynamics;
  const { dtSec } = obs;
  const lungNow = effectiveLung(patient.lung, slow, d);
  const drivingPressure = Math.max(0, obs.pEndInsp - obs.pEndExp);
  const power = mechanicalPower({ rr: obs.rr, vt: obs.vt, pip: obs.pip ?? obs.pEndInsp, drivingPressure });
  const rate = injuryRate({ drivingPressure, pEndInsp: obs.pEndInsp, pEndExp: obs.pEndExp, power, rr: obs.rr, fio2: obs.fio2 }, lungNow);
  const care = advanceCare(slow, dtSec, d);
  const hco3 = d.renal ? advanceHco3(slow.hco3, slow.paCO2, dtSec, d.renal) : slow.hco3;
  const next = {
    ...slow,
    ...advanceInjury(slow, rate, dtSec),
    ...care,
    hco3,
    tSec: slow.tSec + dtSec,
    injuryRatePerHour: rate,
    mechanicalPower: power,
  };
  if (d.drive) {
    next.effort = effortFromDrive(d.drive, {
      ph: obs.vitals.ph, spo2: obs.vitals.spO2, sedation: next.care.sedation, paralyzed: next.paralysisLeft > 0,
    });
  } else {
    next.effort = next.paralysisLeft > 0 ? null : undefined; // 筋弛緩中だけ自発呼吸なし
  }
  return next;
}
