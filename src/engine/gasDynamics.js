// 時間とともに変わる状態（遅い状態）：O2 と CO2 の貯蔵。純粋関数。
// 1 呼吸が終わるたびに、その呼吸の換気で進める（simulator.js）。時間経過ボタンでは 1 分刻みで進める（clock.js）。
//
// gas（患者のパラメータ）= {
//   shunt シャント率（0〜1）, vdAlvFraction 肺胞死腔率（0〜1）, vdAnat 解剖学的死腔（L）,
//   hb（g/dL）, vo2 酸素消費量（mL/min）, vco2 二酸化炭素産生量（mL/min）, hco3（mEq/L）,
//   coBase 心拍出量の基準値（L/min）, hrBase, mapBase, cvpBase,
//   ecmo   VV ECMO の設定（ecmo.js）。なければ ECMO なし
// }
// slow（遅い状態）= { pAO2 肺胞気の PO2, paCO2, palvMean 肺胞圧の平均, lastN 最後に進めたステップ番号 }
//   3 区画の肺（patient.lung）があるときは、さらに { o 開いている割合, pEndInsp 吸気終末の肺胞圧, cEff, shunt, vdAlv } を持つ
import {
  GAS_CONSTANTS, alveolarPO2, arterialOxygen, etco2FromPaco2, phFromHco3,
} from './gasExchange.js';
import { cardiacOutput, heartRate, bloodPressure } from './circulation.js';
import { ecmoFlowState, arterialOxygenWithEcmo, recirculationFromSaturations } from './ecmo.js';
import { lungState } from './lungUnits.js';
import { advanceOpenFraction, RECRUITMENT_DEFAULT } from './recruitment.js';
import { initialDynamics, effectiveLung, effectiveResistanceScale } from './patientDynamics.js';

// model: 体内の CO2 の貯蔵の大きさ 50 mL/mmHg（2026-11-17 伊藤先生決定：値は変えず model のまま）。
//        換気が止まると PaCO2 は 1 分あたり 二酸化炭素産生量 ÷ 50 = 4 mmHg 上がる。
//        換気を変えたあとの時定数は 0.863 × 50 ÷ VA 分（VA 4.2 L/min で約 10 分）
export const CO2_STORE = 50;
// model: 肺の中のガスの量 2.5 L（正常肺の値として置いた。2026-11-17 伊藤先生決定：値は変えず model のまま）。
//        FiO2 や換気を変えたあと、PAO2 は時定数 2.5 ÷ VA 分（VA 4.2 L/min で約 36 秒）で変わる。
//        いまは患者のパラメータではなく、どの患者でも同じ値を使う。PEEP や含気している肺の量でも変わらない
//        （ARDS と COPD でどうするかは、Phase 4 の前に決める）
export const LUNG_GAS_VOLUME = 2.5;
// model: 計算が壊れないようにする上限と下限
export const PACO2_MAX = 150;
export const PAO2_MIN = 10;
// model: 最初の PaCO2 は 40 mmHg とする（その後、いまの換気に合った値へ近づく）。
//        患者のパラメータに gas.paco2Initial があれば、その値から始める（慢性的に PaCO2 が高い患者）
export const PACO2_INITIAL = 40;
// model: 呼吸が 10 秒以上終わらないとき（無呼吸）は、換気 0 として 10 秒ごとに遅い状態を進める
export const APNEA_ADVANCE = 10;

const fio2Of = (fio2) => fio2 ?? 0.21;

export function initialSlowState(gas, settings, baselinePressure, n = 0, lung = null, patient = null) {
  const paCO2 = gas.paco2Initial ?? PACO2_INITIAL;
  const slow = {
    paCO2,
    pAO2: Math.max(PAO2_MIN, alveolarPO2(fio2Of(settings.fio2), paCO2)),
    palvMean: baselinePressure,
    lastN: n,
  };
  if (!lung) return slow;
  // 肺損傷・処置・呼吸ドライブなど（patient.dynamics があるときだけ）
  const dyn = patient?.dynamics ? initialDynamics(patient) : {};
  const withDyn = { ...slow, ...dyn, o: lung.o0, pEndInsp: baselinePressure };
  return { ...withDyn, ...lungState(effectiveLung(lung, withDyn, patient?.dynamics), lung.o0, baselinePressure) };
}

// 3 区画の肺の状態を dtSec 秒進める：開いている割合 o を進め、コンプライアンス・シャント率・肺胞死腔率を求め直す
// dynamics（patient.dynamics）があるときは、肺損傷・病態の経過・腹臥位の効果を入れた肺で計算する
export function advanceLungState(slow, { pEndInsp, pEndExp, dtSec }, baseLung, dynamics = null) {
  const lung = effectiveLung(baseLung, slow, dynamics);
  const o = advanceOpenFraction(slow.o, { pEndInsp, pEndExp }, dtSec, lung.recruitment ?? RECRUITMENT_DEFAULT);
  return { ...slow, o, pEndInsp, pEndExp, ...lungState(lung, o, pEndInsp) };
}

// 3 区画の肺があるとき、いまの肺の状態（コンプライアンス、シャント率、肺胞死腔率）を入れた患者のパラメータを返す
export function effectivePatient(patient, slow) {
  if (!patient.lung || !slow || slow.cEff == null) return patient;
  const k = effectiveResistanceScale(slow, patient.dynamics); // 分泌物と気管支拡張薬
  return { ...patient, c: slow.cEff, rInsp: patient.rInsp * k, rExp: patient.rExp * k, gas: effectiveGas(patient.gas, slow) };
}
export function effectiveGas(gas, slow) {
  if (!gas || !slow || slow.shunt == null) return gas;
  return { ...gas, shunt: slow.shunt, vdAlvFraction: slow.vdAlv, hco3: slow.hco3 ?? gas.hco3 };
}

// 1 呼吸で肺胞に届いた量（L）：（VTe − 解剖学的死腔）×（1 − 肺胞死腔率）
export function alveolarVolume(vte, gas) {
  return Math.max(0, vte - gas.vdAnat) * (1 - gas.vdAlvFraction);
}

// 遅い状態を dtSec 秒進める。その間に肺胞に届いた量が alvVolL（L）。
// その間の肺胞換気量 VA = alvVolL ÷ 時間 を一定として、微分方程式を解析的に解く（刻みが大きくても正しい）。
//   CO2：d(PaCO2)/dt =（二酸化炭素産生量 − VA × PaCO2 ÷ 0.863）÷ 貯蔵の大きさ
//   O2 ：PAO2 は、肺胞気式の値へ時定数（肺の中のガスの量 ÷ VA）で近づく
export function advanceSlowState(slow, { dtSec, alvVolL, palvMean }, gas, fio2) {
  if (!(dtSec > 0)) return { ...slow, palvMean };
  const dtMin = dtSec / 60;
  const vaLung = alvVolL / dtMin; // 肺の肺胞換気量 L/min
  // VV ECMO：スイープガスによる CO2 の除去を、肺胞換気量と同じ扱いで足す（CO2 の計算だけ。肺胞気の O2 の入れ替わりは肺の換気で決まる）
  const sweepVa = gas.ecmo ? ecmoFlowState(gas.ecmo, cardiacOutput(palvMean, gas)).sweepVentilation : 0;
  const va = vaLung + sweepVa;
  let { paCO2, pAO2 } = slow;
  if (va > 1e-9) {
    const steady = (GAS_CONSTANTS.co2Factor * gas.vco2) / va;
    const tau = (GAS_CONSTANTS.co2Factor * CO2_STORE) / va;
    paCO2 = steady + (paCO2 - steady) * Math.exp(-dtMin / tau);
  } else {
    paCO2 += (gas.vco2 / CO2_STORE) * dtMin;
  }
  paCO2 = Math.min(PACO2_MAX, paCO2);

  if (vaLung > 1e-9) {
    const target = Math.max(PAO2_MIN, alveolarPO2(fio2Of(fio2), paCO2));
    pAO2 = target + (pAO2 - target) * Math.exp(-dtMin / (LUNG_GAS_VOLUME / vaLung));
  } else {
    // 換気が止まっている間は、酸素消費の分だけ肺胞気の酸素が減る
    const fall = (gas.vo2 / (LUNG_GAS_VOLUME * 1000)) * (GAS_CONSTANTS.pAtm - GAS_CONSTANTS.pH2O) * dtMin;
    pAO2 = Math.max(PAO2_MIN, pAO2 - fall);
  }
  return { ...slow, paCO2, pAO2, palvMean };
}

// その換気が続いたときに落ち着く値（定常状態）
export function steadySlowState(vaLpm, gas, fio2) {
  const paCO2 = Math.min(PACO2_MAX, (GAS_CONSTANTS.co2Factor * gas.vco2) / vaLpm);
  return { paCO2, pAO2: Math.max(PAO2_MIN, alveolarPO2(fio2Of(fio2), paCO2)) };
}

// 遅い状態から、モニタや血液ガスに出す値を求める
export function deriveVitals(slow, baseGas) {
  const gas = effectiveGas(baseGas, slow); // 3 区画の肺があるときは、いまのシャント率と肺胞死腔率を使う
  const co = cardiacOutput(slow.palvMean, gas);
  // VV ECMO があるときは、酸素化された血液が静脈側に戻る分を入れて計算する
  const flowState = gas.ecmo ? ecmoFlowState(gas.ecmo, co) : null;
  const oxInput = { pAO2: slow.pAO2, shunt: gas.shunt, hb: gas.hb, vo2: gas.vo2, co };
  const ox = flowState ? arterialOxygenWithEcmo(oxInput, gas.ecmo, flowState) : arterialOxygen(oxInput);
  const hr = heartRate(ox.sao2, slow.paCO2, gas);
  const bp = bloodPressure(co, hr, slow.palvMean, gas);
  return {
    pAO2: slow.pAO2,
    paO2: ox.pao2,
    saO2: ox.sao2,
    spO2: ox.sao2, // 測定の誤差や遅れは入れない
    caO2: ox.ca,
    cvO2: ox.cv,
    ccO2: ox.cc,
    svO2: ox.svo2,
    paCO2: slow.paCO2,
    etCO2: etco2FromPaco2(slow.paCO2, gas.vdAlvFraction),
    ph: phFromHco3(gas.hco3, slow.paCO2),
    hco3: gas.hco3,
    co,
    hr,
    ...bp,
    // VV ECMO の値（なければ null）。recirculationBySat は、酸素飽和度から計算式で求めた再循環率
    ecmo: flowState ? {
      ...flowState, sPre: ox.sPre, sPost: ox.sPost,
      recirculationBySat: recirculationFromSaturations(ox.sPre, ox.sPost, ox.svo2),
    } : null,
  };
}
