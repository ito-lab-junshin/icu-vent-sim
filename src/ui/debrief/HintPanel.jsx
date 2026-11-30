import { currentHints } from '../../engine/hints.js';

// ヒント（指導者が「あり」にしたときだけ表示する）。
// モデルの中で起きていることを説明するだけで、ガイドラインの数値や「正しい設定」は示さない
export default function HintPanel({ api }) {
  const { status, breaths, scenario } = api;
  const hints = currentHints({
    lastBreath: breaths.at(-1) ?? null,
    lung: status.lung,
    care: status.care,
    vitals: status.vitals,
    lungSpec: scenario.patient.lung ?? null,
    timeSinceInspStart: status.t - status.lastInspStart,
  });
  return (
    <aside className="hints" aria-label="ヒント" aria-live="polite">
      <strong>ヒント</strong>
      {hints.length === 0
        ? <span className="hints-none">いま、とくに伝えることはありません。</span>
        : <ul>{hints.map((h) => <li key={h.id}>{h.text}</li>)}</ul>}
    </aside>
  );
}
