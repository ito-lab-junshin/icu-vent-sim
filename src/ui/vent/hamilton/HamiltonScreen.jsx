import { useMemo, useState } from 'react';
import { HAMILTON_SETTING_ITEMS, DEVICE_RULES } from '../../../config/ventLayouts.js';
import { DEFAULT_HOLD_TIME } from '../../../engine/maneuvers.js';
import { useVentScreen } from '../useVentScreen.js';
import WaveformCanvas, { TRACE_PAW, TRACE_FLOW, TRACE_VOLUME_BREATH } from '../WaveformCanvas.jsx';
import LoopCanvas from '../LoopCanvas.jsx';
import Dial from '../Dial.jsx';
import Unverified from '../Unverified.jsx';
import { modeChoices, modeName } from '../deviceModes.js';
import { measuredValues, settingKeysFor } from '../screenParts.js';

// Hamilton C6 風の人工呼吸器の画面（DESIGN.md 5.1。取扱説明書 2.2.2 の基本画面の構成を参考にした）。
// 画面構成（配置、操作の流れ）だけを参考にしており、ロゴ・アイコンの絵柄・肺の図は再現していない（図は自作）。
//   左上：モード名（押すとモード選択）　上部中央：メッセージバー　右上：［換気モード］
//   左列：メインモニタリングパラメータ 5 つ（アラームの上限・下限つき）
//   中央：波形と、肺の状態・ベントステータスの図（自作）
//   右列：いまのモードのメインコントロール 3 つ　下部：ウィンドウボタン
// 操作：コントロールに触れると黄色、値を変えるとオレンジ色。もう一度触れると確定（取扱説明書 2.3）。

const defs = HAMILTON_SETTING_ITEMS;
const DEVICE = 'hamilton';
const TRACES = [
  { ...TRACE_PAW, label: 'Paw（cmH2O）' },
  { ...TRACE_FLOW, label: 'Flow（L/min）' },
  { ...TRACE_VOLUME_BREATH, label: 'Volume（mL）' },
];
// いまのモードのメインコントロール（右列の 3 つ）。どれを出すかは仮の選び方（hamiltonSettingDefs）
const MAIN_CONTROLS = {
  'VC-AC': ['f', 'vt', 'peep'], 'PC-AC': ['f', 'pi', 'peep'], PRVC: ['f', 'vt', 'peep'],
  PSV: ['psupp', 'peep', 'o2'], BIPAP: ['ph', 'pl', 'th'], APRV: ['ph', 'pl', 'th'],
};
const WINDOWS = ['アラーム', '換気設定', 'モニタ', 'グラフィック', 'ツール', 'イベント', 'システム'];

export default function HamiltonScreen({ settings, setSettings }) {
  const [panel, setPanel] = useState(null); // null | 'mode' | 'settings' | 'alarm' | 'monitor'
  const [graphic, setGraphic] = useState('waves'); // 'waves' | 'loops'
  const vent = useVentScreen({ settings, setSettings, defs });
  const { sim, breaths, status, values, confirmed, selected, tileProps, summary, alarms, modeId, confirmedModeId } = vent;
  const m = useMemo(() => measuredValues(breaths, summary, confirmed.o2), [breaths, summary, confirmed.o2]);
  const alarmUpper = confirmed.pLimit + DEVICE_RULES.hamilton.alarmUpperAbovePlimit;
  const limited = alarms.some((a) => a.id === 'pressureLimited');

  // コントロールに触れると選択（黄色）。選択中のコントロールにもう一度触れると確定
  const dial = (key) => {
    const p = tileProps(key);
    return { ...p, onSelect: (k) => (p.selected && vent.hasPending ? vent.confirm() : vent.select(k)) };
  };
  const mmp = [
    { label: 'Ppeak', unit: 'cmH2O', value: m.ppeak, high: alarmUpper, low: null },
    { label: '分時換気量', unit: 'L/min', value: m.mve, high: null, low: confirmed.mveLow },
    { label: 'VTE', unit: 'mL', value: m.vte, high: null, low: null },
    { label: '呼吸回数', unit: '/min', value: m.rr, high: confirmed.rrHigh, low: null },
    { label: 'I:E', unit: '', value: m.ie, high: null, low: null },
  ];
  const message = alarms[0];
  const toggle = (name) => setPanel((p) => (p === name ? null : name));
  const openWindow = (w) => {
    if (w === 'アラーム') toggle('alarm');
    else if (w === '換気設定') toggle('settings');
    else if (w === 'モニタ') toggle('monitor');
    else if (w === 'グラフィック') setGraphic((g) => (g === 'waves' ? 'loops' : 'waves'));
  };
  const gauge = (value, max) => `${Math.max(0, Math.min(100, (Number(value) / max) * 100))}%`;

  return (
    <div className="hm" data-alarm={message && !vent.silenced ? message.priority : undefined}>
      <div className="hm-top">
        <button type="button" className="hm-modename" data-pending={vent.modePending || undefined} onClick={() => toggle('mode')}>
          <span className="hm-patient">成人</span>{modeName(modeId, DEVICE)}
        </button>
        <div className="hm-message" data-priority={message?.priority} role="status" aria-live="polite">
          {message ? (message.id === 'pressureLimited' ? '気道内圧が制限されています' : message.label) : 'アラームなし'}
          {alarms.length > 1 ? `　ほか ${alarms.length - 1} 件` : ''}
          {vent.silenced ? `　消音中 残り ${vent.silenceLeft} s` : ''}
          {status.phase === 'inspHold' ? '　吸気ホールド中' : ''}{status.phase === 'expHold' ? '　呼気ホールド中' : ''}
        </div>
        <button type="button" aria-pressed={panel === 'mode'} onClick={() => toggle('mode')}>換気モード</button>
      </div>

      <div className="hm-body">
        <dl className="hm-mmp" aria-label="メインモニタリングパラメータ">
          {mmp.map((x) => (
            <div key={x.label} className="hm-mmp-item">
              <dt>{x.label}<span>{x.unit}</span></dt>
              <dd>{x.value}</dd>
              <span className="hm-limits">{x.high != null ? `上 ${x.high}` : ''}{x.high != null && x.low != null ? '　' : ''}{x.low != null ? `下 ${x.low}` : ''}</span>
            </div>
          ))}
        </dl>

        <div className="hm-center">
          {graphic === 'waves'
            ? <WaveformCanvas sim={sim} traces={TRACES} className="hm-canvas" label="Paw・Flow・Volume の波形（10 秒分）" />
            : <LoopCanvas sim={sim} className="hm-canvas" />}
          <div className="hm-status" aria-label="肺の状態とベントステータス（自作の図）">
            <div className="hm-lung">
              <span className="hm-status-title">肺の状態（自作の図）</span>
              <div className="hm-bar"><span>Cstat {m.cstat} mL/cmH2O</span><i style={{ width: gauge(m.cstat, 100) }} /></div>
              <div className="hm-bar"><span>Rinsp {m.raw} cmH2O/(L/s)</span><i style={{ width: gauge(m.raw, 40) }} /></div>
              <span className="hm-status-note">吸気ホールドで測った値。自発呼吸 {m.rrSpont} /min</span>
            </div>
            <div className="hm-ventstatus">
              <span className="hm-status-title">ベントステータス（自作の図）</span>
              <div className="hm-bar"><span>酸素濃度 {m.o2} %</span><i style={{ width: gauge(m.o2, 100) }} /></div>
              <div className="hm-bar"><span>PEEP {m.peep} cmH2O</span><i style={{ width: gauge(m.peep, 25) }} /></div>
              <div className="hm-bar"><span>分時換気量 {m.mve} L/min</span><i style={{ width: gauge(m.mve, 15) }} /></div>
              <div className="hm-bar" data-warn={limited || undefined}><span>Ppeak {m.ppeak}／リミット圧 {confirmed.pLimit} cmH2O</span><i style={{ width: gauge(m.ppeak, confirmed.pLimit) }} /></div>
            </div>
          </div>

          {panel === 'mode' && (
            <div className="hm-panel" role="dialog" aria-label="換気モード">
              <div className="hm-panel-head"><h3>換気モード</h3><button type="button" onClick={() => setPanel(null)}>閉じる</button></div>
              <div className="hm-choice">
                {modeChoices(DEVICE).map((c) => (
                  <button key={c.id} type="button" aria-pressed={modeId === c.id} data-active={confirmedModeId === c.id || undefined} onClick={() => vent.chooseMode(c.id)}>{c.name}</button>
                ))}
              </div>
              <p className="hm-note">モードを選んで［確定］→［換気設定］で値を確かめて［確定］。切り替えは、いまの呼吸サイクルの終わりに行われます。</p>
              <div className="hm-panel-foot">
                <button type="button" className="hm-confirm" disabled={!vent.modePending} onClick={() => setPanel('settings')}>確定（換気設定へ）</button>
                <button type="button" disabled={!vent.hasPending} onClick={vent.cancel}>取り消し</button>
              </div>
            </div>
          )}
          {panel === 'settings' && (
            <div className="hm-panel" role="dialog" aria-label="換気設定">
              <div className="hm-panel-head"><h3>換気設定：{modeName(modeId, DEVICE)}</h3><button type="button" onClick={() => setPanel(null)}>閉じる</button></div>
              <div className="hm-dials">
                {settingKeysFor(values).map((k) => <Dial key={k} {...dial(k)} />)}
                <Dial {...dial('pLimit')} />
              </div>
              <p className="hm-note">
                圧は PEEP/CPAP への上乗せ分で設定します（総吸気圧 = Δ吸気圧 + PEEP/CPAP）。DuoPAP と APRV の P high は、そのまま総吸気圧です。
                総吸気圧がリミット圧を超える設定では、供給圧がリミット圧に制限されます。
              </p>
              <p className="hm-note"><Unverified refKey="hamiltonSettingDefs" what="設定の名称（Δ吸気圧・Δサポート圧・PEEP/CPAP・リミット圧を除く）・範囲・刻み・初期値" /></p>
              <div className="hm-panel-foot">
                <button type="button" className="hm-confirm" disabled={!vent.hasPending} onClick={() => { vent.confirm(); setPanel(null); }}>確定</button>
                <button type="button" disabled={!vent.hasPending} onClick={vent.cancel}>取り消し</button>
              </div>
            </div>
          )}
          {panel === 'alarm' && (
            <div className="hm-panel" role="dialog" aria-label="アラーム">
              <div className="hm-panel-head"><h3>アラーム</h3><button type="button" onClick={() => setPanel(null)}>閉じる</button></div>
              <div className="hm-dials">
                <Dial {...dial('pLimit')} /><Dial {...dial('mveLow')} /><Dial {...dial('rrHigh')} /><Dial {...dial('apnea')} />
              </div>
              <p className="hm-note">気道内圧アラームの上限は、常にリミット圧 + 10 cmH2O です（いま {alarmUpper} cmH2O）。片方を変えると、もう片方も連動します。</p>
              <p className="hm-note"><Unverified refKey="hamiltonSettingDefs" what="アラームの名称・範囲・刻み・初期値" /></p>
              <div className="hm-panel-foot">
                <button type="button" className="hm-confirm" disabled={!vent.hasPending} onClick={() => { vent.confirm(); setPanel(null); }}>確定</button>
                <button type="button" disabled={!vent.hasPending} onClick={vent.cancel}>取り消し</button>
                <button type="button" aria-pressed={vent.silenced} onClick={vent.toggleSilence}>アラーム消音</button>
                <button type="button" onClick={vent.resetAlarms}>リセット</button>
              </div>
            </div>
          )}
          {panel === 'monitor' && (
            <div className="hm-panel" role="dialog" aria-label="モニタ">
              <div className="hm-panel-head"><h3>モニタ</h3><button type="button" onClick={() => setPanel(null)}>閉じる</button></div>
              <dl className="hm-monitor">
                {[['Ppeak', m.ppeak, 'cmH2O'], ['Pplat', m.pplat, 'cmH2O'], ['Pmean', m.pmean, 'cmH2O'], ['PEEP', m.peep, 'cmH2O'], ['total PEEP', m.totalPeep, 'cmH2O'], ['auto-PEEP', m.autoPeep, 'cmH2O'],
                  ['VTI', m.vti, 'mL'], ['VTE', m.vte, 'mL'], ['分時換気量', m.mve, 'L/min'], ['呼吸回数', m.rr, '/min'], ['I:E', m.ie, ''], ['Cstat', m.cstat, 'mL/cmH2O'], ['Rinsp', m.raw, 'cmH2O/(L/s)'], ['酸素濃度', m.o2, '%']]
                  .map(([label, value, unit]) => <div key={label}><dt>{label}</dt><dd>{value} <span>{unit}</span></dd></div>)}
              </dl>
              <div className="hm-panel-foot">
                <button type="button" onClick={() => vent.inspHold(DEFAULT_HOLD_TIME)}>吸気ホールド</button>
                <button type="button" onClick={() => vent.expHold(DEFAULT_HOLD_TIME)}>呼気ホールド</button>
                <button type="button" onClick={vent.manualBreath}>用手換気</button>
              </div>
            </div>
          )}
        </div>

        <div className="hm-controls" role="group" aria-label="メインコントロール">
          {MAIN_CONTROLS[modeId].map((k) => <Dial key={k} {...dial(k)} />)}
          <div className="hm-knob">
            <span>{selected ? defs[selected].label : 'コントロールを選ぶ'}</span>
            <div>
              <button type="button" disabled={!selected} onClick={() => vent.nudge(selected, -1)} aria-label="値を下げる">−</button>
              <button type="button" disabled={!selected} onClick={() => vent.nudge(selected, +1)} aria-label="値を上げる">＋</button>
            </div>
            <button type="button" className="hm-confirm" disabled={!vent.hasPending} onClick={vent.confirm}>確定</button>
            <button type="button" disabled={!vent.hasPending} onClick={vent.cancel}>取り消し</button>
          </div>
        </div>
      </div>

      <div className="hm-bottom" role="group" aria-label="ウィンドウボタン">
        {WINDOWS.map((w) => {
          const active = ['アラーム', '換気設定', 'モニタ', 'グラフィック'].includes(w);
          const pressed = (w === 'アラーム' && panel === 'alarm') || (w === '換気設定' && panel === 'settings') || (w === 'モニタ' && panel === 'monitor') || (w === 'グラフィック' && graphic === 'loops');
          return <button key={w} type="button" disabled={!active} aria-pressed={active ? pressed : undefined} title={active ? undefined : 'このシミュレータでは使えません'} onClick={() => openWindow(w)}>{w}</button>;
        })}
        <span className="hm-bottom-note">
          <Unverified refKey="hamiltonSettingDefs" what="メインモニタリングパラメータの項目、コントロールの選び方、範囲・刻み・初期値" />
        </span>
      </div>
    </div>
  );
}
