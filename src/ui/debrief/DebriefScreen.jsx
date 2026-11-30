import { eventOutcomes, OUTCOME_ITEMS } from '../../engine/debrief.js';
import TrendChart from '../time/TrendChart.jsx';
import { formatElapsed } from '../time/TimeControl.jsx';

// 振り返り。設定変更の履歴、経過のグラフ、各変更のあとに起きた変化を表示する。
// モデルの中で起きたことを並べるだけで、良い・悪いの判定や、ガイドラインの数値との比較はしない

const DEBRIEF_ITEMS = [
  { key: 'spO2', label: 'SpO2（%）', color: '#5bd0e6', min: 80, max: 100, digits: 0 },
  { key: 'paCO2', label: 'PaCO2（mmHg）', color: '#f2c14e', min: 30, max: 60, digits: 0 },
  { key: 'pEndInsp', label: '吸気終末の肺胞圧（cmH2O）', color: '#ff7a7a', min: 0, max: 40, digits: 1 },
  { key: 'drivingPressure', label: '圧の振れ幅（cmH2O）', color: '#d9a8ff', min: 0, max: 20, digits: 1 },
  { key: 'mechanicalPower', label: 'メカニカルパワー（J/min）', color: '#6cb6ff', min: 0, max: 30, digits: 1 },
  { key: 'openPct', label: '開いている肺（%）', color: '#5fd38d', min: 0, max: 100, digits: 0 },
  { key: 'injury', label: '肺損傷指数', color: '#e8ecee', min: 0, max: 0.2, digits: 3 },
];

export default function DebriefScreen({ api, onClose }) {
  const { sim, status, scenario } = api;
  const { events, trend } = sim.current;
  const outcomes = eventOutcomes(events, trend, status.t);
  const first = trend[0];
  const last = trend.at(-1);
  return (
    <div className="debrief" role="dialog" aria-label="振り返り">
      <div className="debrief-head">
        <h2>振り返り：{scenario.name}（経過時間 {formatElapsed(status.t)}）</h2>
        <button type="button" onClick={onClose}>シミュレータに戻る</button>
      </div>
      <p className="debrief-note">
        設定や処置を変えたあとに、モデルの中で何が起きたかを並べています。良い・悪いの判定や、ガイドラインの数値との比較はしていません。
        肺損傷指数などの値は教育用モデルのもので、実際の患者で測れる値ではありません。
      </p>

      <h3>はじめと、いまの値</h3>
      {first && last ? (
        <table className="debrief-table">
          <thead><tr><th>項目</th><th>はじめ（{formatElapsed(first.t)}）</th><th>いま（{formatElapsed(last.t)}）</th></tr></thead>
          <tbody>
            {OUTCOME_ITEMS.map((it) => (
              <tr key={it.key}>
                <th>{it.label}{it.unit ? `（${it.unit}）` : ''}</th>
                <td>{first[it.key] == null ? '—' : first[it.key].toFixed(it.digits)}</td>
                <td>{last[it.key] == null ? '—' : last[it.key].toFixed(it.digits)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="debrief-note">まだ記録がありません（1 分たつと表示されます）。</p>}

      <h3>経過（点線は、設定や処置を変えた時刻）</h3>
      <TrendChart api={api} items={DEBRIEF_ITEMS} className="trend-canvas debrief-canvas" initialRange="all" />

      <h3>変更の履歴と、そのあとに起きたこと</h3>
      {outcomes.length === 0 ? (
        <p className="debrief-note">まだ、設定や処置を変えていません。</p>
      ) : (
        <ol className="debrief-events">
          {outcomes.map((o, i) => (
            <li key={`${o.t}-${i}`} data-passive={o.passive || undefined}>
              <span className="debrief-time">{formatElapsed(o.t)}</span>
              <div>
                <p className="debrief-label">{o.label}</p>
                {o.text && <p className="debrief-text">{o.text}</p>}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
