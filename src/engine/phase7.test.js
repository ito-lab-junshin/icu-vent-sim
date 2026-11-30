// Phase 7 のテスト：ヒントと振り返り（どちらも、モデルの中で起きたことを文にするだけ）
import { describe, it, expect } from 'vitest';
import { currentHints } from './hints.js';
import { describeSettingsChange, eventOutcomes, OUTCOME_WINDOW_SEC } from './debrief.js';
import { getScenario } from '../scenarios/index.js';

const lungSpec = getScenario('ards').patient.lung;
const quiet = { lastBreath: { palvEndExp: 5, peepSet: 5 }, lung: { o: 0.9, pEndInsp: 20 }, care: { injuryRatePerHour: 0.005, secretions: 0.1, effort: null }, vitals: { ecmo: null }, lungSpec, timeSinceInspStart: 1 };
const ids = (x) => currentHints({ ...quiet, ...x }).map((h) => h.id);

describe('hints（ヒント）', () => {
  it('何も起きていなければ、ヒントはない', () => expect(ids({})).toEqual([]));
  it('息を吐ききれていない（auto-PEEP）', () => {
    const h = currentHints({ ...quiet, lastBreath: { palvEndExp: 8.3, peepSet: 5 } });
    expect(h.map((x) => x.id)).toEqual(['autoPeep']);
    expect(h[0].text).toContain('3.3 cmH2O');
  });
  it('吸気の打ち切り、圧の頭打ち', () => {
    expect(ids({ lastBreath: { palvEndExp: 5, peepSet: 5, highPressureTerminated: true } })).toEqual(['truncated']);
    expect(ids({ lastBreath: { palvEndExp: 5, peepSet: 5, pressureLimited: true } })).toEqual(['limited']);
  });
  it('過膨張、虚脱', () => {
    expect(ids({ lung: { o: 0.9, pEndInsp: 40 } })).toEqual(['overdistension']);
    expect(ids({ lung: { o: 0.3, pEndInsp: 20 } })).toEqual(['collapse']);
    // リクルート可能区画が小さい肺（正常肺）では、虚脱のヒントは出さない
    expect(ids({ lung: { o: 0.3, pEndInsp: 20 }, lungSpec: getScenario('normal').patient.lung })).toEqual([]);
  });
  it('肺への負担、分泌物、強い自発呼吸', () => {
    expect(ids({ care: { injuryRatePerHour: 0.05, secretions: 0.6, effort: { pmusMax: 12, rate: 28 } } })).toEqual(['injury', 'secretions', 'effort']);
  });
  it('VV ECMO：脱血不良、再循環', () => {
    expect(ids({ vitals: { ecmo: { insufficient: true, recirculation: 0.45 } } })).toEqual(['drainage', 'recirculation']);
  });
  it('呼吸が始まらない', () => expect(ids({ lastBreath: null, timeSinceInspStart: 20 })).toEqual(['apnea']));
  it('ガイドラインの数値や「正しい設定」を書かない（推奨・目標・以下にする、などの言葉を使わない）', () => {
    const all = currentHints({
      lastBreath: { palvEndExp: 9, peepSet: 5, highPressureTerminated: true }, lung: { o: 0.2, pEndInsp: 45 },
      care: { injuryRatePerHour: 0.1, secretions: 0.9, effort: { pmusMax: 15, rate: 30 } }, vitals: { ecmo: { insufficient: true, recirculation: 0.5 } }, lungSpec, timeSinceInspStart: 1,
    });
    expect(all.length).toBeGreaterThanOrEqual(8);
    for (const h of all) expect(h.text).not.toMatch(/推奨|目標|ガイドライン|べき|以下に|以上に/);
  });
});

describe('debrief（振り返り）', () => {
  const vc = { mode: 'VC-AC', rr: 22, vt: 0.395, flow: 1, flowPattern: 'square', ti: 0.895, peep: 14, fio2: 0.8, pPeakAlarm: 40, pLimit: 40, pawHighAlarm: 45, deltaP: 15, ps: 10 };

  it('設定の変更を文にする：変えた設定だけ、前後の値つきで', () => {
    expect(describeSettingsChange(vc, { ...vc, peep: 18 })).toBe('PEEP 14 cmH2O → 18 cmH2O');
    expect(describeSettingsChange(vc, { ...vc, rr: 26, fio2: 1 })).toBe('O2 80 % → 100 %、呼吸回数 22 回/min → 26 回/min');
    // 一回換気量を変えると吸気時間も変わるが、吸気時間は書かない
    expect(describeSettingsChange(vc, { ...vc, vt: 0.35, ti: 0.85 })).toBe('一回換気量 395 mL → 350 mL');
    // いまのモードで使わない設定（PS など）の変更は書かない
    expect(describeSettingsChange(vc, { ...vc, ps: 5 })).toBeNull();
    expect(describeSettingsChange(vc, { ...vc })).toBeNull();
  });

  it('モードを変えたときは、新しいモードの設定を書く', () => {
    const text = describeSettingsChange(vc, { ...vc, mode: 'PC-AC', ti: 1.0 });
    expect(text).toContain('モード VC-AC → PC-AC');
    expect(text).toContain('吸気圧（PEEP 上） 15 cmH2O');
  });

  it('各変更のあとに起きた変化：次の変更まで（長くても 60 分）の差を書く', () => {
    const point = (t, o) => ({ t, spO2: 84, paCO2: 54, map: 70, pEndInsp: 27.6, drivingPressure: 13.6, mechanicalPower: 28, openPct: 66, injury: 0.01, ...o });
    const trend = [point(0), point(600), point(1200, { spO2: 86, map: 65, pEndInsp: 31.4, openPct: 83 }), point(4800, { spO2: 86, map: 65, pEndInsp: 31.4, openPct: 83, injury: 0.05 }), point(8400, { spO2: 80, paCO2: 70 }), point(9000, { spO2: 80, paCO2: 70 })];
    const events = [{ t: 600, label: '人工呼吸器：PEEP 14 cmH2O → 18 cmH2O' }, { t: 1200, label: '処置：吸引' }, { t: 1210, label: '時間を 1 時間進めた', passive: true }, { t: 4900, label: '処置：腹臥位にする' }];
    const out = eventOutcomes(events, trend, 9000);
    expect(out[0].tAfter).toBe(1200); // 次の変更まで
    expect(out[0].changes.map((c) => c.key)).toEqual(['spO2', 'map', 'pEndInsp', 'openPct']);
    expect(out[0].text).toBe('その後 10 分で、SpO2が 84 → 86 %、平均血圧が 70 → 65 mmHg、吸気終末の肺胞圧が 27.6 → 31.4 cmH2O、開いている肺が 66 → 83 % になりました。');
    expect(out[1].tAfter).toBe(1200 + OUTCOME_WINDOW_SEC); // 長くても 60 分
    expect(out[1].text).toContain('肺損傷指数が 0.010 → 0.050');
    expect(out[2].text).toBe(''); // 時間を進めた、という記録には「そのあと」を書かない
    expect(out[3].text).toContain('PaCO2が 54 → 70 mmHg');
    for (const o of out) expect(o.text).not.toMatch(/良|悪|適切|推奨|目標/);
  });

  it('目立った変化がないとき、記録がまだないとき', () => {
    const flat = [{ t: 0, spO2: 98 }, { t: 600, spO2: 98 }, { t: 1200, spO2: 98 }];
    expect(eventOutcomes([{ t: 600, label: 'x' }], flat, 1200)[0].text).toBe('その後 10 分で、目立った変化はありませんでした。');
    expect(eventOutcomes([{ t: 1200, label: 'x' }], flat, 1210)[0].text).toContain('まだ記録がありません');
    expect(eventOutcomes([], flat, 1200)).toEqual([]);
  });
});
