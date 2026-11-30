// 胸部 CT（横断像 1 枚）の模式図。自作の図で、実際の画像ではない。
// 図の上が腹側、下が背側（脊椎）。findings（engine/imaging.js）の値を描くだけで、ここでは計算しない。
//   consolidation  濃い浸潤（白）、atelectasis 虚脱（灰色。すりガラス状に描く）、残りは含気（黒）
//   dependentShare 浸潤と虚脱のうち背側にある割合。腹臥位の効果が出ると、腹側に移る
//   hyperinflation 過膨張 → 含気している部分をより暗くする
export default function ChestCt({ findings, id }) {
  const { consolidation, atelectasis, hyperinflation, dependentShare, prone } = findings;
  const top = 34; // 肺の腹側の端
  const bottom = 132; // 肺の背側の端
  const h = bottom - top;
  const dorsal = dependentShare;
  const ventral = 1 - dependentShare;
  const band = (share) => ({ solid: consolidation * share * h, glass: atelectasis * share * h });
  const d = band(dorsal);
  const v = band(ventral);
  const air = hyperinflation > 0.3 ? '#030405' : '#0d1013';
  return (
    <svg viewBox="0 0 200 170" className="img-svg" role="img" aria-label="胸部 CT の模式図">
      <defs>
        <clipPath id={`${id}-lungs`}>
          <ellipse cx="58" cy="83" rx="40" ry="50" />
          <ellipse cx="142" cy="83" rx="40" ry="50" />
        </clipPath>
      </defs>
      <rect width="200" height="170" fill="#000" />
      {/* 胸壁 */}
      <ellipse cx="100" cy="85" rx="94" ry="70" fill="#6a7177" />
      {/* 肺 */}
      <ellipse cx="58" cy="83" rx="40" ry="50" fill={air} />
      <ellipse cx="142" cy="83" rx="40" ry="50" fill={air} />
      <g clipPath={`url(#${id}-lungs)`}>
        {/* 背側：下から、濃い浸潤、その腹側に虚脱 */}
        <rect x="10" y={bottom - d.solid} width="180" height={d.solid + 10} fill="#e4e8eb" />
        <rect x="10" y={bottom - d.solid - d.glass} width="180" height={d.glass} fill="#8b939a" opacity="0.75" />
        {/* 腹側：上から */}
        <rect x="10" y={top - 10} width="180" height={v.solid + 10} fill="#e4e8eb" />
        <rect x="10" y={top + v.solid} width="180" height={v.glass} fill="#8b939a" opacity="0.75" />
      </g>
      {/* 縦隔、心臓、脊椎 */}
      <ellipse cx="100" cy="74" rx="24" ry="30" fill="#9aa2a8" />
      <circle cx="100" cy="128" r="11" fill="#eef1f3" />
      <circle cx="100" cy="128" r="4" fill="#6a7177" />
      <text x="100" y="12" fill="#c9d0d5" fontSize="9" textAnchor="middle">腹側</text>
      <text x="100" y="166" fill="#c9d0d5" fontSize="9" textAnchor="middle">背側{prone ? '（腹臥位：いま上になっている側）' : '（仰臥位：いま下になっている側）'}</text>
      <text x="6" y="88" fill="#c9d0d5" fontSize="9">R</text>
    </svg>
  );
}
