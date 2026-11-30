// 病態シナリオ（Phase 4A）。
// どの値も、根拠となる資料を確認していない仮の値（docs/PHASE4.md 8 の D・E の案）。伊藤先生の確認待ち。
// 最初の人工呼吸器設定は、2026-11-18 に伊藤先生が決めたシナリオの初期値（「適切な設定から始める」方針）。
// ガイドラインの推奨値として扱わない。出典の確認はしていないので、references.js の scenarioInitialSettings に unverified で登録してある。
//
// scenario = {
//   id, name, summary,
//   demographics { sex, height }             PBW の計算に使う
//   patient { rInsp, rExp, lung, gas }       エンジンの内部単位（lungUnits.js、gasDynamics.js）
//   effort                                   自発呼吸（null は深い鎮静）
//   initialSettings { vtPerKg, f, peep, o2 } 最初の人工呼吸器設定。VT は予測体重あたりの mL。そのほかは画面の初期値のまま
//   conditions                               画面に出す患者の状態（例：昇圧薬を使用中）。薬の名前や用量は出さない
//   patient.dynamics                         肺損傷・病態の経過・処置・呼吸ドライブ・腎臓の代償（patientDynamics.js）。Phase 4B
//   imaging                                  画像の模式図に使う値（imaging.js）
// }
import { RECRUITMENT_DEFAULT } from '../engine/recruitment.js';
import { predictedBodyWeight } from '../engine/patient.js';

// model: 解剖学的死腔 150 mL、心拍数・平均血圧・CVP の基準値（陽圧をかけていない状態の値）は 3 つのシナリオで共通
const COMMON_GAS = { vdAnat: 0.15, hrBase: 75, mapBase: 85, cvpBase: 8 };
// model: 区画によらないシャント率 3 %（3 つのシナリオで共通）
const SHUNT_BASE = 0.03;

const lung = (cFullMl, fNormal, fRecruitable, fNon, o0, vdAlvBase) => ({
  cFull: cFullMl / 1000, fNormal, fRecruitable, fNon, o0, vdAlvBase, shuntBase: SHUNT_BASE, recruitment: RECRUITMENT_DEFAULT,
});

// model: Phase 4B の値（どれも仮の値。伊藤先生の確認待ち）
//   drive：鎮静が浅く、pH が phRef、SpO2 が 90 % 以上のときの自発呼吸。正常肺と重症 ARDS は深い鎮静で始めるので、最初は自発呼吸なし。
//          COPD 増悪は、最初の状態（PaCO2 54 mmHg、pH 7.40）で Pmus 5 cmH2O・18 回/min になる
//   renal：PaCO2 が paco2Ref のまま続いたときに落ち着く HCO3。COPD 増悪は、慢性的に PaCO2 が高い状態（54 mmHg で HCO3 32）を基準にした
//   course：重症 ARDS は、非リクルート区画の半分が、時定数 7 日でリクルート可能区画に変わっていく
//   bronchoResponse：気管支拡張薬で気道抵抗が下がる割合。
//   secretionRatePerHour：分泌物がたまる速さ（1 時間あたり。正常肺 2 %、重症 ARDS 3 %、COPD 増悪 5 %。2026-11-30 に 5／10／15 % から下げた）
const DYNAMICS = {
  normal: {
    drive: { pmusBase: 5, rateBase: 16, tiEffort: 0.8, phRef: 7.4 }, renal: { hco3Ref: 24, paco2Ref: 40 }, course: null,
    care: { sedation: 'deep', prone: false }, bronchoResponse: 0.05, secretionRatePerHour: 0.02,
  },
  ards: {
    drive: { pmusBase: 5, rateBase: 20, tiEffort: 0.8, phRef: 7.4 }, renal: { hco3Ref: 22, paco2Ref: 40 },
    course: { resolveShare: 0.5, resolveTauHours: 168 },
    care: { sedation: 'deep', prone: false }, bronchoResponse: 0.05, secretionRatePerHour: 0.03,
  },
  copd: {
    drive: { pmusBase: 5, rateBase: 18, tiEffort: 0.8, phRef: 7.4 }, renal: { hco3Ref: 32, paco2Ref: 54 }, course: null,
    care: { sedation: 'light', prone: false }, bronchoResponse: 0.4, secretionRatePerHour: 0.05,
  },
};

export const SCENARIOS = [
  {
    id: 'normal',
    name: '正常肺（術後など）',
    summary: '肺は変化しにくい。モードごとの波形の違い、設定と実測値の関係、ホールドの意味を確かめる。',
    demographics: { sex: 'male', height: 170 },
    patient: {
      rInsp: 8, rExp: 8,
      lung: lung(60, 0.95, 0.05, 0, 1, 0.05),
      gas: { ...COMMON_GAS, hb: 13, vo2: 250, vco2: 200, hco3: 24, coBase: 5.0 },
    },
    effort: null,
    imaging: { hyperinflationBase: 0 },
    initialSettings: { vtPerKg: 7, f: 14, peep: 5, o2: 40 },
  },
  {
    id: 'ards',
    name: '重症 ARDS',
    // 2026-11-18 伊藤先生決定：「人工呼吸器だけでは保てない重症例」とする（VV ECMO まで進むシナリオのため）。非リクルート区画 0.35 は変えない
    summary: '人工呼吸器だけでは酸素化を保てない重症例。肺の一部が虚脱・浸潤していて、PEEP で開く肺と開かない肺がある。VV ECMO は Phase 6 で作る。',
    demographics: { sex: 'male', height: 170 },
    patient: {
      rInsp: 12, rExp: 12,
      lung: lung(60, 0.35, 0.30, 0.35, 0.3, 0.25),
      // model: 平均血圧の基準値（陽圧をかけていない状態の値）を、このシナリオだけ 95 mmHg にする（ほかは 85 mmHg）。
      //        「昇圧薬を使用中」という設定で、最初の設定（PEEP 14）での平均血圧が約 70 mmHg になるようにした（2026-11-18 伊藤先生決定）。
      //        心拍出量は変えない。モニタのアラームの下限 65 mmHg も変えない
      gas: { ...COMMON_GAS, hb: 11, vo2: 300, vco2: 240, hco3: 22, coBase: 6.0, mapBase: 95 },
    },
    conditions: ['昇圧薬を使用中'],
    effort: null,
    imaging: { hyperinflationBase: 0 },
    initialSettings: { vtPerKg: 6, f: 22, peep: 14, o2: 80 },
  },
  {
    id: 'copd',
    name: 'COPD 増悪',
    summary: '呼気の抵抗が高く、息を吐ききれない（auto-PEEP）。自発呼吸がある。',
    demographics: { sex: 'male', height: 165 },
    patient: {
      rInsp: 18, rExp: 30,
      lung: lung(80, 0.90, 0.05, 0.05, 1, 0.30),
      // model: 最初の PaCO2 を 54 mmHg とする（HCO3 32 で pH 7.40。「PaCO2 が高く pH が保たれている状態」から始める。
      //        最初の設定で落ち着く PaCO2 が 54 mmHg なので、開始直後の値の動きがなくなる）
      gas: { ...COMMON_GAS, hb: 14, vo2: 270, vco2: 220, hco3: 32, coBase: 5.0, paco2Initial: 54 },
    },
    // model: 自発呼吸の大きさ・回数・吸気努力の時間は仮の値（呼吸ドライブは 4B で作る）
    effort: { pmusMax: 5, rate: 18, tiEffort: 0.8 },
    imaging: { hyperinflationBase: 0.5 }, // model: COPD では、もともと肺が過膨張している
    initialSettings: { vtPerKg: 7, f: 12, peep: 5, o2: 30 }, // O2 は 2026-11-18 に 40 % から 30 % に変更（伊藤先生決定）
  },
];

// シナリオの最初の人工呼吸器設定を、画面の設定名と表示単位で返す。VT（mL）は予測体重 × 予測体重あたりの mL。
// 画面では、設定の刻みに丸められる（例：66.0 kg × 7 mL/kg = 462 mL → 5 mL 刻みで 460 mL）
export function initialVentSettings(scenario) {
  const { sex, height } = scenario.demographics;
  const pbw = predictedBodyWeight(height, sex);
  const { vtPerKg, f, peep, o2 } = scenario.initialSettings;
  return { sex, height, vt: pbw * vtPerKg, f, peep, o2 };
}

for (const s of SCENARIOS) s.patient.dynamics = DYNAMICS[s.id];

export const DEFAULT_SCENARIO_ID = 'normal';
export function getScenario(id) {
  const s = SCENARIOS.find((x) => x.id === id);
  if (!s) throw new Error(`未知のシナリオ: ${id}`);
  return s;
}
