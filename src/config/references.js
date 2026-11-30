// ガイドライン値・推奨値の出典管理。docs/REFERENCES.md と対応させる。
// status: 'verified' | 'unverified' | 'model'

// 原文で確認できていない値に、画面で付ける表示（CLAUDE.md の 2）
export const UNVERIFIED_LABEL = '参考値（未確認）';
// 画面に上の表示が必要か。項目がない、または verified でなければ必要
export const needsUnverifiedLabel = (key) => REFERENCES[key]?.status !== 'verified';

export const REFERENCES = {
  pbwFormula: {
    status: 'verified',
    source: 'ARDS Network low tidal volume protocol',
  },
  // 生理学の式と定数（Phase 3。docs/PHASE3.md 8 の A）。教育用モデルの式として使う。
  // 原典では未確認で、伊藤先生が教科書で確かめた項目から confirmedBy を記入する。ガイドライン値ではないので、画面に「参考値（未確認）」は付けない
  physiologyAlveolarGas: { status: 'model', confirmedBy: null, source: '肺胞気式 PAO2 = FiO2 ×（760 − 47）− PaCO2 ÷ 0.8 — 呼吸生理学の教科書' },
  physiologyAlveolarVentilation: { status: 'model', confirmedBy: null, source: '肺胞換気式 PaCO2 = 0.863 × 二酸化炭素産生量 ÷ VA — 呼吸生理学の教科書' },
  physiologyO2Content: { status: 'model', confirmedBy: null, source: '酸素含量 1.34 × Hb × SO2 + 0.003 × PO2 — 呼吸生理学の教科書（係数は 1.34〜1.39、0.003〜0.0031 と教科書により違う）' },
  physiologyO2Dissociation: { status: 'model', confirmedBy: null, source: '酸素解離曲線 SO2 = 1 ÷（1 + 23400 ÷（PO2³ + 150 × PO2））— Severinghaus JW. J Appl Physiol 1979;46(3):599-602' },
  physiologyFickShunt: { status: 'model', confirmedBy: null, source: 'Fick の関係、シャントの式 — 呼吸生理学の教科書' },
  physiologyHendersonHasselbalch: { status: 'model', confirmedBy: null, source: 'pH = 6.1 + log10（HCO3 ÷（0.03 × PaCO2））— 呼吸生理学の教科書' },
  physiologyBaseExcess: { status: 'model', confirmedBy: null, source: 'BE = 0.93 ×（HCO3 − 24.4 + 14.8 ×（pH − 7.40））— 血液ガスの教科書（docs/PHASE4.md 8 の F の案。原典では未確認）' },
  scenarioInitialSettings: {
    status: 'unverified',
    source: 'シナリオの最初の人工呼吸器設定（正常肺 7 mL/kg・14 回/min・PEEP 5・O2 40 %、重症 ARDS 6 mL/kg・22 回/min・PEEP 14・O2 80 %、COPD 増悪 7 mL/kg・12 回/min・PEEP 5・O2 30 %）— 2026-11-18 に伊藤先生が決めたシナリオの初期値（COPD 増悪の O2 は同日に 40 % から 30 % に変更）。ガイドラインの推奨値として表示しない',
  },
  physiologyMechanicalPower: { status: 'model', confirmedBy: null, source: 'メカニカルパワーの簡略式 0.098 × 呼吸回数 × 一回換気量（L）×（PIP − ドライビングプレッシャー ÷ 2）— Gattinoni らの論文（docs/PHASE4.md 8 の I の案。原典では未確認）' },
  ecmoRecirculationFormula: {
    status: 'unverified',
    source: '再循環率の計算式（脱血側 SO2 − SvO2）÷（送血側 SO2 − SvO2）— ECMO の教科書・総説で確認予定（docs/REFERENCES.md）',
  },
  ecmoModel: {
    status: 'model',
    source: 'VV ECMO のモデル（カニューレで引ける最大の流量、再循環率、スイープガスによる CO2 の除去、人工肺を出た血液の PO2）— 教育用モデルの仮定（src/engine/ecmo.js）',
  },
  ecmoLungRest: {
    status: 'unverified',
    source: 'ELSO Interim Guidelines for Adult Respiratory Failure (2021) — 原文の表で確認予定',
    values: null, // 原文確認後に記入する
  },
  // 機種仕様（数値は src/config/ventLayouts.js の DEVICE_RULES に持つ）
  pb980VcPlusPressureLimit: {
    status: 'verified',
    source: 'Puritan Bennett 980 取扱説明書・クイックガイド — VC+ の目標吸気圧は PEAK アラーム上限 − 3 cmH2O まで（2026-11-11 伊藤先生確認。ページ番号は未記録）',
  },
  pb980SettingRanges: {
    status: 'verified',
    source: 'Puritan Bennett 980 カタログ（ct-va-980x(m4)2205、RMS_2019_0547-A-2）14 ページ「コントロール」「アラーム」の表（成人／小児）。2026-11-11 伊藤先生提供',
  },
  pb980SettingStepsInitials: {
    status: 'unverified',
    source: 'PB980 風の画面の設定の刻み・初期値、身長の範囲、立ち上がり時間（秒）の範囲、TL の上限 — カタログに記載がなく、画面を動かすための仮の値。取扱説明書で確認予定',
  },
  pb980AlarmNames: {
    status: 'verified',
    source: 'Puritan Bennett 980 カタログ 14 ページ「アラーム」の表の名称（無呼吸時間、回路内圧上限、呼気分時換気量下限、呼吸回数上限）。アラームが 3 段階であることは 4 ページ',
  },
  pb980Alarms: {
    status: 'unverified',
    source: 'PB980 風の画面のアラームの優先度の割り当てと色・消音の時間・リセットの動作 — カタログに記載がなく、仮の値。取扱説明書のアラームの章で確認予定',
  },
  hamiltonSettingDefs: {
    status: 'unverified',
    source: 'Hamilton C6 風の画面の設定の名称（Δ吸気圧・Δサポート圧・PEEP/CPAP・リミット圧を除く）・範囲・刻み・初期値、メインモニタリングパラメータの項目と並び — 仮の値。取扱説明書で確認予定',
  },
  evitaSettingSteps: {
    status: 'unverified',
    source: 'Evita V800 風の画面の設定の刻み・初期値、Pinsp の基準（PEEP 上か絶対値か）、Paw high の範囲、数値パラメータ欄の項目と並び — 仮の値。範囲は取扱説明書 16.2 で確認済み',
  },
  pb980PeakAlarmTruncation: {
    status: 'unverified',
    source: 'PB980：PEAK アラーム上限に達したときの吸気の打ち切り — 2026-11-11 伊藤先生の了承で実装。取扱説明書の原文で確認予定',
  },
  evitaAutoFlowMinPressure: {
    status: 'verified',
    source: 'Evita V800/V600 取扱説明書・Evita V300 取扱説明書 — AutoFlow の最小吸気圧（2026-11-11 伊藤先生確認。節番号は未記録）',
  },
  ardsnetPeepTable: {
    status: 'unverified',
    source: 'ARDS Network protocol — 原文で確認予定',
    values: null,
  },
};
