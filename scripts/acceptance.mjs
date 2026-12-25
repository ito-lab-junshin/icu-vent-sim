// 合格条件表（臨床の確認）を、エンジンを動かして測り直し、実測値つきの表にして出す。
//
//   node scripts/acceptance.mjs                 画面に出す
//   node scripts/acceptance.mjs --out 出力.md   ファイルにも書く
//   node scripts/acceptance.mjs --only V-05      番号を指定して 1 件だけ動かす
//
// 条件の一覧と、臨床としての意味は docs/ACCEPTANCE.md を正とする。
// ここは「どう測るか」だけを書く。期待する向き（上がる・下がる）と境目の値も、この 1 か所に集める。
//
// 単体テスト（npm test）との違い：
//   npm test   … 式・機種のルール・内部の約束が守られているか（開発者が読む）
//   これ       … 臨床として起こるべきことが起きるか（伊藤先生・レビュアーが読む）
// どちらも同じエンジンを使うが、この表は実測値を必ず並べて出す。合格・不合格だけにしない。

import { createState, run } from '../src/engine/simulator.js';
import { jump } from '../src/engine/clock.js';
import { requestExpHold } from '../src/engine/maneuvers.js';
import { deriveVitals, effectivePatient } from '../src/engine/gasDynamics.js';
import { giveParalytic, giveBronchodilator, setProne } from '../src/engine/treatments.js';
import { getScenario } from '../src/scenarios/index.js';
import { initialPbSettings } from '../src/ui/vent/pb980/scenarioSettings.js';
import { toEngineSettings } from '../src/ui/vent/pb980/settingsMap.js';

// ---------------------------------------------------------------- 測るための道具

const DEVICE = 'pb980';

// シナリオを、最初の人工呼吸器設定で始める
function start(id, overrides = {}) {
  const sc = getScenario(id);
  const st = { ...toEngineSettings(initialPbSettings(sc).confirmed), ...overrides };
  return { sc, st, state: createState(sc.patient, st, DEVICE) };
}
const go = (sc, state, st, seconds) => run(state, sc.patient, st, DEVICE, sc.effort, seconds);
const ahead = (sc, state, st, seconds) => jump(state, sc.patient, st, DEVICE, sc.effort, seconds).state;
const vitals = (sc, state) => deriveVitals(state.slow, sc.patient.gas);

// 呼気ホールドで auto-PEEP を測る（自発呼吸があると測れないので、測るときは筋弛緩する。実機と同じ）
function measureAutoPeep(sc, state, st) {
  const quiet = giveParalytic(state);
  const settled = run(quiet, sc.patient, st, DEVICE, null, 120).state;
  const breaths = run(requestExpHold(settled, 1), sc.patient, st, DEVICE, null, 15).breaths;
  return breaths.find((b) => b.autoPeep != null)?.autoPeep ?? null;
}

// VV ECMO を付けた患者（エンジンは patient.gas.ecmo を見る）
const withEcmo = (patient, ecmo) => ({ ...patient, gas: { ...patient.gas, ecmo } });
const ECMO_BASE = { config: 'femIJ', drainFr: 25, returnFr: 19, tipDistance: 15, dlAligned: true, flowSet: 4.5, sweep: 4, fdo2: 1.0 };
const ecmo = (over = {}) => ({ ...ECMO_BASE, ...over });

const pct = (x) => `${(x * 100).toFixed(1)} %`;
const fix = (x, d = 1) => (x == null ? '—' : x.toFixed(d));

// ---------------------------------------------------------------- 合格条件

// 各項目：
//   id        番号（docs/ACCEPTANCE.md と対応させる）
//   title     何を確かめるか（臨床の言葉で書く）
//   expect    合格条件（この文のとおりに判定する）
//   basis     根拠の種類。'生理' = 生理学の式／'モデル' = 教育用モデルの仮定／'機種' = 取扱説明書の仕様
//   measure() { ok, value } を返す。value は表に出す実測値（文字列）
const CHECKS = [
  {
    id: 'V-01',
    title: '正常肺で、設定どおりの圧になる',
    expect: 'VT 500 mL・流量 1 L/s・C 50 mL/cmH2O・R 10・PEEP 5 で、プラトー圧 15 ± 0.5、最高気道内圧 25 ± 0.5 cmH2O',
    basis: '生理',
    measure() {
      const patient = { c: 0.05, rInsp: 10, rExp: 10 };
      const st = { mode: 'VC-AC', rr: 12, vt: 0.5, flow: 1, flowPattern: 'square', ti: 1.0, peep: 5, fio2: 0.4 };
      // 呼吸は「次の吸気が始まるとき」に確定するので、1 呼吸（5 秒）より長く動かす
      const first = run(createState(patient, st, DEVICE), patient, st, DEVICE, null, 11);
      const b = first.breaths.find((x) => x.pplat != null);
      const ok = Math.abs(b.pplat - 15) < 0.5 && Math.abs(b.pip - 25) < 0.5;
      return { ok, value: `プラトー圧 ${fix(b.pplat)}、最高気道内圧 ${fix(b.pip)} cmH2O` };
    },
  },
  {
    id: 'V-02',
    title: '重症 ARDS で PEEP を上げると、酸素化が良くなる',
    expect: 'PEEP 5 → 15 cmH2O で、開いている肺の割合が 0.1 以上増え、シャント率が下がり、SpO2 が上がる',
    basis: 'モデル',
    measure() {
      const { sc, st, state } = start('ards');
      const low = go(sc, state, { ...st, peep: 5 }, 300).state;
      const high = go(sc, low, { ...st, peep: 15 }, 300).state;
      const [a, b] = [vitals(sc, low), vitals(sc, high)];
      const ok = high.slow.o > low.slow.o + 0.1 && high.slow.shunt < low.slow.shunt && b.spO2 > a.spO2;
      return {
        ok,
        value: `開存率 ${pct(low.slow.o)} → ${pct(high.slow.o)}、シャント率 ${pct(low.slow.shunt)} → ${pct(high.slow.shunt)}、SpO2 ${pct(a.spO2)} → ${pct(b.spO2)}`,
      };
    },
  },
  {
    id: 'V-03',
    title: '重症 ARDS で PEEP を下げると、数時間かけて悪くなる',
    expect: 'PEEP 15 → 3 cmH2O のまま 3 時間で、開いている肺の割合が 0.2 以上減り、SpO2 が下がる',
    basis: 'モデル',
    measure() {
      const { sc, st, state } = start('ards');
      const open = go(sc, state, { ...st, peep: 15 }, 300).state;
      const after = ahead(sc, open, { ...st, peep: 3 }, 3 * 3600);
      const [a, b] = [vitals(sc, open), vitals(sc, after)];
      const ok = after.slow.o < open.slow.o - 0.2 && b.spO2 < a.spO2;
      return { ok, value: `開存率 ${pct(open.slow.o)} → ${pct(after.slow.o)}、SpO2 ${pct(a.spO2)} → ${pct(b.spO2)}` };
    },
  },
  {
    id: 'V-04',
    title: 'シャントが大きいと、酸素を上げても酸素化が良くならない',
    expect: '重症 ARDS で FiO2 0.5 → 1.0 にしたときの PaO2 の上がり方が、正常肺の 3 分の 1 未満',
    basis: '生理',
    measure() {
      const gain = (id) => {
        const { sc, st, state } = start(id);
        const low = ahead(sc, state, { ...st, fio2: 0.5 }, 1800);
        const high = ahead(sc, low, { ...st, fio2: 1.0 }, 1800);
        return vitals(sc, high).paO2 - vitals(sc, low).paO2;
      };
      const [ards, normal] = [gain('ards'), gain('normal')];
      return { ok: ards < normal / 3, value: `PaO2 の上昇：重症 ARDS +${fix(ards, 0)}、正常肺 +${fix(normal, 0)} mmHg` };
    },
  },
  {
    id: 'V-05',
    title: 'COPD 増悪で呼吸回数を上げると、息を吐ききれなくなる',
    expect: '呼吸回数 12 → 24 回/min で、呼気ホールドで測った auto-PEEP が 2 cmH2O 以上増える',
    basis: '生理',
    measure() {
      const { sc, st, state } = start('copd');
      const slow = measureAutoPeep(sc, state, { ...st, rr: 12 });
      const fast = measureAutoPeep(sc, state, { ...st, rr: 24 });
      return { ok: fast - slow >= 2, value: `auto-PEEP ${fix(slow)} → ${fix(fast)} cmH2O（呼吸回数 12 → 24 回/min）` };
    },
  },
  {
    id: 'V-06',
    title: 'COPD 増悪で気管支拡張薬を使うと、息を吐きやすくなる',
    expect: '呼気抵抗が下がり、auto-PEEP が 4 割以上減る',
    basis: 'モデル',
    measure() {
      const { sc, st, state } = start('copd');
      const before = measureAutoPeep(sc, state, st);
      const treated = giveBronchodilator(giveParalytic(state));
      const after = measureAutoPeep(sc, treated, st);
      const r = effectivePatient(sc.patient, treated.slow).rExp;
      const ok = after < before * 0.6;
      return { ok, value: `auto-PEEP ${fix(before)} → ${fix(after)} cmH2O、呼気抵抗 ${fix(sc.patient.rExp, 0)} → ${fix(r, 0)} cmH2O/(L/s)` };
    },
  },
  {
    id: 'V-07',
    title: '重症 ARDS で腹臥位にすると、酸素化が良くなる',
    expect: '同じ設定のまま 4 時間で、開いている肺の割合が 0.05 以上増え、SpO2 が上がる',
    basis: 'モデル',
    measure() {
      const { sc, st, state } = start('ards');
      const supine = ahead(sc, state, st, 4 * 3600);
      const prone = ahead(sc, setProne(state, true), st, 4 * 3600);
      const [a, b] = [vitals(sc, supine), vitals(sc, prone)];
      const ok = prone.slow.o > supine.slow.o + 0.05 && b.spO2 > a.spO2;
      return { ok, value: `開存率 仰臥位 ${pct(supine.slow.o)} → 腹臥位 ${pct(prone.slow.o)}、SpO2 ${pct(a.spO2)} → ${pct(b.spO2)}` };
    },
  },
  {
    id: 'V-08',
    title: '一回換気量が大きいままだと、肺が傷む',
    expect: '重症 ARDS を 12 時間おいたとき、12 mL/kg のほうが 6 mL/kg より肺損傷指数が大きく、コンプライアンスが低い（回路内圧上限を 60 cmH2O に上げ、吸気が打ち切られない条件で比べる。打ち切られる条件は V-15 で確かめる）',
    basis: 'モデル',
    measure() {
      const { sc, st, state } = start('ards', { pPeakAlarm: 60 });
      const pbw = 66.0; // 男性 170 cm（src/engine/patient.js の式）
      const after = (mlPerKg) => {
        const vt = (pbw * mlPerKg) / 1000;
        // Ti は送気の時間（VT ÷ 流量）＋ プラトー時間 0.4 秒に合わせる（VT を変えたら Ti も変わる）
        return ahead(sc, state, { ...st, vt, targetVt: vt, ti: vt / st.flow + 0.4 }, 12 * 3600).slow;
      };
      const [safe, harm] = [after(6), after(12)];
      const ok = harm.injury > safe.injury && harm.cEff < safe.cEff;
      return {
        ok,
        value: `肺損傷指数 6 mL/kg ${fix(safe.injury, 3)} ／ 12 mL/kg ${fix(harm.injury, 3)}、コンプライアンス ${fix(safe.cEff * 1000, 1)} → ${fix(harm.cEff * 1000, 1)} mL/cmH2O`,
      };
    },
  },
  {
    id: 'V-09',
    title: '換気が止まると、二酸化炭素がたまる',
    expect: '自発呼吸のない患者を CPAP のまま 10 分おくと、PaCO2 が 1 分あたり 3〜5 mmHg 上がる',
    basis: '生理',
    measure() {
      const { sc, st, state } = start('normal');
      const apnea = { ...st, mode: 'PSV', ps: 0, peep: 5 };
      const before = vitals(sc, go(sc, state, st, 60).state).paCO2;
      const after = vitals(sc, ahead(sc, go(sc, state, st, 60).state, apnea, 600)).paCO2;
      const perMin = (after - before) / 10;
      return { ok: perMin >= 3 && perMin <= 5, value: `PaCO2 ${fix(before, 0)} → ${fix(after, 0)} mmHg（1 分あたり ${fix(perMin)} mmHg）` };
    },
  },
  {
    id: 'V-10',
    title: 'VV ECMO を入れると酸素化が改善し、人工呼吸器の設定を下げられる',
    expect: 'SpO2 が 5 ポイント以上上がり、そのあと lung rest（VT 250 mL・10 回/min・PEEP 10・O2 40 %）にしても、ECMO 前より SpO2 が高く、吸気終末の肺胞圧が 5 cmH2O 以上下がる',
    basis: 'モデル',
    measure() {
      const { sc, st, state } = start('ards');
      const before = go(sc, state, st, 300).state;
      const on = withEcmo(sc.patient, ecmo());
      const after = jump(before, on, st, DEVICE, null, 1800).state;
      const rest = { ...st, vt: 0.25, rr: 10, peep: 10, fio2: 0.4, ti: 0.75 };
      const resting = jump(after, on, rest, DEVICE, null, 3600).state;
      const [v0, v1, v2] = [deriveVitals(before.slow, sc.patient.gas), deriveVitals(after.slow, on.gas), deriveVitals(resting.slow, on.gas)];
      const ok = v1.spO2 > v0.spO2 + 0.05 && v2.spO2 > v0.spO2 && resting.slow.pEndInsp < after.slow.pEndInsp - 5;
      return {
        ok,
        value: `SpO2 ${pct(v0.spO2)} → ${pct(v1.spO2)} → lung rest ${pct(v2.spO2)}、吸気終末の肺胞圧 ${fix(after.slow.pEndInsp)} → ${fix(resting.slow.pEndInsp)} cmH2O`,
      };
    },
  },
  {
    id: 'V-11',
    title: '細い脱血カニューレで流量を上げると、脱血不良になる',
    expect: '21 Fr で 5.5 L/min を設定すると、実際の流量が設定を下回り、脱血圧が −150 mmHg より低くなる',
    basis: 'モデル',
    measure() {
      const { sc, st, state } = start('ards');
      const over = withEcmo(sc.patient, ecmo({ drainFr: 21, flowSet: 5.5 }));
      const v = deriveVitals(jump(go(sc, state, st, 120).state, over, st, DEVICE, null, 600).state.slow, over.gas);
      const ok = v.ecmo.insufficient && v.ecmo.flow < 5.5 && v.ecmo.drainPressure < -150;
      return { ok, value: `設定 5.5 → 実際 ${fix(v.ecmo.flow, 2)} L/min、脱血圧 ${fix(v.ecmo.drainPressure, 0)} mmHg` };
    },
  },
  {
    id: 'V-12',
    title: '脱血と送血の先端が近いと、再循環が増えて酸素化が落ちる',
    expect: '先端の距離 20 → 5 cm で、再循環率が増え、体に回る血流量が減り、SpO2 が下がる',
    basis: 'モデル',
    measure() {
      const { sc, st, state } = start('ards');
      const settled = go(sc, state, st, 120).state;
      const at = (cm) => {
        const p = withEcmo(sc.patient, ecmo({ tipDistance: cm }));
        return deriveVitals(jump(settled, p, st, DEVICE, null, 1800).state.slow, p.gas);
      };
      const [far, near] = [at(20), at(5)];
      const ok = near.ecmo.recirculation > far.ecmo.recirculation && near.ecmo.effectiveFlow < far.ecmo.effectiveFlow && near.spO2 < far.spO2;
      return {
        ok,
        value: `再循環率 ${pct(far.ecmo.recirculation)} → ${pct(near.ecmo.recirculation)}、有効血流量 ${fix(far.ecmo.effectiveFlow, 2)} → ${fix(near.ecmo.effectiveFlow, 2)} L/min、SpO2 ${pct(far.spO2)} → ${pct(near.spO2)}`,
      };
    },
  },
  {
    id: 'V-13',
    title: 'ECMO 中の PaCO2 は、血流量ではなくスイープガスで動く',
    expect: 'スイープガスを 2 → 6 L/min にすると PaCO2 が 5 mmHg 以上下がり、血流量を 3 → 5 L/min にしたときの変化はその半分未満',
    basis: '生理',
    measure() {
      const { sc, st, state } = start('ards');
      const settled = go(sc, state, st, 120).state;
      const co2 = (over) => {
        const p = withEcmo(sc.patient, ecmo(over));
        return deriveVitals(jump(settled, p, st, DEVICE, null, 3600).state.slow, p.gas).paCO2;
      };
      const [sweepLow, sweepHigh] = [co2({ sweep: 2, flowSet: 4 }), co2({ sweep: 6, flowSet: 4 })];
      const [flowLow, flowHigh] = [co2({ sweep: 4, flowSet: 3 }), co2({ sweep: 4, flowSet: 5 })];
      const bySweep = sweepLow - sweepHigh;
      const byFlow = Math.abs(flowLow - flowHigh);
      const ok = bySweep >= 5 && byFlow < bySweep / 2;
      return { ok, value: `スイープガス 2 → 6 L/min で PaCO2 −${fix(bySweep)} mmHg、血流量 3 → 5 L/min では ${fix(byFlow)} mmHg` };
    },
  },
  {
    id: 'V-14',
    title: '圧の上限は、3 機種とも守られる（決まり方は機種ごとに違う）',
    expect: '硬い肺に大きな一回換気量を設定しても、PB980 風・Hamilton C6 風・Evita V800 風のいずれも最高気道内圧が 40 cmH2O を超えない',
    basis: '機種',
    measure() {
      const patient = { c: 0.02, rInsp: 10, rExp: 10 };
      const st = { mode: 'VC-AC', rr: 12, vt: 0.6, flow: 1, flowPattern: 'square', ti: 1.0, peep: 5, fio2: 0.4, pPeakAlarm: 40, pLimit: 40, pawHighAlarm: 45 };
      const peak = (id) => Math.max(...run(createState(patient, st, id), patient, st, id, null, 10).breaths.map((b) => b.pip));
      const got = { pb980: peak('pb980'), hamilton: peak('hamilton'), evita: peak('evita') };
      const ok = Object.values(got).every((p) => p <= 40.5);
      return { ok, value: `最高気道内圧 PB980 ${fix(got.pb980)}／Hamilton ${fix(got.hamilton)}／Evita ${fix(got.evita)} cmH2O` };
    },
  },
  {
    id: 'V-15',
    title: '圧の上限に当たると吸気が打ち切られ、設定した一回換気量が入らない',
    expect: '重症 ARDS（PEEP 14、回路内圧上限 40 cmH2O）で VT を 12 mL/kg に上げても、実際に入る量は 6 mL/kg のときとほとんど変わらない（上限が 60 cmH2O なら入る）',
    basis: '機種',
    measure() {
      const pbw = 66.0;
      const vte = (mlPerKg, alarm) => {
        const vt = (pbw * mlPerKg) / 1000;
        const { sc, st, state } = start('ards', { pPeakAlarm: alarm, vt, targetVt: vt, ti: vt / 1 + 0.4 });
        const b = go(sc, state, st, 60).breaths.at(-1);
        return { vte: b.vte, terminated: b.highPressureTerminated };
      };
      const small = vte(6, 40);
      const big = vte(12, 40);
      const freed = vte(12, 60);
      const ok = big.terminated && big.vte < small.vte * 1.2 && freed.vte > small.vte * 1.5;
      return {
        ok,
        value: `上限 40：6 mL/kg で ${fix(small.vte * 1000, 0)} mL、12 mL/kg でも ${fix(big.vte * 1000, 0)} mL（吸気の打ち切り ${big.terminated ? 'あり' : 'なし'}）。上限 60：${fix(freed.vte * 1000, 0)} mL`,
      };
    },
  },
  {
    id: 'V-16',
    title: '同じ操作をくり返すと、同じ結果になる',
    expect: '重症 ARDS で ECMO まで同じ手順を 2 回たどると、状態が完全に一致する（学生に同じ経過を見せられる）',
    basis: 'モデル',
    measure() {
      const once = () => {
        const { sc, st, state } = start('ards');
        const a = go(sc, state, st, 120).state;
        const p = withEcmo(sc.patient, ecmo());
        const b = jump(a, p, st, DEVICE, null, 1800).state;
        const v = deriveVitals(b.slow, p.gas);
        return JSON.stringify([b.slow, v]);
      };
      const [a, b] = [once(), once()];
      return { ok: a === b, value: a === b ? '2 回の結果が完全に一致' : '2 回の結果が食い違う' };
    },
  },
];

// ---------------------------------------------------------------- 実行して表にする

function main() {
  const args = process.argv.slice(2);
  const out = args.includes('--out') ? args[args.indexOf('--out') + 1] : null;
  const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
  const checks = only ? CHECKS.filter((c) => c.id === only) : CHECKS;
  if (!checks.length) {
    console.error(`番号 ${only} の条件がありません。番号：${CHECKS.map((c) => c.id).join(', ')}`);
    process.exit(2);
  }

  const rows = [];
  for (const c of checks) {
    const t0 = Date.now();
    let r;
    try {
      r = c.measure();
    } catch (e) {
      r = { ok: false, value: `計算できなかった：${e.message}` };
    }
    const sec = (Date.now() - t0) / 1000;
    rows.push({ ...c, ...r, sec });
    process.stderr.write(`${c.id} ${r.ok ? '○' : '×'} ${c.title}（${sec.toFixed(1)} 秒）\n`);
  }

  const failed = rows.filter((r) => !r.ok);
  const md = [
    '# 合格条件の確認結果',
    '',
    `実行：${new Date().toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })}（日本時間）　合格 ${rows.length - failed.length} ／ ${rows.length} 件`,
    '',
    'この表はエンジンを動かして測り直した結果で、前の実行の記録は使っていない。',
    '条件の文と臨床としての意味は docs/ACCEPTANCE.md を参照。',
    '',
    '| 番号 | 確かめること | 合格条件 | 実測値 | 判定 | 根拠 |',
    '|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.id} | ${r.title} | ${r.expect} | ${r.value} | ${r.ok ? '○' : '**×**'} | ${r.basis} |`),
    '',
    '根拠の種類：生理 = 生理学の式／モデル = 教育用モデルの仮定（臨床の基準値ではない）／機種 = 取扱説明書で確認した仕様',
    '',
  ].join('\n');

  console.log(md);
  if (out) {
    // 画面に出したものと同じ内容を、そのままファイルに書く
    import('node:fs').then((fs) => fs.writeFileSync(out, md));
  }
  process.exitCode = failed.length ? 1 : 0;
}

main();
