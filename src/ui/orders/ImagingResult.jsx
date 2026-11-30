import ChestXray from './ChestXray.jsx';
import ChestCt from './ChestCt.jsx';
import { formatElapsed } from '../time/TimeControl.jsx';

const KIND = { xray: { label: '胸部 X 線', View: ChestXray }, ct: { label: '胸部 CT', View: ChestCt } };

// 胸部 X 線・CT の結果。最新の画像と、同じ検査の前回の画像を並べる
export default function ImagingResult({ kind, results, onClose }) {
  const { label, View } = KIND[kind];
  const mine = results.filter((r) => r.kind === kind);
  const latest = mine.at(-1);
  const previous = mine.at(-2);
  const pct = (x) => `${Math.round(x * 100)} %`;
  const Panel = ({ r, title, id }) => (
    <figure className="img-panel">
      <figcaption>{title}（{formatElapsed(r.t)}{r.prone ? '、腹臥位' : ''}）</figcaption>
      <View findings={r} id={id} />
      <p className="img-values">濃い浸潤 {pct(r.consolidation)}、虚脱 {pct(r.atelectasis)}、含気 {pct(r.aerated)}</p>
    </figure>
  );
  return (
    <div className="bga img" role="dialog" aria-label={`${label}の結果`}>
      <div className="bga-head">
        <h3>{label}</h3>
        <button type="button" onClick={onClose}>閉じる</button>
      </div>
      <div className="img-row">
        {previous && <Panel r={previous} title="前回" id={`${kind}-prev`} />}
        <Panel r={latest} title="今回" id={`${kind}-now`} />
      </div>
      <p className="bga-note">
        模式図です。実際の画像ではありません。撮影した時刻の肺の状態を描いています（待ち時間は入れていません）。
        割合は、肺全体に対する値です。
      </p>
    </div>
  );
}
