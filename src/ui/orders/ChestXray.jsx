// 胸部 X 線（正面）の模式図。自作の図で、実際の画像ではない。
// findings（engine/imaging.js）の値を描くだけで、ここでは計算しない。
//   opacity        白い領域の割合 → 肺野の下から、その高さまで白くする
//   consolidation  濃い浸潤の割合 → 白さの濃さ
//   hyperinflation 過膨張 → 肺野を縦に長く・暗くし、横隔膜を下げて平らにする
export default function ChestXray({ findings, id }) {
  const { opacity, consolidation, hyperinflation } = findings;
  const top = 34;
  const bottom = 150 + 22 * hyperinflation; // 横隔膜の高さ
  const height = bottom - top;
  const dome = 14 * (1 - hyperinflation); // 横隔膜の丸み
  const white = Math.min(1, opacity) * height;
  const density = opacity > 0 ? 0.3 + 0.6 * Math.min(1, consolidation / opacity) : 0;
  const lungFill = hyperinflation > 0.3 ? '#050607' : '#101316';
  const lung = (x0, x1, flip) => {
    const mid = (x0 + x1) / 2;
    const inner = flip ? x0 : x1;
    const outer = flip ? x1 : x0;
    return `M ${mid} ${top} C ${outer} ${top + 8}, ${outer} ${bottom - 30}, ${outer} ${bottom}
            Q ${mid} ${bottom - dome * 2} ${inner} ${bottom - dome}
            C ${inner} ${bottom - 60}, ${inner} ${top + 30}, ${mid} ${top} Z`;
  };
  const right = lung(34, 92, false); // 画面の左が患者の右
  const left = lung(108, 166, true);
  return (
    <svg viewBox="0 0 200 210" className="img-svg" role="img" aria-label="胸部 X 線の模式図">
      <defs>
        <clipPath id={`${id}-lungs`}><path d={right} /><path d={left} /></clipPath>
        <linearGradient id={`${id}-haze`} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="#e9edf0" stopOpacity={density} />
          <stop offset="0.75" stopColor="#e9edf0" stopOpacity={density * 0.8} />
          <stop offset="1" stopColor="#e9edf0" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="200" height="210" fill="#000" />
      {/* 胸郭と軟部 */}
      <path d="M 18 30 Q 100 4 182 30 L 190 200 L 10 200 Z" fill="#5d646a" />
      {/* 縦隔と心臓 */}
      <rect x="92" y="14" width="16" height="186" fill="#8d959b" />
      <path d={`M 96 ${bottom - 62} Q 132 ${bottom - 58} 138 ${bottom - 8} L 86 ${bottom - 8} Q 84 ${bottom - 40} 96 ${bottom - 62} Z`} fill="#9aa2a8" />
      {/* 肺野 */}
      <path d={right} fill={lungFill} />
      <path d={left} fill={lungFill} />
      {/* 浸潤影 */}
      <g clipPath={`url(#${id}-lungs)`}>
        <rect x="20" y={bottom - white} width="160" height={white + 4} fill={`url(#${id}-haze)`} />
      </g>
      {/* 肋骨 */}
      {[0, 1, 2, 3, 4, 5].map((k) => (
        <g key={k} stroke="#c9d0d5" strokeOpacity="0.16" strokeWidth="2.5" fill="none">
          <path d={`M 96 ${top + 6 + k * 20} Q 60 ${top - 4 + k * 20} 32 ${top + 22 + k * 20}`} />
          <path d={`M 104 ${top + 6 + k * 20} Q 140 ${top - 4 + k * 20} 168 ${top + 22 + k * 20}`} />
        </g>
      ))}
      {/* 気管チューブ */}
      <line x1="100" y1="4" x2="100" y2={top + 22} stroke="#f2f4f5" strokeWidth="2" />
      {/* VV ECMO のカニューレ（導入後）。右房は縦隔の右寄り（画面の左寄り）。先端の位置は模式的 */}
      {findings.ecmo && (findings.ecmo.config === 'dl' ? (
        <path d={`M 84 0 L 88 ${bottom - 30}`} stroke="#f2f4f5" strokeWidth="3.5" fill="none" />
      ) : (
        <>
          <path d={`M 90 210 L 90 ${bottom - 34 + Math.min(40, findings.ecmo.tipDistance)}`} stroke="#f2f4f5" strokeWidth="3.5" fill="none" />
          {findings.ecmo.config === 'femIJ'
            ? <path d={`M 84 0 L 88 ${bottom - 40}`} stroke="#f2f4f5" strokeWidth="2.5" fill="none" />
            : <path d={`M 95 210 L 93 ${bottom - 36}`} stroke="#f2f4f5" strokeWidth="2.5" fill="none" />}
        </>
      ))}
      <text x="6" y="14" fill="#c9d0d5" fontSize="9">R</text>
    </svg>
  );
}
