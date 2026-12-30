import { useState } from 'react';
import ConfirmButton from '../common/ConfirmButton.jsx';
import { ECMO_CONFIGS, DRAIN_SIZES, RETURN_SIZES, DL_SIZES, ecmoFlowState } from '../../engine/ecmo.js';
import CannulaDiagram from './CannulaDiagram.jsx';
import Unverified from '../vent/Unverified.jsx';

// VV ECMO の導入とコンソール。特定の機種の画面には似せていない。
// カニューレは一般名とサイズだけを選ぶ（製品名は出さない）。値と効果の大きさは仮のもの。
// 人工呼吸器の設定の推奨値は表示しない（ELSO ガイドラインの原文で確認するまで）。

const INITIAL = { config: 'femIJ', drainFr: 25, returnFr: 19, tipDistance: 15, dlAligned: true, flowSet: 4.0, sweep: 4.0, fdo2: 1.0 };

function Stepper({ label, unit, value, min, max, step, digits = 1, onChange }) {
  const set = (v) => onChange(Number(Math.min(max, Math.max(min, v)).toFixed(3)));
  return (
    <div className="ecmo-stepper">
      <span className="ecmo-stepper-label">{label}</span>
      <button type="button" onClick={() => set(value - step)} aria-label={`${label}を下げる`}>−</button>
      <span className="ecmo-stepper-value">{value.toFixed(digits)}<small>{unit}</small></span>
      <button type="button" onClick={() => set(value + step)} aria-label={`${label}を上げる`}>＋</button>
    </div>
  );
}

function CannulaChoices({ draft, set }) {
  const dl = draft.config === 'dl';
  const pick = (key, list) => (
    <div className="ecmo-choice">
      {list.map((fr) => <button key={fr} type="button" aria-pressed={draft[key] === fr} onClick={() => set({ [key]: fr })}>{fr} Fr</button>)}
    </div>
  );
  return (
    <>
      <h4>カニューレの構成</h4>
      <div className="ecmo-choice">
        {ECMO_CONFIGS.map((c) => (
          <button key={c.id} type="button" aria-pressed={draft.config === c.id} onClick={() => set({ config: c.id, drainFr: c.id === 'dl' ? 31 : 25 })}>{c.label}</button>
        ))}
      </div>
      <h4>{dl ? 'カニューレの太さ' : '脱血カニューレの太さ'}</h4>
      {pick('drainFr', dl ? DL_SIZES : DRAIN_SIZES)}
      {!dl && (<><h4>送血カニューレの太さ</h4>{pick('returnFr', RETURN_SIZES)}</>)}
      <h4>先端の位置</h4>
      {dl ? (
        <div className="ecmo-choice">
          <button type="button" aria-pressed={draft.dlAligned} onClick={() => set({ dlAligned: true })}>送血口が三尖弁の方を向いている</button>
          <button type="button" aria-pressed={!draft.dlAligned} onClick={() => set({ dlAligned: false })}>送血口がずれている</button>
        </div>
      ) : (
        <label className="ecmo-range">
          脱血と送血の先端の間の距離：{draft.tipDistance} cm
          <input type="range" min={2} max={30} step={1} value={draft.tipDistance} onChange={(e) => set({ tipDistance: Number(e.target.value) })} />
        </label>
      )}
    </>
  );
}

export default function EcmoConsole({ api }) {
  const { ecmo, setEcmo, status } = api;
  const [setupOpen, setSetupOpen] = useState(false);
  const [draft, setDraft] = useState(INITIAL);
  const v = status.vitals;
  const co = v?.co ?? 5;

  if (!ecmo) {
    const preview = ecmoFlowState(draft, co);
    return (
      <section className="ecmo" aria-label="VV ECMO">
        <div className="ecmo-head">
          <h2>VV ECMO</h2>
          {!setupOpen && <button type="button" onClick={() => setSetupOpen(true)}>VV ECMO を導入する</button>}
          <span className="ecmo-note">導入するかどうかの目安（適応）は表示しません。値と効果の大きさは仮のものです。</span>
        </div>
        {setupOpen && (
          <div className="ecmo-setup">
            <div className="ecmo-setup-form">
              <CannulaChoices draft={draft} set={(patch) => setDraft((d) => ({ ...d, ...patch }))} />
              <p className="ecmo-note">この構成で引ける最大の血流量は {preview.qMax.toFixed(1)} L/min、血流量 {draft.flowSet.toFixed(1)} L/min での再循環率は {Math.round(preview.recirculation * 100)} % です（いまの心拍出量 {co.toFixed(1)} L/min のとき）。</p>
              <div className="ecmo-row">
                <button type="button" className="ecmo-start" onClick={() => { setEcmo(draft); setSetupOpen(false); }}>この構成で開始する</button>
                <button type="button" onClick={() => setSetupOpen(false)}>やめる</button>
              </div>
            </div>
            <CannulaDiagram ecmo={draft} recirculation={preview.recirculation} />
          </div>
        )}
      </section>
    );
  }

  const e = v?.ecmo;
  const set = (patch) => setEcmo({ ...ecmo, ...patch });
  const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}`);
  return (
    <section className="ecmo" aria-label="VV ECMO コンソール" data-alarm={e?.insufficient || undefined}>
      <div className="ecmo-head">
        <h2>VV ECMO コンソール</h2>
        <span className="ecmo-config">{ECMO_CONFIGS.find((c) => c.id === ecmo.config).label}（{ecmo.config === 'dl' ? `${ecmo.drainFr} Fr` : `脱血 ${ecmo.drainFr} Fr、送血 ${ecmo.returnFr} Fr`}）</span>
        {e?.insufficient && <strong className="ecmo-alarm" role="alert">脱血不良：設定した血流量が、このカニューレで引ける量を超えています</strong>}
        <button type="button" onClick={() => setSetupOpen((o) => !o)}>{setupOpen ? '位置の調整を閉じる' : 'カニューレの位置を調整する'}</button>
        <ConfirmButton question="VV ECMO を止めて離脱しますか。" onConfirm={() => setEcmo(null)}>離脱する</ConfirmButton>
      </div>
      <div className="ecmo-body">
        <div className="ecmo-controls">
          <Stepper label="血流量" unit="L/min" value={ecmo.flowSet} min={0.5} max={7} step={0.1} onChange={(x) => set({ flowSet: x })} />
          <Stepper label="スイープガス" unit="L/min" value={ecmo.sweep} min={0} max={12} step={0.5} onChange={(x) => set({ sweep: x })} />
          <Stepper label="FdO2" unit="" value={ecmo.fdo2} min={0.21} max={1} step={0.05} digits={2} onChange={(x) => set({ fdo2: x })} />
        </div>
        <dl className="ecmo-values">
          <div><dt>実際の血流量</dt><dd>{e ? e.flow.toFixed(1) : '—'}<small>L/min（最大 {e ? e.qMax.toFixed(1) : '—'}）</small></dd></div>
          <div><dt>再循環率</dt><dd>{pct(e?.recirculation)}<small>%</small></dd></div>
          <div><dt>有効な血流量</dt><dd>{e ? e.effectiveFlow.toFixed(1) : '—'}<small>L/min（心拍出量 {co.toFixed(1)}）</small></dd></div>
          <div><dt>脱血圧／送血圧</dt><dd>{e ? e.drainPressure.toFixed(0) : '—'}／{e ? e.returnPressure.toFixed(0) : '—'}<small>mmHg</small></dd></div>
          <div><dt>脱血側 SO2（人工肺の前）</dt><dd>{pct(e?.sPre)}<small>%</small></dd></div>
          <div><dt>送血側 SO2（人工肺の後）</dt><dd>{pct(e?.sPost)}<small>%</small></dd></div>
          <div><dt>混合静脈血 SvO2</dt><dd>{pct(v?.svO2)}<small>%</small></dd></div>
          <div><dt>計算式で求めた再循環率</dt><dd>{pct(e?.recirculationBySat)}<small>%</small></dd></div>
        </dl>
        {setupOpen && (
          <div className="ecmo-adjust">
            <CannulaDiagram ecmo={ecmo} recirculation={e?.recirculation ?? 0} />
            <div className="ecmo-setup-form">
              {ecmo.config === 'dl' ? (
                <div className="ecmo-choice">
                  <button type="button" aria-pressed={ecmo.dlAligned} onClick={() => set({ dlAligned: true })}>送血口を三尖弁に向ける</button>
                  <button type="button" aria-pressed={!ecmo.dlAligned} onClick={() => set({ dlAligned: false })}>送血口がずれている</button>
                </div>
              ) : (
                <label className="ecmo-range">
                  脱血と送血の先端の間の距離：{ecmo.tipDistance} cm
                  <input type="range" min={2} max={30} step={1} value={ecmo.tipDistance} onChange={(ev) => set({ tipDistance: Number(ev.target.value) })} />
                </label>
              )}
            </div>
          </div>
        )}
      </div>
      <p className="ecmo-note">
        <Unverified refKey="ecmoRecirculationFormula" what="再循環率の計算式" />{' '}
        再循環率の計算式：（脱血側 SO2 − SvO2）÷（送血側 SO2 − SvO2）。人工肺を出た血液には溶けている酸素が多いので、計算式の値は実際より少し大きく出ます。
        PaCO2 は主にスイープガス流量で、酸素化は主に有効な血流量（血流量 ×（1 − 再循環率））と心拍出量の比で決まります。値はすべて仮のものです。
      </p>
    </section>
  );
}
