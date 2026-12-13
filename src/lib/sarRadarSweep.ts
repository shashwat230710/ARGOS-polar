/**
 * Pure orbital radar sweep math for the Sentinel-1 SAR Iceberg Detection canvas.
 * Computes rotational PPI sweep beam angles, orbital azimuth scanline progress,
 * and reactive target echo ping intensities as the beam crosses detected icebergs.
 */

export const TWO_PI = Math.PI * 2;

export interface RadarSweepConfig {
  /** Duration in milliseconds for one complete 360-degree orbital sweep rotation */
  periodMs?: number;
  /** Trailing angular phosphor persistence arc in radians (default ~52 deg) */
  trailArcRad?: number;
  /** Duration in ms for one vertical SAR swath azimuth pass */
  swathPeriodMs?: number;
}

export interface RadarSweepState {
  /** Current sweep beam angle in radians [0, 2*PI) */
  angleRad: number;
  /** Current sweep beam bearing in degrees [0, 360) */
  bearingDeg: number;
  /** Trailing phosphor fade arc in radians */
  trailArcRad: number;
  /** Normalized vertical orbital swath scanline position [0, 1) */
  swathProgress: number;
  /** Normalized pulse wave [0, 1] for subtle orbital lock indicator */
  pulseWave: number;
}

export function normalizeAngleRad(angleRad: number): number {
  if (!Number.isFinite(angleRad)) return 0;
  const wrapped = angleRad % TWO_PI;
  return wrapped < 0 ? wrapped + TWO_PI : wrapped;
}

/**
 * Computes the clockwise angular distance behind the leading sweep beam [0, 2*PI).
 * Returns 0 when targetAngle === sweepAngle, small positive values right after the beam passes.
 */
export function angularLagBehindSweep(sweepAngleRad: number, targetAngleRad: number): number {
  const s = normalizeAngleRad(sweepAngleRad);
  const t = normalizeAngleRad(targetAngleRad);
  return normalizeAngleRad(s - t);
}

/**
 * Computes reactive echo ping intensity in [0, 1] for an iceberg located at targetAngleRad
 * as the radar beam at sweepAngleRad rotates past it.
 * Peaks at 1.0 immediately on beam intersection and decays quadratically over decayArcRad.
 */
export function computeTargetPingIntensity(
  sweepAngleRad: number,
  targetAngleRad: number,
  decayArcRad = (70 * Math.PI) / 180
): number {
  if (!Number.isFinite(decayArcRad) || decayArcRad <= 0) return 0;
  const lag = angularLagBehindSweep(sweepAngleRad, targetAngleRad);
  if (lag > decayArcRad) return 0;
  const linear = 1 - lag / decayArcRad;
  return Number((linear * linear).toFixed(4));
}

/**
 * Computes deterministic radar sweep state from elapsed time in ms.
 */
export function computeRadarSweepState(
  elapsedMs: number,
  config: RadarSweepConfig = {}
): RadarSweepState {
  const periodMs = Math.max(800, config.periodMs ?? 4200);
  const swathPeriodMs = Math.max(1200, config.swathPeriodMs ?? 5600);
  const trailArcRad = Math.max(0.15, Math.min(Math.PI, config.trailArcRad ?? (54 * Math.PI) / 180));
  const safeElapsed = Number.isFinite(elapsedMs) && elapsedMs >= 0 ? elapsedMs : 0;

  const phase = (safeElapsed % periodMs) / periodMs;
  const angleRad = normalizeAngleRad(phase * TWO_PI - Math.PI / 2);
  const bearingDeg = Number((((phase * 360) % 360)).toFixed(1));
  const swathProgress = (safeElapsed % swathPeriodMs) / swathPeriodMs;
  const pulseWave = Number((0.5 + 0.5 * Math.sin(phase * TWO_PI * 2)).toFixed(4));

  return {
    angleRad,
    bearingDeg,
    trailArcRad,
    swathProgress,
    pulseWave,
  };
}
