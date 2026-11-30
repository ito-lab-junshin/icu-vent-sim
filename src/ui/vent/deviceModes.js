// 換気モードの選択（3 機種で共用。純粋関数）。
// 共有の設定では、モードを mode（AC／SPONT／BILEVEL）、mandatoryType（VC／PC／VC+）、bilevelKind（APRV／BIPAP）で持つ。
// 画面では、共通 ID（VC-AC など）ごとに、機種の表示名（MODE_NAMES）で選ぶ。
import { MODE_NAMES } from '../../config/ventLayouts.js';

// 画面に並べる順
export const COMMON_MODE_IDS = ['VC-AC', 'PC-AC', 'PRVC', 'PSV', 'BIPAP', 'APRV'];

// 共通 ID → 共有の設定に入れる値
const STORE = {
  'VC-AC': { mode: 'AC', mandatoryType: 'VC' },
  'PC-AC': { mode: 'AC', mandatoryType: 'PC' },
  PRVC: { mode: 'AC', mandatoryType: 'VC+' },
  PSV: { mode: 'SPONT' },
  BIPAP: { mode: 'BILEVEL', bilevelKind: 'BIPAP' },
  APRV: { mode: 'BILEVEL', bilevelKind: 'APRV' },
};
export const storeValuesForMode = (commonId) => STORE[commonId];

// 共有の設定 → 画面に出す共通 ID（2 レベルの圧のモードは、APRV か BIPAP かを区別する）
export function displayModeId(values) {
  if (values.mode === 'SPONT') return 'PSV';
  if (values.mode === 'BILEVEL') return values.bilevelKind === 'BIPAP' ? 'BIPAP' : 'APRV';
  return { VC: 'VC-AC', PC: 'PC-AC', 'VC+': 'PRVC' }[values.mandatoryType];
}

export const modeName = (commonId, deviceId) => MODE_NAMES[commonId][deviceId].name;
export const displayModeName = (values, deviceId) => modeName(displayModeId(values), deviceId);

// 機種の画面に並べるモードの一覧。同じ表示名のもの（PB980 風の BiLevel）は 1 つにまとめる
export function modeChoices(deviceId) {
  const seen = new Set();
  return COMMON_MODE_IDS.filter((id) => {
    const name = modeName(id, deviceId);
    if (seen.has(name)) return false;
    seen.add(name);
    return true;
  }).map((id) => ({ id, name: modeName(id, deviceId) }));
}
