// ヒント（Phase 7）。純粋関数。いまの状態から、気づいてほしい点を文で返す。
// モデルの中で起きていることを説明するだけで、ガイドラインの数値や「正しい設定」は示さない。
// ヒントを出すかどうかの境目は、表示のために置いた値（教育用モデルの仮定）で、臨床の基準ではない。
//
// input = {
//   lastBreath  直近に終わった呼吸の実測値（なければ null）
//   lung        { o, cEff, shunt, vdAlv, pEndInsp }（3 区画の肺。なければ null）
//   care        { secretions, effort, paralysisLeft, injuryRatePerHour, ... }（なければ null）
//   vitals      ガス交換と循環の値（なければ null）
//   lungSpec    シナリオの肺（patient.lung。なければ null）
//   timeSinceInspStart  最後の吸気開始からの時間（秒）
// }

// model: ヒントを出す境目
export const HINT_THRESHOLDS = {
  autoPeep: 1.5,          // 呼気終末の肺胞圧が、設定 PEEP よりこれだけ高い（cmH2O）
  overdistension: 0.25,   // 過膨張の進み具合（0〜1）
  collapsedShare: 0.5,    // リクルート可能区画のうち、閉じている割合
  recruitableMin: 0.1,    // リクルート可能区画がこれより大きい肺でだけ、虚脱のヒントを出す
  injuryRate: 0.02,       // 肺損傷指数の増える速さ（1 時間あたり）
  secretions: 0.5,        // 分泌物（0〜1）
  effort: 10,             // 自発呼吸の大きさ（cmH2O）
  recirculation: 0.3,     // 再循環率
  apnea: 15,              // 呼吸が始まらない時間（秒）
};
import { overdistension } from './lungUnits.js';

export function currentHints({ lastBreath, lung, care, vitals, lungSpec, timeSinceInspStart }) {
  const T = HINT_THRESHOLDS;
  const hints = [];
  const add = (id, text) => hints.push({ id, text });

  if (timeSinceInspStart > T.apnea && !lastBreath) {
    add('apnea', '呼吸が始まっていません。自発呼吸がないと、患者トリガだけのモードでは換気されません。');
  }
  if (lastBreath) {
    const autoPeep = lastBreath.palvEndExp - lastBreath.peepSet;
    if (autoPeep > T.autoPeep) {
      add('autoPeep', `呼気の終わりに、肺の中の圧が設定 PEEP より ${autoPeep.toFixed(1)} cmH2O 高いままです（息を吐ききれていません）。流量の波形が、次の吸気の前に 0 に戻っているかを見てください。呼気ポーズで測れます。`);
    }
    if (lastBreath.highPressureTerminated) {
      add('truncated', '圧がアラームの上限に達して、吸気が途中で打ち切られています。設定した一回換気量が入っていません（実測の一回換気量と比べてください）。');
    } else if (lastBreath.pressureLimited) {
      add('limited', '圧が機種の上限で頭打ちになっています。目標の一回換気量に届いていない可能性があります。');
    }
  }
  if (lung && lungSpec) {
    if (overdistension(lung.pEndInsp) > T.overdistension) {
      add('overdistension', `吸気の終わりの肺の中の圧が ${lung.pEndInsp.toFixed(0)} cmH2O あり、肺が伸びすぎています（過膨張）。コンプライアンスが下がり、死腔が増えています。`);
    }
    if (lungSpec.fRecruitable >= T.recruitableMin && 1 - lung.o > T.collapsedShare) {
      add('collapse', `開く可能性のある肺のうち、いま開いているのは ${Math.round(lung.o * 100)} % です。閉じている分は、換気されずに血液だけが流れます（シャント）。`);
    }
  }
  if (care) {
    if (care.injuryRatePerHour > T.injuryRate) {
      add('injury', '肺への負担が大きい状態が続いています（肺損傷がたまる速さが上がっています）。吸気の終わりの圧、圧の振れ幅、一回換気量を見てください。');
    }
    if (care.secretions > T.secretions) {
      add('secretions', `分泌物がたまっています（${Math.round(care.secretions * 100)} %）。気道抵抗が上がっています。`);
    }
    if (care.effort && care.effort.pmusMax > T.effort) {
      add('effort', `自発呼吸の努力が強くなっています（Pmus ${care.effort.pmusMax.toFixed(0)} cmH2O、${care.effort.rate.toFixed(0)} 回/min）。pH と SpO2、鎮静の深さが関係します。`);
    }
  }
  if (vitals?.ecmo) {
    if (vitals.ecmo.insufficient) {
      add('drainage', '脱血不良です。設定した血流量が、このカニューレで引ける量を超えています。');
    }
    if (vitals.ecmo.recirculation > T.recirculation) {
      add('recirculation', `再循環率が ${Math.round(vitals.ecmo.recirculation * 100)} % あります。送血した血液の一部が、体をめぐらずに脱血側へ戻っています。先端の位置と、血流量と心拍出量の比が関係します。`);
    }
  }
  return hints;
}
