import {
  FEVER_THRESHOLD,
  HIGH_FEVER_THRESHOLD,
  type IsoTime,
  type Reading,
} from './types';

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;

export type TempZone = 'normal' | 'fever' | 'high';

/** <38.0 normal (green), 38.0–38.9 fever (yellow), ≥39.0 high (red). */
export function classifyTemp(temp: number): TempZone {
  if (temp >= HIGH_FEVER_THRESHOLD) return 'high';
  if (temp >= FEVER_THRESHOLD) return 'fever';
  return 'normal';
}

export function toMs(t: IsoTime | number): number {
  return typeof t === 'number' ? t : Date.parse(t);
}

export function round(value: number, digits = 2): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

/** Returns a new array sorted oldest → newest. */
export function sortByTime<T extends { timestamp: IsoTime }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => toMs(a.timestamp) - toMs(b.timestamp));
}

export interface LinearTrend {
  /** Fitted value at the first reading's time. */
  startTemp: number;
  /** Fitted value at the last reading's time. */
  endTemp: number;
  slopePerHour: number;
  slopePer24h: number;
  /** Intercept at startTime (hours = 0). */
  intercept: number;
  startTime: number;
  endTime: number;
  n: number;
  /** Fitted temperature at an arbitrary time (ms). */
  at: (timeMs: number) => number;
}

/**
 * Ordinary least squares regression of `maxTemp` over real elapsed time in hours.
 * Returns null for fewer than 2 readings or when all readings share one timestamp.
 */
export function linearTrend(readings: readonly Reading[]): LinearTrend | null {
  if (readings.length < 2) return null;
  const sorted = sortByTime(readings);
  const t0 = toMs(sorted[0].timestamp);
  const xs = sorted.map((r) => (toMs(r.timestamp) - t0) / HOUR_MS);
  const ys = sorted.map((r) => r.maxTemp);
  const n = xs.length;
  const meanX = xs.reduce((s, x) => s + x, 0) / n;
  const meanY = ys.reduce((s, y) => s + y, 0) / n;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - meanX) * (ys[i] - meanY);
    sxx += (xs[i] - meanX) ** 2;
  }
  if (sxx === 0) return null;
  const slopePerHour = sxy / sxx;
  const intercept = meanY - slopePerHour * meanX;
  const endTime = toMs(sorted[n - 1].timestamp);
  const at = (timeMs: number) => intercept + slopePerHour * ((timeMs - t0) / HOUR_MS);
  return {
    startTemp: intercept,
    endTemp: at(endTime),
    slopePerHour,
    slopePer24h: slopePerHour * 24,
    intercept,
    startTime: t0,
    endTime,
    n,
    at,
  };
}

export function peakReading(readings: readonly Reading[]): Reading | null {
  // Earliest reading wins ties.
  return sortByTime(readings).reduce<Reading | null>(
    (best, r) => (best === null || r.maxTemp > best.maxTemp ? r : best),
    null,
  );
}

export function minReading(readings: readonly Reading[]): Reading | null {
  return sortByTime(readings).reduce<Reading | null>(
    (best, r) => (best === null || r.maxTemp < best.maxTemp ? r : best),
    null,
  );
}

export function latestReading(readings: readonly Reading[]): Reading | null {
  const sorted = sortByTime(readings);
  return sorted.length ? sorted[sorted.length - 1] : null;
}

/** maxTemp difference between the latest reading and the one before it. */
export function deltaFromPrevious(readings: readonly Reading[]): number | null {
  const sorted = sortByTime(readings);
  if (sorted.length < 2) return null;
  return round(sorted[sorted.length - 1].maxTemp - sorted[sorted.length - 2].maxTemp, 1);
}

/**
 * Total illness duration: from the episode start (or first reading, if earlier)
 * until the episode end, or `now` while active.
 */
export function illnessDurationMs(
  startedAt: IsoTime | number,
  endedAt: IsoTime | number | null,
  now: number,
  readings: readonly Reading[] = [],
): number {
  const firstReading = readings.length ? toMs(sortByTime(readings)[0].timestamp) : Infinity;
  const start = Math.min(toMs(startedAt), firstReading);
  const end = endedAt == null ? now : toMs(endedAt);
  return Math.max(0, end - start);
}

export interface BelowThresholdStreak {
  /** Time of the first reading in the current run of sub-threshold readings. */
  since: number;
  /** now − since. */
  durationMs: number;
  readingCount: number;
}

/**
 * The current unbroken run of readings below `threshold` (default 38.0°C).
 * Null when there are no readings or the latest reading is at/above the threshold.
 */
export function streakBelowThreshold(
  readings: readonly Reading[],
  now: number,
  threshold = FEVER_THRESHOLD,
): BelowThresholdStreak | null {
  const sorted = sortByTime(readings);
  let count = 0;
  for (let i = sorted.length - 1; i >= 0 && sorted[i].maxTemp < threshold; i--) count++;
  if (count === 0) return null;
  const since = toMs(sorted[sorted.length - count].timestamp);
  return { since, durationMs: Math.max(0, now - since), readingCount: count };
}

export interface FeverSummary {
  readingCount: number;
  latest: Reading | null;
  deltaFromPrevious: number | null;
  peak: Reading | null;
  min: Reading | null;
  trend: LinearTrend | null;
  durationMs: number;
  streak: BelowThresholdStreak | null;
}

export function summarizeFever(
  readings: readonly Reading[],
  episode: { startedAt: IsoTime; endedAt: IsoTime | null },
  now: number,
): FeverSummary {
  return {
    readingCount: readings.length,
    latest: latestReading(readings),
    deltaFromPrevious: deltaFromPrevious(readings),
    peak: peakReading(readings),
    min: minReading(readings),
    trend: linearTrend(readings),
    durationMs: illnessDurationMs(episode.startedAt, episode.endedAt, now, readings),
    streak: streakBelowThreshold(readings, now),
  };
}

/** Builds a Reading-compatible max from a list of temps (rounded to 0.1). */
export function maxOf(temps: readonly number[]): number {
  return round(Math.max(...temps), 1);
}
