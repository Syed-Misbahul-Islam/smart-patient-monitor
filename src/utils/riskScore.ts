/**
 * Demonstration early-warning score: a hand-set logistic formula over HR, SpO₂, pulse pressure and motion.
 * The weights were not trained or clinically validated.
 */
export type RiskTier = "STABLE" | "ELEVATED" | "CRITICAL";

interface RiskInput {
  heartRate: number | null;
  spo2: number | null;
  systolicBp?: number | null;
  diastolicBp?: number | null;
  motionState?: number; // 1 none, 2 slight, 3 high
}

const BETA_0 = -3.85; // Baseline healthy prior (P ≈ 2.1% baseline hospital risk)
const BETA_HR_TACHY = 0.052; // Tachycardia slope (>100 bpm)
const BETA_HR_BRADY = 0.095; // Extreme Bradycardia slope (<50 bpm, high risk of asystole)
const BETA_SPO2_HYPOXIA = 0.28; // Hypoxemia steepness below 95%
const BETA_PP_SHOCK = 0.085; // Narrow pulse pressure indicates hemodynamic collapse / cardiogenic shock
const BETA_MOTION_NOISE = -0.65; // High motion suppresses false positive arrest alarms

export function riskScore(input: RiskInput): { tier: RiskTier; riskScorePercent: number; primaryRiskFactor: string } {
  if (input.heartRate === 0) return { tier: "STABLE", riskScorePercent: 2.1, primaryRiskFactor: "Awaiting pulse detection" };

  const hr = input.heartRate ?? 72;
  const spo2 = input.spo2 ?? 98;
  const sys = input.systolicBp ?? 118;
  const dia = input.diastolicBp ?? 78;
  const motion = input.motionState ?? 1;

  const pulsePressure = Math.max(10, sys - dia);

  // 1. Non-linear feature transformations
  // Heart rate deviation
  let hrFeature = 0;
  if (hr > 100) {
    // Tachycardic trajectory (severe if >150 bpm)
    const tachyExcess = hr - 100;
    hrFeature = tachyExcess * (hr > 150 ? 1.8 : 1.0);
  } else if (hr < 55) {
    // Bradycardic trajectory (severe if <40 bpm)
    const bradyDeficit = 55 - hr;
    hrFeature = bradyDeficit * 1.5;
  }

  // SpO2 deficit (exponential penalty below 92%)
  let spo2Feature = 0;
  if (spo2 < 95) {
    const deficit = 95 - spo2;
    spo2Feature = deficit * (spo2 < 90 ? 2.2 : 1.0);
  }

  // Pulse pressure deficit (pulse pressure < 30 mmHg signifies impending circulatory collapse)
  const ppFeature = pulsePressure < 30 ? (30 - pulsePressure) : 0;

  // Motion mitigation: If high motion (MPU-6050 state 3), sensor artifact risk is elevated
  const motionMitigation = motion === 3;
  const motionFactor = motionMitigation ? BETA_MOTION_NOISE : 0;

  // 2. Compute Logit Z = β0 + Σ(βi * xi)
  const z =
    BETA_0 +
    (hr > 100 ? BETA_HR_TACHY * hrFeature : BETA_HR_BRADY * hrFeature) +
    BETA_SPO2_HYPOXIA * spo2Feature +
    BETA_PP_SHOCK * ppFeature +
    motionFactor;

  // 3. Sigmoid activation: risk = 1 / (1 + e^-z)
  const probability = 1 / (1 + Math.exp(-z));
  const riskPercent = Math.min(99.9, Math.max(0.1, Number((probability * 100).toFixed(1))));

  // 4. Tier
  let tier: RiskTier = "STABLE";
  let primaryRiskFactor = "All inputs within configured range";

  if (riskPercent >= 65 || hr > 165 || hr < 38 || spo2 < 82) {
    tier = "CRITICAL";
    if (hr > 160) {
      primaryRiskFactor = "Heart rate far above configured range";
    } else if (hr < 40) {
      primaryRiskFactor = "Heart rate far below configured range";
    } else if (spo2 < 85) {
      primaryRiskFactor = "SpO₂ far below configured range";
    } else {
      primaryRiskFactor = "Several inputs outside configured range";
    }
  } else if (riskPercent >= 28 || hr > 120 || hr < 50 || spo2 < 92) {
    tier = "ELEVATED";
    if (hr > 120) primaryRiskFactor = "Heart rate above configured range";
    else if (hr < 50) primaryRiskFactor = "Heart rate below configured range";
    else if (spo2 < 92) primaryRiskFactor = "SpO₂ below configured range";
    else primaryRiskFactor = "Combined inputs near configured limits";
  }

  return { tier, riskScorePercent: riskPercent, primaryRiskFactor };
}
