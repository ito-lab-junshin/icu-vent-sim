import { useEffect, useMemo, useRef, useState } from 'react';
import { summarizeBreaths } from '../../engine/breathMetrics.js';
import { evaluateAlarms } from '../../engine/alarms.js';
import { predictedBodyWeight } from '../../engine/patient.js';
import { useSimulation } from '../SimulationContext.jsx';
import {
  currentValues, hasPending, isPending, changeSetting, nudgeSetting, confirmSettings, cancelSettings,
} from './ventSettings.js';
import { toEngineSettings, alarmLimits } from './pb980/settingsMap.js';
import { displayModeId, storeValuesForMode } from './deviceModes.js';

// 人工呼吸器の画面に共通の動き（3 機種で共用）：
// 設定の保留と確定、エンジンへの受け渡し、アラームの判定、消音とリセット。
// 見た目（配置、名前）だけを、機種ごとの画面が決める。
//
// settings、setSettings：共有の設定（保留と確定）。defs：その機種の設定の定義（名前と範囲）

// model: アラーム消音の時間 120 秒（機種の値は取扱説明書で未確認。音は出ないので、表示だけに使う）
export const ALARM_SILENCE_SEC = 120;

export function useVentScreen({ settings, setSettings, defs }) {
  const [selected, setSelected] = useState(null);
  const [silencedUntil, setSilencedUntil] = useState(null);
  const [resolved, setResolved] = useState([]); // 鳴ったあと解除されたアラーム（リセットで消す）
  const simulation = useSimulation();
  const { breaths, status, applySettings } = simulation;

  const values = currentValues(settings);
  const confirmed = settings.confirmed;

  // エンジンには確定済みの設定だけを渡す
  const engineSettings = useMemo(() => toEngineSettings(confirmed), [confirmed]);
  useEffect(() => {
    applySettings(engineSettings);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engineSettings]);

  const summary = useMemo(() => summarizeBreaths(breaths), [breaths]);
  const lastBreath = breaths.at(-1) ?? null;
  const alarms = evaluateAlarms({
    limits: alarmLimits(confirmed),
    // いまの呼吸が打ち切られたら、その呼吸が終わるのを待たずにアラームを出す
    lastBreath: status.terminated ? { ...(lastBreath ?? {}), highPressureTerminated: true } : lastBreath,
    summary,
    timeSinceInspStart: status.t - status.lastInspStart,
  });
  const alarmIds = alarms.map((a) => a.id).join(',');
  const previousAlarms = useRef([]);
  useEffect(() => {
    const now = alarms.map((a) => a.id);
    const gone = previousAlarms.current.filter((a) => !now.includes(a.id));
    if (gone.length > 0) setResolved((r) => [...r.filter((x) => !gone.some((g) => g.id === x.id) && !now.includes(x.id)), ...gone]);
    else setResolved((r) => (r.some((x) => now.includes(x.id)) ? r.filter((x) => !now.includes(x.id)) : r));
    previousAlarms.current = alarms;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alarmIds]);

  const silenced = silencedUntil != null && status.t < silencedUntil;
  const select = (key) => setSelected(key);
  const nudge = (key, d) => setSettings((s) => nudgeSetting(s, key, d, defs));
  const choose = (key, v) => setSettings((s) => changeSetting(s, key, v, defs));
  const confirm = () => { setSettings(confirmSettings); setSelected(null); };
  const cancel = () => { setSettings(cancelSettings); setSelected(null); };
  // モードを選ぶ（保留になる。確定で反映）
  const chooseMode = (commonId) => setSettings((s) => {
    let next = s;
    for (const [key, value] of Object.entries(storeValuesForMode(commonId))) next = changeSetting(next, key, value, defs);
    return next;
  });
  const tileProps = (key) => ({
    id: key, def: defs[key], value: values[key], pending: isPending(settings, key), selected: selected === key,
    onSelect: select, onNudge: nudge, onConfirm: confirm, onCancel: cancel,
  });

  return {
    ...simulation,
    settings, values, confirmed, defs, selected,
    select, nudge, choose, chooseMode, confirm, cancel, tileProps,
    hasPending: hasPending(settings),
    modePending: isPending(settings, 'mode') || isPending(settings, 'mandatoryType') || isPending(settings, 'bilevelKind'),
    modeId: displayModeId(values),
    confirmedModeId: displayModeId(confirmed),
    pbw: predictedBodyWeight(values.height, values.sex),
    summary, lastBreath, alarms, resolved,
    silenced, silenceLeft: silenced ? Math.ceil(silencedUntil - status.t) : 0,
    toggleSilence: () => setSilencedUntil(silenced ? null : status.t + ALARM_SILENCE_SEC),
    resetAlarms: () => { setResolved([]); setSilencedUntil(null); },
  };
}
