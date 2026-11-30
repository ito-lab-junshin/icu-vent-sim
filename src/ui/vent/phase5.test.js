// Phase 5 のテスト：3 機種の画面は、同じ設定と同じ患者の状態を、機種ごとの名前と配置で表示する
import { describe, it, expect } from 'vitest';
import { SHARED_SETTING_ITEMS, DEVICE_SETTING_ITEMS, DEVICE_RULES, VENT_LAYOUTS } from '../../config/ventLayouts.js';
import { REFERENCES, needsUnverifiedLabel } from '../../config/references.js';
import { createSettings, changeSetting, confirmSettings, currentValues, nudgeSetting } from './ventSettings.js';
import { COMMON_MODE_IDS, storeValuesForMode, displayModeId, displayModeName, modeChoices, modeName } from './deviceModes.js';
import { toEngineSettings, commonModeId } from './pb980/settingsMap.js';
import { measuredValues, settingKeysFor } from './screenParts.js';
import { createState, run } from '../../engine/simulator.js';
import { summarizeBreaths } from '../../engine/breathMetrics.js';

const NORMAL = { c: 0.05, rInsp: 10, rExp: 10 };
const store = () => createSettings(SHARED_SETTING_ITEMS);
const pick = (s, commonId, defs = SHARED_SETTING_ITEMS) => {
  let next = s;
  for (const [k, v] of Object.entries(storeValuesForMode(commonId))) next = changeSetting(next, k, v, defs);
  return confirmSettings(next);
};

describe('3 機種で共有する設定', () => {
  it('3 機種とも、同じ項目を持つ（名前と範囲だけが違う）', () => {
    const keys = Object.keys(SHARED_SETTING_ITEMS).sort();
    for (const l of VENT_LAYOUTS) expect(Object.keys(DEVICE_SETTING_ITEMS[l.id]).sort(), l.id).toEqual(keys);
    expect(SHARED_SETTING_ITEMS).toHaveProperty('pLimit');
    expect(SHARED_SETTING_ITEMS).toHaveProperty('pawHigh');
    expect(DEVICE_SETTING_ITEMS.hamilton.pi.label).toBe('Δ吸気圧');
    expect(DEVICE_SETTING_ITEMS.hamilton.peep.label).toBe('PEEP/CPAP');
    expect(DEVICE_SETTING_ITEMS.evita.psupp.label).toBe('ΔPsupp');
  });

  it('Evita V800 風の範囲は、取扱説明書 16.2 の値（DEVICE_RULES.evita.adultRanges）', () => {
    const E = DEVICE_RULES.evita.adultRanges;
    const d = DEVICE_SETTING_ITEMS.evita;
    expect([d.vt.min, d.vt.max]).toEqual(E.vt);
    expect([d.peep.min, d.peep.max]).toEqual(E.peep);
    expect([d.vmax.min, d.vmax.max]).toEqual(E.inspFlow);
    expect([d.esens.min, d.esens.max]).toEqual(E.inspTerm);
    expect([d.rise.min, d.rise.max]).toEqual(E.slope);
    expect(d.th.max).toBe(E.aprv.thigh[1]);
  });

  it('共有の初期値は、3 機種とも範囲の中にあり、機種の刻みで動かしても壊れない', () => {
    for (const l of VENT_LAYOUTS) {
      const defs = DEVICE_SETTING_ITEMS[l.id];
      const s = store();
      for (const [key, def] of Object.entries(defs)) {
        if (def.type !== 'number') continue;
        expect(s.confirmed[key], `${l.id}/${key}`).toBeGreaterThanOrEqual(def.min);
        expect(s.confirmed[key], `${l.id}/${key}`).toBeLessThanOrEqual(def.max);
        const up = currentValues(nudgeSetting(s, key, +1, defs))[key];
        expect(Number.isFinite(up), `${l.id}/${key}`).toBe(true);
      }
    }
  });

  it('確認できていない値には「参考値（未確認）」の表示が必要', () => {
    expect(REFERENCES.hamiltonSettingDefs.status).toBe('unverified');
    expect(REFERENCES.evitaSettingSteps.status).toBe('unverified');
    expect(needsUnverifiedLabel('hamiltonSettingDefs')).toBe(true);
    expect(needsUnverifiedLabel('evitaSettingSteps')).toBe(true);
  });
});

describe('換気モードの選択（deviceModes）', () => {
  it('共通 ID → 共有の設定 → 共通 ID で元に戻る。エンジンのモードも合う', () => {
    const engine = { 'VC-AC': 'VC-AC', 'PC-AC': 'PC-AC', PRVC: 'PRVC', PSV: 'PSV', BIPAP: 'APRV', APRV: 'APRV' };
    for (const id of COMMON_MODE_IDS) {
      const s = pick(store(), id);
      expect(displayModeId(s.confirmed), id).toBe(id);
      expect(commonModeId(s.confirmed), id).toBe(engine[id]);
      expect(toEngineSettings(s.confirmed).mode, id).toBe(engine[id]);
    }
  });

  it('機種ごとの表示名（MODE_NAMES）', () => {
    const s = pick(store(), 'PRVC');
    expect(displayModeName(s.confirmed, 'pb980')).toBe('A/C VC+');
    expect(displayModeName(s.confirmed, 'hamilton')).toBe('APVcmv');
    expect(displayModeName(s.confirmed, 'evita')).toBe('VC-AC + AutoFlow');
    expect(modeName('BIPAP', 'hamilton')).toBe('DuoPAP');
    expect(modeName('BIPAP', 'evita')).toBe('PC-BIPAP');
    expect(modeName('PC-AC', 'hamilton')).toBe('PCV+');
  });

  it('画面に並べるモード：Hamilton C6 風と Evita V800 風は 6 つ、PB980 風は BiLevel を 1 つにまとめて 5 つ', () => {
    expect(modeChoices('hamilton').map((c) => c.name)).toEqual(['(S)CMV', 'PCV+', 'APVcmv', 'SPONT', 'DuoPAP', 'APRV']);
    expect(modeChoices('evita').length).toBe(6);
    expect(modeChoices('pb980').map((c) => c.name)).toEqual(['A/C VC', 'A/C PC', 'A/C VC+', 'SPONT PS', 'BiLevel']);
  });

  it('いまのモードで使う設定は、3 機種とも定義にある', () => {
    for (const id of COMMON_MODE_IDS) {
      const s = pick(store(), id);
      for (const l of VENT_LAYOUTS) for (const key of settingKeysFor(s.confirmed)) expect(DEVICE_SETTING_ITEMS[l.id][key], `${l.id}/${key}`).toBeTruthy();
    }
  });
});

describe('同じ設定を 3 機種のエンジンに渡す', () => {
  // 硬い肺（C 20）で VT 600 mL：圧が上がるので、機種の圧の上限ルールの違いが出る
  const stiff = { c: 0.02, rInsp: 10, rExp: 10 };
  const settings = (() => {
    let s = store();
    s = changeSetting(s, 'vt', 600, SHARED_SETTING_ITEMS);
    return toEngineSettings(confirmSettings(s).confirmed);
  })();
  const first = (deviceId, patient = stiff) => run(createState(patient, settings, deviceId), patient, settings, deviceId, null, 11).breaths[0];

  it('設定が圧の上限に届かない肺では、3 機種とも同じ波形になる', () => {
    const a = run(createState(NORMAL, settings, 'pb980'), NORMAL, settings, 'pb980', null, 11);
    for (const id of ['hamilton', 'evita']) {
      const b = run(createState(NORMAL, settings, id), NORMAL, settings, id, null, 11);
      expect(b.samples, id).toEqual(a.samples);
    }
  });

  it('PB980 風：回路内圧上限（40）で吸気を打ち切る', () => {
    const b = first('pb980');
    expect(b.highPressureTerminated).toBe(true);
    expect(b.pip).toBeLessThan(40.5);
  });

  it('Hamilton C6 風：供給圧がリミット圧（40）で頭打ちになり、アラーム上限はリミット圧 + 10', () => {
    const b = first('hamilton');
    expect(b.pressureLimited).toBe(true);
    expect(b.highPressureTerminated).toBe(false);
    expect(b.pip).toBeCloseTo(40, 6);
    expect(settings.pLimit + DEVICE_RULES.hamilton.alarmUpperAbovePlimit).toBe(50);
  });

  it('Evita V800 風：最大気道内圧が Paw high − 5（45 − 5 = 40）で頭打ちになる', () => {
    const b = first('evita');
    expect(b.pressureLimited).toBe(true);
    expect(b.pip).toBeCloseTo(settings.pawHighAlarm - DEVICE_RULES.evita.maxPressureBelowPawHigh, 6);
  });

  it('実測値の表示は、エンジンの値の丸めだけ', () => {
    const { breaths } = run(createState(NORMAL, toEngineSettings(store().confirmed), 'hamilton'), NORMAL, toEngineSettings(store().confirmed), 'hamilton', null, 31);
    const m = measuredValues(breaths, summarizeBreaths(breaths), 40);
    expect(m).toMatchObject({ ppeak: '25', peep: '5', vte: '500', rr: '12', ie: '1:4.0', o2: '40', pplat: '15', cstat: '50', raw: '10' });
    expect(measuredValues([], summarizeBreaths([]), 40).ppeak).toBe('—');
  });
});
