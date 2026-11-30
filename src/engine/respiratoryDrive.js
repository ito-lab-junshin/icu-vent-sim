// 呼吸ドライブ（Phase 4B）。純粋関数。
// 自発呼吸の大きさ（Pmus）と回数を、pH（PaCO2 と HCO3 で決まる）、SpO2、鎮静の深さから決める。
// pH が下がる（PaCO2 が上がる）・SpO2 が下がると大きくなり、鎮静が深いと小さくなる。筋弛緩中は 0。
//
// drive = { pmusBase, rateBase, tiEffort, phRef }：鎮静が浅く、pH が phRef、SpO2 が 90 % 以上のときの値

// model: 鎮静の深さと、呼吸ドライブにかかる倍率
export const SEDATION_LEVELS = [
  { id: 'light', label: '浅い', gain: 1.0 },
  { id: 'moderate', label: '中等度', gain: 0.5 },
  { id: 'deep', label: '深い', gain: 0 },
];
export const sedationGain = (id) => SEDATION_LEVELS.find((s) => s.id === id)?.gain ?? 0;

// model: 化学的な刺激の倍率。pH が基準より 0.1 下がると 0.6 増え、SpO2 が 90 % を 1 % 下回るごとに 0.05 増える。範囲は 0.3〜3 倍
export const DRIVE_PER_PH = 6;
export const DRIVE_SPO2_THRESHOLD = 0.9;
export const DRIVE_PER_SPO2_PERCENT = 0.05;
export const DRIVE_MIN = 0.3;
export const DRIVE_MAX = 3;
// model: 呼吸回数は、刺激の倍率の変化の 30 % ぶん変わる
export const DRIVE_RATE_SHARE = 0.3;

export function chemicalDrive(ph, spo2, phRef) {
  const x = 1 + DRIVE_PER_PH * (phRef - ph) + DRIVE_PER_SPO2_PERCENT * Math.max(0, DRIVE_SPO2_THRESHOLD - spo2) * 100;
  return Math.min(DRIVE_MAX, Math.max(DRIVE_MIN, x));
}

// 自発呼吸（patientEffort.js の effort）を返す。自発呼吸がないときは null
export function effortFromDrive(drive, { ph, spo2, sedation, paralyzed }) {
  const gain = paralyzed ? 0 : sedationGain(sedation);
  if (!drive || gain <= 0) return null;
  const chem = chemicalDrive(ph, spo2, drive.phRef);
  return {
    pmusMax: drive.pmusBase * gain * chem,
    rate: drive.rateBase * (1 + DRIVE_RATE_SHARE * (chem - 1)),
    tiEffort: drive.tiEffort,
  };
}
