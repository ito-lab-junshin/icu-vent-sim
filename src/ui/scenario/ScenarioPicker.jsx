import { useState } from 'react';
import { SCENARIOS } from '../../scenarios/index.js';
import ConfirmButton from '../common/ConfirmButton.jsx';

// シナリオの選択。選ぶと、その患者で最初から始まる（経過時間 0、トレンドは空）。
// 途中で選び直す・やり直すときは、画面の中で確認してから行う（window.confirm は埋め込みの画面では使えない）。
export default function ScenarioPicker({ scenario, started, onStart }) {
  const [pending, setPending] = useState(null); // 選び直そうとしているシナリオの id
  const choose = (id) => {
    if (id === scenario.id) return;
    if (started) setPending(id);
    else onStart(id);
  };
  return (
    <span className="scenario">
      <label>
        シナリオ
        <select value={pending ?? scenario.id} onChange={(e) => choose(e.target.value)}>
          {SCENARIOS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      {pending
        ? (
          <span className="confirm" role="group" aria-label="シナリオを変える確認">
            <span className="confirm-q">いまの経過を消して、変えますか。</span>
            <button type="button" className="confirm-yes" onClick={() => { const id = pending; setPending(null); onStart(id); }}>はい</button>
            <button type="button" onClick={() => setPending(null)}>やめる</button>
          </span>
        )
        : <ConfirmButton question="いまの経過を消して、最初からやり直しますか。" needConfirm={started} onConfirm={() => onStart(scenario.id)}>最初からやり直す</ConfirmButton>}
    </span>
  );
}
