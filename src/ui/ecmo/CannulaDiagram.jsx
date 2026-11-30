// カニューレの位置の模式図（自作）。上が頭側。上大静脈－右房－下大静脈を縦に描き、脱血と送血の先端の位置を示す。
// 位置は模式的で、実際の解剖の寸法ではない。再循環：送血した血液（赤）が、脱血の先端（青）に吸い込まれる分
export default function CannulaDiagram({ ecmo, recirculation }) {
  const ra = 100; // 右房の中心の高さ
  const scale = 3; // 1 cm あたりの長さ
  const dl = ecmo.config === 'dl';
  // 送血の先端は右房（大腿－大腿では右房の少し下）。脱血の先端は、そこから tipDistance cm 尾側（下大静脈）
  const returnY = ecmo.config === 'femFem' ? ra + 6 : ra - 4;
  const drainY = Math.min(206, returnY + ecmo.tipDistance * scale);
  const r = Math.round(recirculation * 100);
  return (
    <svg viewBox="0 0 200 230" className="ecmo-diagram" role="img" aria-label={`カニューレの位置の模式図。再循環率 ${r} %`}>
      <rect width="200" height="230" fill="#12171b" />
      {/* 上大静脈、右房、下大静脈 */}
      <rect x="88" y="6" width="24" height="218" rx="10" fill="#27405c" />
      <ellipse cx="112" cy={ra} rx="34" ry="26" fill="#2f5075" />
      <text x="150" y={ra - 30} fill="#9aa5ad" fontSize="10">右房</text>
      <text x="118" y="18" fill="#9aa5ad" fontSize="10">上大静脈</text>
      <text x="118" y="222" fill="#9aa5ad" fontSize="10">下大静脈</text>
      <text x="150" y={ra + 8} fill="#9aa5ad" fontSize="9">→ 三尖弁</text>
      {dl ? (
        <>
          {/* ダブルルーメン：内頸静脈から 1 本。上大静脈と下大静脈から脱血し、右房の送血口から三尖弁に向けて送血 */}
          <rect x="96" y="0" width="8" height={ra + 46} fill="#c9d0d5" />
          <circle cx="100" cy={ra - 44} r="5" fill="#4aa3ff" /><circle cx="100" cy={ra + 44} r="5" fill="#4aa3ff" />
          <circle cx="100" cy={ra} r="5" fill="#ff6b6f" />
          <path d={ecmo.dlAligned ? `M 104 ${ra} L 134 ${ra}` : `M 104 ${ra} Q 120 ${ra + 24} 104 ${ra + 40}`} stroke="#ff6b6f" strokeWidth="2.5" fill="none" markerEnd="url(#arrow)" />
          <text x="6" y={ra - 40} fill="#4aa3ff" fontSize="10">脱血口</text>
          <text x="6" y={ra + 4} fill="#ff6b6f" fontSize="10">送血口{ecmo.dlAligned ? '' : '（ずれ）'}</text>
        </>
      ) : (
        <>
          <rect x="92" y={drainY} width="7" height={230 - drainY} fill="#c9d0d5" />
          <circle cx="95.5" cy={drainY} r="5.5" fill="#4aa3ff" />
          {ecmo.config === 'femIJ'
            ? <rect x="101" y="0" width="6" height={returnY} fill="#e8ecee" />
            : <rect x="102" y={returnY} width="6" height={230 - returnY} fill="#e8ecee" />}
          <circle cx="104.5" cy={returnY} r="5" fill="#ff6b6f" />
          <path d={`M 110 ${returnY} L 136 ${ra}`} stroke="#ff6b6f" strokeWidth="2.5" fill="none" markerEnd="url(#arrow)" />
          <text x="6" y={drainY + 4} fill="#4aa3ff" fontSize="10">脱血の先端</text>
          <text x="6" y={returnY - 6} fill="#ff6b6f" fontSize="10">送血の先端</text>
          <line x1="80" y1={returnY} x2="80" y2={drainY} stroke="#9aa5ad" strokeDasharray="3 3" />
          <text x="34" y={(returnY + drainY) / 2 + 4} fill="#9aa5ad" fontSize="10">{ecmo.tipDistance} cm</text>
        </>
      )}
      <defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="#ff6b6f" /></marker></defs>
      <text x="6" y="14" fill="#e8ecee" fontSize="11">再循環 {r} %</text>
    </svg>
  );
}
