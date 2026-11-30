// 胸部 X 線・CT の模式図に渡す値（Phase 4B）。純粋関数。
// 肺の状態から「どの領域がどれだけ白いか」を数値で返し、画面はそれを描くだけにする。
// 模式図であり、実際の画像の所見を再現したものではない。
import { overdistension } from './lungUnits.js';
import { effectiveLung } from './patientDynamics.js';

// 返り値：
//   consolidation  濃い浸潤の割合（非リクルート区画。0〜1）
//   atelectasis    虚脱している割合（リクルート可能区画のうち閉じている分。0〜1）
//   aerated        含気している割合（0〜1）
//   opacity        白い領域の割合 = consolidation + atelectasis
//   hyperinflation 過膨張の程度（0〜1）。肺野が暗く、横隔膜が下がる
//   dependentShare 浸潤のうち背側にある割合（1 = すべて背側、0 = すべて腹側）。腹臥位の効果で入れ替わる
//   prone          いま腹臥位か
// model: 過膨張の程度 = シナリオごとの値（COPD で高い）+ 吸気終末の肺胞圧による過膨張の進み具合の半分。上限 1
export function imagingFindings(slow, patient, imaging = {}) {
  const lung = effectiveLung(patient.lung, slow, patient.dynamics);
  const consolidation = lung.fNon;
  const atelectasis = lung.fRecruitable * (1 - slow.o);
  const aerated = Math.max(0, 1 - consolidation - atelectasis);
  const proneEffect = slow.proneEffect ?? 0;
  return {
    consolidation,
    atelectasis,
    aerated,
    opacity: consolidation + atelectasis,
    hyperinflation: Math.min(1, (imaging.hyperinflationBase ?? 0) + 0.5 * overdistension(slow.pEndInsp)),
    dependentShare: 1 - proneEffect,
    prone: Boolean(slow.care?.prone),
    // VV ECMO のカニューレ（導入後は X 線に位置を描く）
    ecmo: imaging.ecmo ? { config: imaging.ecmo.config, tipDistance: imaging.ecmo.tipDistance, dlAligned: imaging.ecmo.dlAligned } : null,
  };
}

// 画像 1 回分の記録。t は撮影時刻（秒）
export function imagingResult(kind, slow, patient, imaging, t) {
  return { kind, t, ...imagingFindings(slow, patient, imaging) };
}
