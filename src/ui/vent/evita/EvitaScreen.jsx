import { useMemo, useState } from 'react';
import { EVITA_SETTING_ITEMS, DEVICE_RULES } from '../../../config/ventLayouts.js';
import { DEFAULT_HOLD_TIME } from '../../../engine/maneuvers.js';
import { useVentScreen } from '../useVentScreen.js';
import WaveformCanvas, { TRACE_PAW, TRACE_FLOW, TRACE_VOLUME_BREATH } from '../WaveformCanvas.jsx';
import LoopCanvas from '../LoopCanvas.jsx';
import Dial from '../Dial.jsx';
import Unverified from '../Unverified.jsx';
import { modeName } from '../deviceModes.js';
import { measuredValues, settingKeysFor } from '../screenParts.js';

// Evita V800 風の人工呼吸器の画面（DESIGN.md 5.1。取扱説明書 4.1.2 のメイン画面の構成を参考にした）。
// 画面構成（配置、操作の流れ）だけを参考にしており、ロゴ・アイコンの絵柄は再現していない。
//   上部（ヘッダーバー）：患者カテゴリ、換気モード、アラームメッセージ、アラームリセット、消音
//   中央左（モニタリング領域）：波形 3 段と、その右に数値のパラメータ欄
//   右端（メインメニューバー、縦）：Alarms、Views、Trends/data、Sensors、Procedures、System setup、Help
//   下部（治療バー）：モードのタブ、治療コントロール（丸いボタン）、拡張設定
// 操作：コントロールに触れるとオレンジ色。ノブを回して値を変え、ノブを押して確定（取扱説明書 4.2）。
// アラームの色：高優先は赤、中優先は黄、低優先はターコイズ（取扱説明書 4.2）。

const defs = EVITA_SETTING_ITEMS;
const DEVICE = 'evita';
const TRACES = [
  { ...TRACE_PAW, label: 'Paw（cmH2O）' },
  { ...TRACE_FLOW, label: 'Flow（L/min）' },
  { ...TRACE_VOLUME_BREATH, label: 'Volume（mL）' },
];
// モードのタブ。AutoFlow は VC-AC の拡張設定なので、タブには出さない
const TABS = ['VC-AC', 'PC-AC', 'PSV', 'BIPAP', 'APRV'];
const MENU = ['Alarms', 'Views', 'Trends/data', 'Sensors', 'Procedures', 'System setup', 'Help'];

export default function EvitaScreen({ settings, setSettings }) {
  const [panel, setPanel] = useState(null); // null | 'alarms' | 'procedures' | 'extended'
  const [view, setView] = useState('waves'); // 'waves' | 'loops'
  const vent = useVentScreen({ settings, setSettings, defs });
  const { sim, breaths, status, values, confirmed, selected, tileProps, summary, alarms, modeId } = vent;
  const m = useMemo(() => measuredValues(breaths, summary, confirmed.o2), [breaths, summary, confirmed.o2]);
  const pmax = confirmed.pawHigh - DEVICE_RULES.evita.maxPressureBelowPawHigh;
  const tabId = modeId === 'PRVC' ? 'VC-AC' : modeId; // AutoFlow は VC-AC のタブの中
  const autoFlow = modeId === 'PRVC';
  const message = alarms[0];
  const toggle = (name) => setPanel((p) => (p === name ? null : name));
  const openMenu = (item) => {
    if (item === 'Alarms') toggle('alarms');
    else if (item === 'Procedures') toggle('procedures');
    else if (item === 'Views') setView((v) => (v === 'waves' ? 'loops' : 'waves'));
  };
  const numerics = [
    ['PIP', m.ppeak, 'cmH2O'], ['Pmean', m.pmean, 'cmH2O'], ['PEEP', m.peep, 'cmH2O'],
    ['VTe', m.vte, 'mL'], ['MVe', m.mve, 'L/min'], ['RR', m.rr, '/min'], ['FiO2', m.o2, 'Vol%'],
  ];

  return (
    <div className="ev8" data-alarm={message && !vent.silenced ? message.priority : undefined}>
      <div className="ev8-header">
        <span className="ev8-patient">成人</span>
        <span className="ev8-mode" data-pending={vent.modePending || undefined}>{modeName(modeId, DEVICE)}</span>
        <div className="ev8-message" data-priority={message?.priority} role="status" aria-live="polite">
          {message ? (message.id === 'pressureLimited' ? `気道内圧が上限（${pmax} cmH2O）で制限` : message.label) : 'アラームなし'}
          {alarms.length > 1 ? `　ほか ${alarms.length - 1} 件` : ''}
          {status.phase === 'inspHold' ? '　吸気ホールド中' : ''}{status.phase === 'expHold' ? '　呼気ホールド中' : ''}
        </div>
        <button type="button" onClick={vent.resetAlarms}>アラームリセット</button>
        <button type="button" aria-pressed={vent.silenced} onClick={vent.toggleSilence}>{vent.silenced ? `消音中 ${vent.silenceLeft} s` : '消音'}</button>
      </div>

      <div className="ev8-body">
        <div className="ev8-monitor">
          {view === 'waves'
            ? <WaveformCanvas sim={sim} traces={TRACES} className="ev8-canvas" label="Paw・Flow・Volume の波形（10 秒分）" />
            : <LoopCanvas sim={sim} className="ev8-canvas" />}
          <dl className="ev8-numerics" aria-label="数値のパラメータ欄">
            {numerics.map(([label, value, unit]) => (
              <div key={label}><dt>{label}<span>{unit}</span></dt><dd>{value}</dd></div>
            ))}
          </dl>

          {panel === 'alarms' && (
            <div className="ev8-panel" role="dialog" aria-label="Alarms">
              <div className="ev8-panel-head"><h3>Alarms（アラームの設定）</h3><button type="button" onClick={() => setPanel(null)}>閉じる</button></div>
              <div className="ev8-dials"><Dial {...tileProps('pawHigh')} /><Dial {...tileProps('mveLow')} /><Dial {...tileProps('rrHigh')} /><Dial {...tileProps('apnea')} /></div>
              <p className="ev8-note">工場出荷時の設定（Pmax/Paw high autoset が無効）では、最大気道内圧は Paw high より 5 cmH2O 低い値（いま {pmax} cmH2O）に制限されます。</p>
              <p className="ev8-note"><Unverified refKey="evitaSettingSteps" what="アラームの名称・範囲・刻み・初期値" /></p>
            </div>
          )}
          {panel === 'procedures' && (
            <div className="ev8-panel" role="dialog" aria-label="Procedures">
              <div className="ev8-panel-head"><h3>Procedures（手技）</h3><button type="button" onClick={() => setPanel(null)}>閉じる</button></div>
              <div className="ev8-row">
                <button type="button" onClick={() => vent.inspHold(DEFAULT_HOLD_TIME)}>吸気ホールド</button>
                <button type="button" onClick={() => vent.expHold(DEFAULT_HOLD_TIME)}>呼気ホールド</button>
                <button type="button" onClick={vent.manualBreath}>用手換気</button>
              </div>
              <dl className="ev8-measured">
                {[['Pplat', m.pplat, 'cmH2O'], ['Cstat', m.cstat, 'mL/cmH2O'], ['R', m.raw, 'cmH2O/(L/s)'], ['total PEEP', m.totalPeep, 'cmH2O'], ['auto-PEEP', m.autoPeep, 'cmH2O'], ['I:E', m.ie, '']]
                  .map(([label, value, unit]) => <div key={label}><dt>{label}</dt><dd>{value} <span>{unit}</span></dd></div>)}
              </dl>
            </div>
          )}
          {panel === 'extended' && (
            <div className="ev8-panel" role="dialog" aria-label="拡張設定">
              <div className="ev8-panel-head"><h3>拡張設定</h3><button type="button" onClick={() => setPanel(null)}>閉じる</button></div>
              <div className="ev8-row">
                <button type="button" disabled={tabId !== 'VC-AC'} aria-pressed={autoFlow} onClick={() => vent.chooseMode(autoFlow ? 'VC-AC' : 'PRVC')}>AutoFlow {autoFlow ? 'オン' : 'オフ'}</button>
                <div className="ev8-dials"><Dial {...tileProps('vsens')} /><Dial {...tileProps('rise')} /></div>
              </div>
              <p className="ev8-note">AutoFlow は従量式のモード（ここでは VC-AC）の拡張設定です。オンにすると、目標の一回換気量になるように吸気圧が自動で調整されます（最小吸気圧は、トリガなしの強制換気で PEEP + 3、患者トリガで PEEP + 0.1 cmH2O）。切り替えは保留になり、ノブを押すと確定します。</p>
            </div>
          )}
        </div>

        <div className="ev8-menu" role="group" aria-label="メインメニューバー">
          {MENU.map((item) => {
            const active = ['Alarms', 'Views', 'Procedures'].includes(item);
            const pressed = (item === 'Alarms' && panel === 'alarms') || (item === 'Procedures' && panel === 'procedures') || (item === 'Views' && view === 'loops');
            return <button key={item} type="button" disabled={!active} aria-pressed={active ? pressed : undefined} title={active ? undefined : 'このシミュレータでは使えません'} onClick={() => openMenu(item)}>{item}</button>;
          })}
        </div>
      </div>

      <div className="ev8-therapy">
        <div className="ev8-tabs" role="tablist" aria-label="換気モード">
          {TABS.map((id) => (
            <button key={id} type="button" role="tab" aria-selected={tabId === id} onClick={() => vent.chooseMode(id === 'VC-AC' && autoFlow ? 'PRVC' : id)}>{modeName(id, DEVICE)}</button>
          ))}
          <button type="button" disabled title="このシミュレータでは使えません">その他のモード</button>
          <button type="button" aria-pressed={panel === 'extended'} onClick={() => toggle('extended')}>拡張設定{autoFlow ? '（AutoFlow）' : ''}</button>
        </div>
        <div className="ev8-controls">
          <div className="ev8-dials" role="group" aria-label="治療コントロール">
            {settingKeysFor(values).map((k) => <Dial key={k} {...tileProps(k)} />)}
          </div>
          <div className="ev8-knob" role="group" aria-label="回転ノブ" data-active={selected ? true : undefined}>
            <span>{selected ? defs[selected].label : 'コントロールを選ぶ'}</span>
            <div>
              <button type="button" disabled={!selected} onClick={() => vent.nudge(selected, -1)} aria-label="ノブを左に回す（値を下げる）">◀</button>
              <button type="button" disabled={!selected} onClick={() => vent.nudge(selected, +1)} aria-label="ノブを右に回す（値を上げる）">▶</button>
            </div>
            <button type="button" className="ev8-confirm" disabled={!vent.hasPending} onClick={vent.confirm}>ノブを押す（確定）</button>
            <button type="button" disabled={!vent.hasPending} onClick={vent.cancel}>取り消し</button>
          </div>
        </div>
        <p className="ev8-foot">
          <Unverified refKey="evitaSettingSteps" what="設定の刻み・初期値、Pinsp の基準、数値パラメータ欄の項目（設定の範囲は取扱説明書 16.2 で確認済み）" />
        </p>
      </div>
    </div>
  );
}
