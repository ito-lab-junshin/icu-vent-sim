// 振り返り（Phase 7）。純粋関数。
// 設定変更の履歴と、そのあとに起きた変化をまとめる。モデルの中で起きたことを並べるだけで、
// ガイドラインの数値や「正しい設定」との比較、良い・悪いの判定はしない。

// 人工呼吸器の設定（エンジンの settings）の名前と表示
const SETTING_LABELS = {
  mode: { label: 'モード', show: (v) => v },
  rr: { label: '呼吸回数', show: (v) => `${v} 回/min` },
  vt: { label: '一回換気量', show: (v) => `${Math.round(v * 1000)} mL` },
  targetVt: { label: '目標の一回換気量', show: (v) => `${Math.round(v * 1000)} mL` },
  flow: { label: '最大流量', show: (v) => `${Math.round(v * 60)} L/min` },
  flowPattern: { label: '流量波形', show: (v) => (v === 'ramp' ? '漸減波' : '矩形波') },
  ti: { label: '吸気時間', show: (v) => `${v.toFixed(2)} s` },
  deltaP: { label: '吸気圧（PEEP 上）', show: (v) => `${v} cmH2O` },
  riseTime: { label: '立ち上がり', show: (v) => `${v} s` },
  ps: { label: 'プレッシャーサポート', show: (v) => `${v} cmH2O` },
  etsPct: { label: '呼気への切り替え', show: (v) => `${v} %` },
  triggerFlow: { label: 'フロートリガ', show: (v) => `${(v * 60).toFixed(1)} L/min` },
  peep: { label: 'PEEP', show: (v) => `${v} cmH2O` },
  pHigh: { label: '高圧', show: (v) => `${v} cmH2O` },
  pLow: { label: '低圧', show: (v) => `${v} cmH2O` },
  tHigh: { label: '高圧の時間', show: (v) => `${v} s` },
  tLow: { label: '低圧の時間', show: (v) => `${v} s` },
  fio2: { label: 'O2', show: (v) => `${Math.round(v * 100)} %` },
  pPeakAlarm: { label: '回路内圧上限', show: (v) => `${v} cmH2O` },
  pLimit: { label: 'リミット圧', show: (v) => `${v} cmH2O` },
  pawHighAlarm: { label: 'Paw high', show: (v) => `${v} cmH2O` },
};
// モードごとに、実際に使われる設定（使われない設定の変更は履歴に出さない）
const USED = {
  'VC-AC': ['rr', 'vt', 'flow', 'flowPattern', 'ti', 'triggerFlow', 'peep'],
  'PC-AC': ['rr', 'deltaP', 'ti', 'riseTime', 'triggerFlow', 'peep'],
  PRVC: ['rr', 'targetVt', 'ti', 'riseTime', 'triggerFlow', 'peep'],
  PSV: ['ps', 'etsPct', 'riseTime', 'triggerFlow', 'peep'],
  APRV: ['pHigh', 'pLow', 'tHigh', 'tLow', 'riseTime'],
};
const ALWAYS = ['mode', 'fio2', 'pPeakAlarm', 'pLimit', 'pawHighAlarm'];

// 設定の変更を文にする。変わっていなければ null
export function describeSettingsChange(prev, next) {
  const keys = [...ALWAYS, ...(USED[next.mode] ?? [])];
  const parts = [];
  const modeChanged = prev.mode !== next.mode;
  for (const key of keys) {
    if (next[key] == null) continue;
    const { label, show } = SETTING_LABELS[key];
    // モードを変えたときは、新しいモードで使う設定をすべて書く（値が同じでも、使われ始めた設定なので）
    if (modeChanged && key !== 'mode' && !ALWAYS.includes(key)) {
      parts.push(`${label} ${show(next[key])}`);
      continue;
    }
    if (prev[key] === next[key]) continue;
    // 量規定の吸気時間は、一回換気量と流量から決まるので、それらが変わったときは出さない
    if (key === 'ti' && next.mode === 'VC-AC' && (prev.vt !== next.vt || prev.flow !== next.flow || prev.flowPattern !== next.flowPattern)) continue;
    parts.push(prev[key] == null ? `${label} ${show(next[key])}` : `${label} ${show(prev[key])} → ${show(next[key])}`);
  }
  return parts.length > 0 ? parts.join('、') : null;
}

// 振り返りで見る項目（トレンドの記録のキー）
export const OUTCOME_ITEMS = [
  { key: 'spO2', label: 'SpO2', unit: '%', digits: 0 },
  { key: 'paCO2', label: 'PaCO2', unit: 'mmHg', digits: 0 },
  { key: 'map', label: '平均血圧', unit: 'mmHg', digits: 0 },
  { key: 'pEndInsp', label: '吸気終末の肺胞圧', unit: 'cmH2O', digits: 1 },
  { key: 'drivingPressure', label: '圧の振れ幅', unit: 'cmH2O', digits: 1 },
  { key: 'mechanicalPower', label: 'メカニカルパワー', unit: 'J/min', digits: 1 },
  { key: 'openPct', label: '開いている肺', unit: '%', digits: 0 },
  { key: 'injury', label: '肺損傷指数', unit: '', digits: 3 },
];

// model: 設定を変えたあと、どれだけ先の値と比べるか。次の変更まで、長くても 60 分
export const OUTCOME_WINDOW_SEC = 3600;
// model: 「変わった」と書く境目（項目ごとの差）。これより小さい変化は書かない
const NOTICEABLE = { spO2: 1, paCO2: 2, map: 3, pEndInsp: 1, drivingPressure: 1, mechanicalPower: 2, openPct: 5, injury: 0.01 };

const pointAt = (trend, t) => {
  let found = null;
  for (const p of trend) {
    if (p.t <= t + 1e-6) found = p;
    else break;
  }
  return found ?? trend[0] ?? null;
};

// 各変更のあとに起きた変化。events = [{ t, label, passive }]（古い順）、trend = トレンドの記録（古い順）、tEnd = いまの時刻。
// passive（時間を進めた、という記録）は、区切りにしない：その前の変更の「そのあと」は、時間を進めた先まで含める
// 返り値：[{ t, label, tAfter, changes: [{ key, label, unit, before, after }], text }]
export function eventOutcomes(events, trend, tEnd) {
  return events.map((ev, i) => {
    if (ev.passive) return { ...ev, tAfter: ev.t, changes: [], text: '' };
    const next = events.slice(i + 1).find((x) => !x.passive)?.t ?? Infinity;
    const tAfter = Math.min(next, ev.t + OUTCOME_WINDOW_SEC, tEnd);
    const before = pointAt(trend, ev.t);
    const after = pointAt(trend, tAfter);
    const changes = [];
    if (before && after && after.t > before.t) {
      for (const it of OUTCOME_ITEMS) {
        const a = before[it.key];
        const b = after[it.key];
        if (a == null || b == null) continue;
        if (Math.abs(b - a) >= NOTICEABLE[it.key]) changes.push({ ...it, before: a, after: b });
      }
    }
    const minutes = Math.round((tAfter - ev.t) / 60);
    let text;
    if (!before || !after || after.t <= before.t) text = 'まだ記録がありません（変更から 1 分以上たつと表示されます）。';
    else if (changes.length === 0) text = `その後 ${minutes} 分で、目立った変化はありませんでした。`;
    else {
      text = `その後 ${minutes} 分で、${changes.map((c) => `${c.label}が ${c.before.toFixed(c.digits)} → ${c.after.toFixed(c.digits)}${c.unit ? ` ${c.unit}` : ''}`).join('、')} になりました。`;
    }
    return { ...ev, tAfter, changes, text };
  });
}
