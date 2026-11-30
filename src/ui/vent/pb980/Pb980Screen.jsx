import { useMemo, useState } from 'react';
import { PB980_SETTINGS } from '../../../config/ventLayouts.js';
import { DEFAULT_HOLD_TIME } from '../../../engine/maneuvers.js';
import { useVentScreen } from '../useVentScreen.js';
import WaveformCanvas, { TRACE_PAW, TRACE_FLOW, TRACE_VOLUME_BREATH } from '../WaveformCanvas.jsx';
import LoopCanvas from '../LoopCanvas.jsx';
import { modeDisplayName, settingKeysFor } from './settingsMap.js';
import { patientDataPages } from './patientData.js';
import PatientDataBanner from './PatientDataBanner.jsx';
import SettingsBar from './SettingsBar.jsx';
import SetupDialog from './SetupDialog.jsx';
import AlarmDialog from './AlarmDialog.jsx';
import Keys from './Keys.jsx';
import Unverified from '../Unverified.jsx';

// PB980 風の人工呼吸器の画面。画面構成（配置、波形の並び、操作の流れ）だけを参考にしており、
// ロゴ・アイコンの絵柄・商標デザインは再現していない。

const defs = PB980_SETTINGS.items;
const TRACES = [
  { ...TRACE_PAW, label: 'Pcirc（cmH2O）' },
  { ...TRACE_FLOW, label: 'V̇（L/min）' },
  { ...TRACE_VOLUME_BREATH, label: 'VT（mL）' },
];
const TRACES_WITH_LOOP = TRACES.slice(0, 2);

// settings、setSettings：3 機種で共有する設定（保留と確定）。画面を切り替えても消えないように、App が持つ
export default function Pb980Screen({ settings, setSettings }) {
  const [panel, setPanel] = useState(null); // null | 'setup' | 'alarm'
  const [layout, setLayout] = useState('waves'); // 'waves' | 'loops'
  const vent = useVentScreen({ settings, setSettings, defs });
  const {
    sim, breaths, status, inspHold, expHold, manualBreath, values, confirmed, selected, nudge, choose, confirm, cancel, tileProps,
    summary, alarms, resolved, silenced, silenceLeft, pbw, modePending,
  } = vent;
  const pages = useMemo(() => patientDataPages(breaths, summary, confirmed.o2), [breaths, summary, confirmed.o2]);
  const togglePanel = (name) => setPanel((p) => (p === name ? null : name));
  const top = alarms[0];

  return (
    <div className="pb" data-alarm={top && !silenced ? top.priority : undefined}>
      <div className="pb-alarmbar" role="status" aria-live="polite">
        {alarms.length === 0 && <span className="pb-alarm-none">アラームなし</span>}
        {alarms.map((a) => (
          <span key={a.id} className="pb-alarm" data-priority={a.priority}>{a.label}{a.detail ? `：${a.detail}` : ''}</span>
        ))}
        {resolved.map((a) => <span key={a.id} className="pb-alarm pb-alarm-resolved">{a.label}（解除済み）</span>)}
        {silenced && <span className="pb-silence">消音中 残り {silenceLeft} s</span>}
        {status.phase === 'inspHold' && <span className="pb-hold">吸気ポーズ中</span>}
        {status.phase === 'expHold' && <span className="pb-hold">呼気ポーズ中</span>}
        <span className="pb-alarmbar-note">
          <Unverified refKey="pb980Alarms" what="アラームの優先度と色・消音の時間" />
          {alarms.some((a) => a.id === 'highPressure') && <Unverified refKey="pb980PeakAlarmTruncation" what="吸気の打ち切り" />}
        </span>
      </div>

      <PatientDataBanner pages={pages} />

      <div className="pb-center">
        {layout === 'waves' ? (
          <WaveformCanvas sim={sim} traces={TRACES} className="pb-canvas" label="Pcirc・V̇・VT の波形（10 秒分）" />
        ) : (
          <div className="pb-split">
            <WaveformCanvas sim={sim} traces={TRACES_WITH_LOOP} className="pb-canvas" label="Pcirc・V̇ の波形（10 秒分）" />
            <LoopCanvas sim={sim} className="pb-canvas" />
          </div>
        )}
        {panel === 'setup' && (
          <SetupDialog values={values} defs={defs} pbw={pbw} onChoose={choose} tileProps={tileProps} onClose={() => setPanel(null)} />
        )}
        {panel === 'alarm' && <AlarmDialog tileProps={tileProps} onClose={() => setPanel(null)} />}
      </div>

      <SettingsBar
        modeName={modeDisplayName(values)} modePending={modePending} pbw={pbw}
        keys={settingKeysFor(values)} tileProps={tileProps}
        panel={panel} onPanel={togglePanel}
        layout={layout} onLayout={() => setLayout((l) => (l === 'waves' ? 'loops' : 'waves'))}
      />

      <Keys
        onInspPause={() => inspHold(DEFAULT_HOLD_TIME)}
        onExpPause={() => expHold(DEFAULT_HOLD_TIME)}
        onManual={manualBreath}
        silenced={silenced}
        onSilence={vent.toggleSilence}
        onAlarmReset={vent.resetAlarms}
        knobLabel={selected ? defs[selected].label : null}
        onKnob={(d) => selected && nudge(selected, d)}
        canConfirm={vent.hasPending} onConfirm={confirm} onCancel={cancel}
      />

      <p className="pb-note">
        「参考値（未確認）」の値は{PB980_SETTINGS.note}。PB980 の取扱説明書で確認できた項目から置き換えます。
      </p>

    </div>
  );
}
