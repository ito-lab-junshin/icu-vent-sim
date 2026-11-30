import { formatSetting } from './ventSettings.js';

// 丸いコントロール（Hamilton C6 風、Evita V800 風で共用）。
// 押すと選択され、上下の矢印キーや画面のノブで値を変えられる。Enter で確定、Esc で取り消し。
// 色は機種ごとの CSS で決める（data-selected、data-pending）。
// onSelect は、もう一度押したときの動き（Hamilton C6 風では確定）も画面側で決める
export default function Dial({ id, def, value, pending, selected, onSelect, onNudge, onConfirm, onCancel, note }) {
  const onKeyDown = (e) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); if (!selected) onSelect(id); onNudge(id, +1); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); if (!selected) onSelect(id); onNudge(id, -1); }
    else if (e.key === 'Enter') { e.preventDefault(); onConfirm(); }
    else if (e.key === 'Escape') { e.preventDefault(); onCancel(); }
  };
  const range = def.type === 'number' ? `　範囲 ${def.min}〜${def.max}${def.unit ? ` ${def.unit}` : ''}` : '';
  return (
    <button
      type="button"
      className="dial"
      data-pending={pending || undefined}
      data-selected={selected || undefined}
      aria-pressed={selected}
      title={`${def.title}${range}${note ? `（${note}）` : ''}`}
      aria-label={`${def.title} ${formatSetting(def, value)}${def.unit ? ` ${def.unit}` : ''}${pending ? '（保留）' : ''}`}
      onClick={() => onSelect(id)}
      onKeyDown={onKeyDown}
    >
      <span className="dial-value">{formatSetting(def, value)}</span>
      <span className="dial-unit">{def.unit || ' '}</span>
      <span className="dial-label">{def.label}</span>
    </button>
  );
}
