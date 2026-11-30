import { useState } from 'react';
import BloodGasResult from './BloodGasResult.jsx';
import ImagingResult from './ImagingResult.jsx';
import { SEDATION_LEVELS } from '../../engine/respiratoryDrive.js';
import { setSedation, setProne, giveParalytic, giveBronchodilator, suction } from '../../engine/treatments.js';

// オーダーと処置。VV ECMO は Phase 6 で作る。
// 処置は「鎮静：浅い・中等度・深い」「筋弛緩」などとだけ表示し、薬の名前や用量は出さない。
export default function OrdersPanel({ api }) {
  const { bloodGases, orderBloodGas, images, orderImaging, applyToState, markEvent, status } = api;
  const [open, setOpen] = useState(null); // null | 'bga' | 'xray' | 'ct'
  const care = status.care;
  const act = (fn, label) => { applyToState(fn); markEvent(`処置：${label}`); };
  const count = (kind) => images.filter((r) => r.kind === kind).length;
  const min = (sec) => Math.ceil(sec / 60);
  return (
    <div className="orders">
      <div className="orders-row">
        <span className="orders-title">検査</span>
        <button type="button" onClick={() => { orderBloodGas(); setOpen('bga'); }}>血液ガス</button>
        <button type="button" onClick={() => { orderImaging('xray'); setOpen('xray'); }}>胸部 X 線</button>
        <button type="button" onClick={() => { orderImaging('ct'); setOpen('ct'); }}>胸部 CT</button>
      </div>
      <div className="orders-row">
        <span className="orders-title">結果</span>
        <button type="button" disabled={bloodGases.length === 0} onClick={() => setOpen(open === 'bga' ? null : 'bga')}>血液ガス（{bloodGases.length}）</button>
        <button type="button" disabled={count('xray') === 0} onClick={() => setOpen(open === 'xray' ? null : 'xray')}>X 線（{count('xray')}）</button>
        <button type="button" disabled={count('ct') === 0} onClick={() => setOpen(open === 'ct' ? null : 'ct')}>CT（{count('ct')}）</button>
      </div>
      {care && (
        <>
          <div className="orders-row">
            <span className="orders-title">処置</span>
            <label className="orders-select">
              鎮静
              <select value={care.sedation} onChange={(e) => act((s) => setSedation(s, e.target.value), `鎮静を「${SEDATION_LEVELS.find((l) => l.id === e.target.value).label}」に`)}>
                {SEDATION_LEVELS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
              </select>
            </label>
            <button type="button" onClick={() => act(giveParalytic, '筋弛緩')}>筋弛緩</button>
            <button type="button" aria-pressed={care.prone} onClick={() => act((s) => setProne(s, !care.prone), care.prone ? '仰臥位に戻す' : '腹臥位にする')}>{care.prone ? '仰臥位に戻す' : '腹臥位にする'}</button>
            <button type="button" onClick={() => act(giveBronchodilator, '気管支拡張薬')}>気管支拡張薬</button>
            <button type="button" onClick={() => act(suction, '吸引')}>吸引</button>
          </div>
          <p className="orders-state" aria-live="polite">
            {care.prone ? '腹臥位' : '仰臥位'}（効果 {Math.round(care.proneEffect * 100)} %）
            {care.paralysisLeft > 0 ? `／筋弛緩 残り ${min(care.paralysisLeft)} 分` : ''}
            {care.bronchoEffect > 0.02 ? `／気管支拡張薬の効果 ${Math.round(care.bronchoEffect * 100)} %` : ''}
            ／分泌物 {Math.round(care.secretions * 100)} %
            ／自発呼吸 {care.effort ? `Pmus ${care.effort.pmusMax.toFixed(1)} cmH2O・${care.effort.rate.toFixed(0)} 回/min` : 'なし'}
          </p>
        </>
      )}
      <p className="orders-note">処置の効果の大きさと時間は仮の値。VV ECMO は、画面の下で導入できます</p>
      {open === 'bga' && bloodGases.length > 0 && <BloodGasResult results={bloodGases} onClose={() => setOpen(null)} />}
      {(open === 'xray' || open === 'ct') && count(open) > 0 && <ImagingResult kind={open} results={images} onClose={() => setOpen(null)} />}
    </div>
  );
}
