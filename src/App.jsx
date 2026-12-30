import { useEffect, useMemo, useRef, useState } from 'react';
import { VENT_LAYOUTS } from './config/ventLayouts.js';
import EngineViewer from './ui/dev/EngineViewer.jsx';
import Pb980Screen from './ui/vent/pb980/Pb980Screen.jsx';
import HamiltonScreen from './ui/vent/hamilton/HamiltonScreen.jsx';
import EvitaScreen from './ui/vent/evita/EvitaScreen.jsx';
import { toEngineSettings } from './ui/vent/pb980/settingsMap.js';
import { initialPbSettings } from './ui/vent/pb980/scenarioSettings.js';
import Unverified from './ui/vent/Unverified.jsx';
import { SimulationProvider, useSimulation } from './ui/SimulationContext.jsx';
import BedsideMonitor from './ui/monitor/BedsideMonitor.jsx';
import TimeControl from './ui/time/TimeControl.jsx';
import TrendChart from './ui/time/TrendChart.jsx';
import ScenarioPicker from './ui/scenario/ScenarioPicker.jsx';
import OrdersPanel from './ui/orders/OrdersPanel.jsx';
import EcmoConsole from './ui/ecmo/EcmoConsole.jsx';
import HintPanel from './ui/debrief/HintPanel.jsx';
import DebriefScreen from './ui/debrief/DebriefScreen.jsx';
import { getScenario, DEFAULT_SCENARIO_ID } from './scenarios/index.js';
import { currentHints } from './engine/hints.js';
import { summarizeBreaths } from './engine/breathMetrics.js';

// Phase 5：上にシナリオと時間制御、左にベッドサイドモニタ・トレンド・オーダーと処置、右に人工呼吸器（3 機種を切り替え）。
// 3 つの画面は、同じ設定と同じ患者の状態を、機種ごとの名前と配置で表示する。圧の上限のルールだけが機種で違う。
// 計算エンジンの確認用ページは URL の #engine。

const FOOT = '教育用シミュレータです。実在する機器のメーカーとは関係がなく、臨床判断に用いないでください。';

function Simulator({ layout, pbSettings, setPbSettings, onStartScenario, hints }) {
  const api = useSimulation();
  const [debrief, setDebrief] = useState(false);
  // 振り返りを開いている間は、時間を止める
  const openDebrief = () => { api.setRunning(false); setDebrief(true); };
  const closeDebrief = () => { setDebrief(false); api.setRunning(true); };
  // 研究室デザインの起動画面（#lab-cover）が出ている間は、時間を止めておく。「はじめる」で動かす
  useEffect(() => {
    if (!document.getElementById('lab-cover')) return undefined;
    api.setRunning(false);
    const go = () => api.setRunning(true);
    window.addEventListener('lab-start', go, { once: true });
    return () => window.removeEventListener('lab-start', go);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // 画面の外の層（研究室デザインの「医師の声」）が読むための写し。エンジンには何も返さない
  useEffect(() => {
    const { status, breaths, scenario } = api;
    window.__vent = {
      scenarioId: scenario.id, run: api.sim.current, t: status.t, running: api.running && !debrief, speed: api.speed,
      vitals: status.vitals, lung: status.lung, care: status.care, settings: api.settings, ecmo: api.ecmo,
      bloodGases: api.bloodGases.length, images: api.images.length, events: api.sim.current.events,
      lastBreath: breaths.at(-1) ?? null, summary: breaths.length ? summarizeBreaths(breaths) : null,
      hints: currentHints({
        lastBreath: breaths.at(-1) ?? null, lung: status.lung, care: status.care, vitals: status.vitals,
        lungSpec: scenario.patient.lung ?? null, timeSinceInspStart: status.t - status.lastInspStart,
      }).map((h) => h.id),
      debrief,
    };
  });
  return (
    <>
      <TimeControl api={api} onDebrief={openDebrief}>
        <ScenarioPicker scenario={api.scenario} started={api.status.t > 0} onStart={onStartScenario} />
      </TimeControl>
      <p className="scenario-summary">{api.scenario.name}：{api.scenario.summary}
        {(api.scenario.conditions ?? []).map((c) => <strong key={c} className="scenario-condition">{c}</strong>)}<span className="scenario-note">（患者の値は仮の値）</span>{' '}
        <Unverified refKey="scenarioInitialSettings" what="最初の人工呼吸器設定（シナリオの初期値。ガイドラインの推奨値ではない）" /></p>
      {hints && <HintPanel api={api} />}
      <main className="grid">
        <section className="panel monitor" aria-label="ベッドサイドモニタ">
          <BedsideMonitor api={api} />
          <TrendChart api={api} />
          <OrdersPanel api={api} />
        </section>
        <section className={`panel vent vent-${layout}`} aria-label="人工呼吸器">
          {layout === 'pb980' && <Pb980Screen settings={pbSettings} setSettings={setPbSettings} />}
          {layout === 'hamilton' && <HamiltonScreen settings={pbSettings} setSettings={setPbSettings} />}
          {layout === 'evita' && <EvitaScreen settings={pbSettings} setSettings={setPbSettings} />}
        </section>
      </main>
      <EcmoConsole api={api} />
      {debrief && <DebriefScreen api={api} onClose={closeDebrief} />}
    </>
  );
}

export default function App() {
  const [layout, setLayout] = useState('pb980');
  // シナリオ。run は、選び直す・やり直すたびに増やす番号（エンジンの状態を作り直すため）
  const [session, setSession] = useState({ scenarioId: DEFAULT_SCENARIO_ID, run: 0 });
  const scenario = getScenario(session.scenarioId);
  // PB980 風の設定（保留と確定）。画面を切り替えても消えないように、ここで持つ
  const [pbSettings, setPbSettings] = useState(() => initialPbSettings(scenario));
  const initialSettings = useMemo(() => toEngineSettings(initialPbSettings(scenario).confirmed), [scenario]);
  const startScenario = (id) => {
    setPbSettings(initialPbSettings(getScenario(id)));
    setSession((x) => ({ scenarioId: id, run: x.run + 1 }));
  };
  // ヒントの有無は、指導者が切り替える。URL の ?hints=1 で「あり」になる（学習者に配る URL で決める）
  const [hints, setHints] = useState(() => new URLSearchParams(window.location.search).get('hints') === '1');
  const toggleHints = () => {
    const next = !hints;
    const url = new URL(window.location.href);
    if (next) url.searchParams.set('hints', '1');
    else url.searchParams.delete('hints');
    window.history.replaceState(null, '', url);
    setHints(next);
  };
  // 研究室デザインの層（lab/lab.js、lab/doctor.js）があれば、「デザイン」と「医師と声」のボタンを置く。なければ何も出ない
  const tools = useRef(null);
  useEffect(() => {
    const el = tools.current;
    if (!el || el.childNodes.length) return;
    if (window.DOC) el.append(window.DOC.button('医師と声'));
    if (window.LABUI) el.append(window.LABUI.button());
  });
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  if (hash === '#engine') {
    return (
      <div className="shell">
        <header className="topbar">
          <h1>ICU Vent Sim</h1>
          <p className="sub">計算エンジンの確認ページ</p>
          <a className="dev-link" href="#">シミュレータの画面に戻る</a>
        </header>
        <EngineViewer />
        <footer className="foot">{FOOT}</footer>
      </div>
    );
  }

  return (
    <div className="shell">
      <header className="topbar">
        <span className="lab-brand" role="img" aria-label="ITO LABORATORY 純真学園大学 医療工学科" />
        <h1>Mechanical Ventilation <small>人工呼吸器管理シミュレータ</small></h1>
        <nav className="layout-switch" aria-label="人工呼吸器レイアウトの切り替え">
          {VENT_LAYOUTS.map((l) => (
            <button key={l.id} aria-pressed={layout === l.id} onClick={() => setLayout(l.id)}>
              {l.label}
            </button>
          ))}
        </nav>
        <span className="topbar-tools" ref={tools} />
      </header>
      <SimulationProvider key={`${session.scenarioId}-${session.run}`} scenario={scenario} initialSettings={initialSettings} deviceId={layout}>
        <Simulator layout={layout} pbSettings={pbSettings} setPbSettings={setPbSettings} onStartScenario={startScenario} hints={hints} />
      </SimulationProvider>
      <footer className="foot">
        {FOOT}
        <a className="dev-link" href="#engine">計算エンジンの確認ページ</a>
        <button type="button" className="foot-hints" aria-pressed={hints} onClick={toggleHints}>指導者用：ヒント {hints ? 'あり' : 'なし'}</button>
      </footer>
    </div>
  );
}
