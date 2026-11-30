// 機種の画面で共用する、表示用の小さな関数（純粋関数）
import { lToMl, complianceToMl } from '../../engine/units.js';
import { formatIE } from '../../engine/breathMetrics.js';

const fmt = (x, digits) => (x == null || !Number.isFinite(x) ? '—' : x.toFixed(digits));
const lastWith = (breaths, key) => {
  for (let i = breaths.length - 1; i >= 0; i -= 1) if (breaths[i][key] != null) return breaths[i];
  return null;
};

// 実測値（表示用の文字列）。エンジンの 1 呼吸ごとの実測値を、単位の換算と丸めだけで表示用にする
export function measuredValues(breaths, summary, o2) {
  const b = breaths.at(-1) ?? null;
  const plat = lastWith(breaths, 'pplat');
  const hold = lastWith(breaths, 'totalPeep');
  const has = b != null;
  return {
    ppeak: fmt(b?.pip, 0),
    pmean: fmt(b?.pmean, 1),
    peep: fmt(b?.peepSet, 0),
    ie: formatIE(b?.ieRatio),
    rr: has ? fmt(summary.rrTotal, 0) : '—',
    rrSpont: has ? fmt(summary.rrSpontaneous, 0) : '—',
    vte: has ? fmt(lToMl(b.vte), 0) : '—',
    vti: has ? fmt(lToMl(b.vti), 0) : '—',
    mve: has ? fmt(summary.mve, 1) : '—',
    o2: fmt(o2, 0),
    pplat: fmt(plat?.pplat, 0),
    cstat: plat?.cstat != null ? fmt(complianceToMl(plat.cstat), 0) : '—',
    raw: fmt(plat?.raw, 0),
    totalPeep: fmt(hold?.totalPeep, 1),
    autoPeep: fmt(hold?.autoPeep, 1),
  };
}

// 共有の設定のうち、いまのモードで使うもの（3 機種で同じ）
export { settingKeysFor } from './pb980/settingsMap.js';
