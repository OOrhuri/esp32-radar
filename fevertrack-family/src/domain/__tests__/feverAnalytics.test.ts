import {
  classifyTemp, deltaFromPrevious, HOUR_MS, illnessDurationMs, latestReading, linearTrend,
  maxOf, minReading, peakReading, round, sortByTime, streakBelowThreshold, summarizeFever,
} from '../feverAnalytics';
import { at, demo, expected, reading } from './fixtures';

const readings = demo.episode.readings;

describe('classifyTemp', () => {
  it('uses the 38.0 / 39.0 bands', () => {
    expect(classifyTemp(37.9)).toBe('normal');
    expect(classifyTemp(38.0)).toBe('fever');
    expect(classifyTemp(38.9)).toBe('fever');
    expect(classifyTemp(39.0)).toBe('high');
    expect(classifyTemp(40.0)).toBe('high');
  });
});

describe('linearTrend (OLS over real hours)', () => {
  it('matches the expected demo analytics', () => {
    const t = linearTrend(readings)!;
    expect(round(t.startTemp, 2)).toBe(expected.ols_start_temp);
    expect(round(t.endTemp, 2)).toBe(expected.ols_end_temp);
    expect(round(t.slopePer24h, 2)).toBe(expected.ols_slope_per_24h);
    expect(t.n).toBe(45);
    expect(t.at(t.endTime)).toBeCloseTo(t.endTemp, 10);
  });

  it('is independent of input order', () => {
    const shuffled = [...readings].reverse();
    expect(linearTrend(shuffled)!.slopePer24h).toBeCloseTo(linearTrend(readings)!.slopePer24h, 10);
  });

  it('uses real time, not index spacing', () => {
    const t = linearTrend([
      reading('2026-12-01T00:00:00+02:00', 38),
      reading('2026-12-01T01:00:00+02:00', 39),
      reading('2026-12-02T00:00:00+02:00', 38),
    ])!;
    // A point-index regression would give slope 0; real time gives a small negative slope.
    expect(t.slopePer24h).toBeLessThan(0);
  });

  it('fits a perfect line exactly', () => {
    const t = linearTrend([
      reading('2026-12-01T00:00:00+02:00', 40),
      reading('2026-12-01T12:00:00+02:00', 39),
      reading('2026-12-02T00:00:00+02:00', 38),
    ])!;
    expect(t.slopePer24h).toBeCloseTo(-2, 10);
    expect(t.startTemp).toBeCloseTo(40, 10);
    expect(t.endTemp).toBeCloseTo(38, 10);
  });

  it('returns null for <2 readings or identical timestamps', () => {
    expect(linearTrend([])).toBeNull();
    expect(linearTrend([reading('2026-12-01T00:00:00+02:00', 38)])).toBeNull();
    expect(linearTrend([
      reading('2026-12-01T00:00:00+02:00', 38),
      reading('2026-12-01T00:00:00+02:00', 39),
    ])).toBeNull();
  });
});

describe('peak / min / latest / delta', () => {
  it('finds peak and min of the demo', () => {
    expect(peakReading(readings)).toMatchObject({ id: 'r04', maxTemp: expected.peak_temp });
    expect(minReading(readings)).toMatchObject({ id: 'r32', maxTemp: expected.min_temp });
  });
  it('earliest reading wins ties', () => {
    const p = peakReading([reading('2026-12-01T02:00:00Z', 39), reading('2026-12-01T01:00:00Z', 39)]);
    expect(p!.timestamp).toBe('2026-12-01T01:00:00Z');
  });
  it('returns null on empty input', () => {
    expect(peakReading([])).toBeNull();
    expect(minReading([])).toBeNull();
    expect(latestReading([])).toBeNull();
    expect(deltaFromPrevious([reading('2026-12-01T01:00:00Z', 39)])).toBeNull();
  });
  it('computes latest and delta from previous', () => {
    expect(latestReading(readings)!.id).toBe('r45');
    expect(deltaFromPrevious(readings)).toBe(-0.3); // 38.8 → 38.5
  });
  it('sorts without mutating', () => {
    const rev = [...readings].reverse();
    const sorted = sortByTime(rev);
    expect(sorted[0].id).toBe('r01');
    expect(rev[0].id).toBe('r45');
  });
});

describe('illnessDurationMs', () => {
  const now = at('2026-12-19T14:18:00+02:00');
  it('runs from start to now while active', () => {
    expect(illnessDurationMs(demo.episode.startedAt, null, now) / HOUR_MS).toBeCloseTo(67 + 17 / 60, 6);
  });
  it('stops at endedAt', () => {
    expect(illnessDurationMs('2026-12-16T19:01:00+02:00', '2026-12-17T19:01:00+02:00', now)).toBe(24 * HOUR_MS);
  });
  it('starts at the first reading if it predates the episode start', () => {
    const r = [reading('2026-12-16T18:01:00+02:00', 38)];
    expect(illnessDurationMs('2026-12-16T19:01:00+02:00', '2026-12-16T20:01:00+02:00', now, r)).toBe(2 * HOUR_MS);
  });
  it('never goes negative', () => {
    expect(illnessDurationMs('2026-12-20T00:00:00+02:00', null, now)).toBe(0);
  });
});

describe('streakBelowThreshold', () => {
  it('is null when the latest reading is a fever', () => {
    expect(streakBelowThreshold(readings, at('2026-12-19T15:00:00+02:00'))).toBeNull();
    expect(streakBelowThreshold([], 0)).toBeNull();
  });
  it('measures the current run of sub-38.0 readings', () => {
    // Up to r42 (10:31 Dec 19) the run is r39..r42, starting 02:32.
    const upTo = readings.filter((r) => r.timestamp <= '2026-12-19T10:31:00+02:00');
    const now = at('2026-12-19T11:00:00+02:00');
    const s = streakBelowThreshold(upTo, now)!;
    expect(s.readingCount).toBe(4);
    expect(s.since).toBe(at('2026-12-19T02:32:00+02:00'));
    expect(s.durationMs / HOUR_MS).toBeCloseTo(8 + 28 / 60, 6);
  });
  it('treats exactly 38.0 as fever', () => {
    expect(streakBelowThreshold([reading('2026-12-01T00:00:00Z', 38.0)], 0)).toBeNull();
  });
});

describe('summarizeFever / maxOf', () => {
  it('bundles all KPIs', () => {
    const s = summarizeFever(readings, demo.episode, at('2026-12-19T14:30:00+02:00'));
    expect(s.readingCount).toBe(45);
    expect(s.peak!.maxTemp).toBe(40);
    expect(s.min!.maxTemp).toBe(36.7);
    expect(s.trend).not.toBeNull();
    expect(s.streak).toBeNull();
    expect(s.latest!.maxTemp).toBe(38.5);
  });
  it('maxOf rounds to 0.1', () => {
    expect(maxOf([38.8, 38.4])).toBe(38.8);
    expect(maxOf([37.25])).toBe(37.3);
  });
});
