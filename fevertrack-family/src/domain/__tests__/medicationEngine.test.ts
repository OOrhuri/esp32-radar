import { DAY_MS, HOUR_MS } from '../feverAnalytics';
import {
  allDoseWindows, countByDrug, doseWindow, dosesInRolling24h, intervalsFromPreviousSameDrug,
  lastDose, msSinceAnyDose, totalDosesIn24h,
} from '../medicationEngine';
import { DEFAULT_DRUG_RULES, type Medication } from '../types';
import { at, demo } from './fixtures';

const meds = demo.episode.medications;
const rules = demo.child.drugRules;
const ibu = (timestamp: string, id = timestamp): Medication => ({ id, timestamp, drugType: 'ibuprofen', brandHe: 'נורופן', doseMl: null });

describe('lastDose / rolling window', () => {
  it('finds the last dose per drug, ignoring future entries', () => {
    expect(lastDose(meds, 'ibuprofen')!.id).toBe('m10');
    expect(lastDose(meds, 'paracetamol')!.id).toBe('m07');
    expect(lastDose(meds, 'ibuprofen', at('2026-12-18T10:00:00+02:00'))!.id).toBe('m08');
    expect(lastDose([], 'ibuprofen')).toBeNull();
  });

  it('rolling 24h window is (now-24h, now]', () => {
    const now = at('2026-12-19T14:30:00+02:00');
    expect(dosesInRolling24h(meds, 'ibuprofen', now).map((m) => m.id)).toEqual(['m09', 'm10']);
    expect(dosesInRolling24h(meds, 'paracetamol', now)).toEqual([]);
    // A dose exactly 24h ago has left the window.
    expect(dosesInRolling24h([ibu('2026-12-01T00:00:00Z')], 'ibuprofen', at('2026-12-02T00:00:00Z'))).toEqual([]);
    expect(totalDosesIn24h(meds, now)).toBe(2);
  });
});

describe('doseWindow', () => {
  it('is available when never given', () => {
    const w = doseWindow([], 'paracetamol', rules.paracetamol, 0);
    expect(w).toMatchObject({ status: 'available', lastDoseAt: null, elapsedMs: null, dosesIn24h: 0, capReached: false, msUntilMin: 0, nextAllowedAt: 0 });
  });

  it('wait → past_min → available across the 6h/8h marks', () => {
    const list = [ibu('2026-12-01T00:00:00Z')];
    const r = DEFAULT_DRUG_RULES.ibuprofen;
    const w5 = doseWindow(list, 'ibuprofen', r, at('2026-12-01T05:00:00Z'));
    expect(w5.status).toBe('wait');
    expect(w5.msUntilMin).toBe(HOUR_MS);
    expect(w5.msUntilPreferred).toBe(3 * HOUR_MS);
    expect(w5.nextAllowedAt).toBe(at('2026-12-01T06:00:00Z'));
    expect(doseWindow(list, 'ibuprofen', r, at('2026-12-01T06:00:00Z')).status).toBe('past_min');
    expect(doseWindow(list, 'ibuprofen', r, at('2026-12-01T07:59:00Z')).status).toBe('past_min');
    const w8 = doseWindow(list, 'ibuprofen', r, at('2026-12-01T08:00:00Z'));
    expect(w8.status).toBe('available');
    expect(w8.elapsedMs).toBe(8 * HOUR_MS);
  });

  it('respects custom per-child intervals', () => {
    const custom = { ...DEFAULT_DRUG_RULES.ibuprofen, minIntervalHours: 4, preferredIntervalHours: 6 };
    const w = doseWindow([ibu('2026-12-01T00:00:00Z')], 'ibuprofen', custom, at('2026-12-01T04:30:00Z'));
    expect(w.status).toBe('past_min');
  });

  it('demo at 19/12 14:30: ibuprofen available, 2 in 24h, oldest exits 15:37', () => {
    const now = at('2026-12-19T14:30:00+02:00');
    const w = doseWindow(meds, 'ibuprofen', rules.ibuprofen, now);
    expect(w.status).toBe('available');
    expect(w.dosesIn24h).toBe(2);
    expect(w.capReached).toBe(false);
    expect(w.elapsedMs).toBe(15 * HOUR_MS + 16 * 60_000);
    expect(w.oldestInWindowAt).toBe(at('2026-12-18T15:37:00+02:00'));
    expect(w.oldestExitsAt).toBe(at('2026-12-19T15:37:00+02:00'));
    expect(w.capClearsAt).toBeNull();
  });

  it('demo at 18/12 16:00: ibuprofen over the 24h cap (4/3)', () => {
    const now = at('2026-12-18T16:00:00+02:00');
    const w = doseWindow(meds, 'ibuprofen', rules.ibuprofen, now);
    expect(w.dosesIn24h).toBe(4); // m05, m06, m08, m09
    expect(w.capReached).toBe(true);
    expect(w.status).toBe('wait');
    expect(w.oldestExitsAt).toBe(at('2026-12-18T17:33:00+02:00'));
    // Two doses must leave to be below 3: the 2nd oldest (m06 00:31) exits 19/12 00:31.
    expect(w.capClearsAt).toBe(at('2026-12-19T00:31:00+02:00'));
    // Min interval (15:37 + 6h = 21:37) is earlier than the cap clearing.
    expect(w.nextAllowedAt).toBe(at('2026-12-19T00:31:00+02:00'));
  });

  it('cap reached exactly at the limit', () => {
    const list = [ibu('2026-12-01T00:00:00Z', 'a'), ibu('2026-12-01T08:00:00Z', 'b'), ibu('2026-12-01T16:00:00Z', 'c')];
    const w = doseWindow(list, 'ibuprofen', DEFAULT_DRUG_RULES.ibuprofen, at('2026-12-01T23:00:00Z'));
    expect(w.capReached).toBe(true);
    expect(w.status).toBe('wait');
    expect(w.capClearsAt).toBe(at('2026-12-01T00:00:00Z') + DAY_MS);
  });

  it('allDoseWindows covers both drugs', () => {
    const w = allDoseWindows(meds, rules, at('2026-12-19T14:30:00+02:00'));
    expect(w.paracetamol.status).toBe('available');
    expect(w.paracetamol.dosesIn24h).toBe(0);
    expect(w.ibuprofen.drugType).toBe('ibuprofen');
  });
});

describe('intervals and counts', () => {
  it('computes interval from previous dose of the same drug', () => {
    const iv = intervalsFromPreviousSameDrug(meds);
    expect(iv.get('m01')).toBeNull();
    expect(iv.get('m04')).toBeNull(); // first paracetamol
    expect(iv.get('m02')).toBe(5 * HOUR_MS + 57 * 60_000);
    expect(iv.get('m05')).toBe(9 * HOUR_MS + 57 * 60_000); // 07:36 → 17:33
    expect(iv.get('m07')).toBe(17 * HOUR_MS + 24 * 60_000); // 12:28 → 05:52
  });
  it('time since any dose', () => {
    expect(msSinceAnyDose(meds, at('2026-12-18T23:44:00+02:00'))).toBe(30 * 60_000);
    expect(msSinceAnyDose([], 0)).toBeNull();
  });
  it('countByDrug on empty', () => {
    expect(countByDrug([])).toEqual({ ibuprofen: 0, paracetamol: 0 });
  });
});
