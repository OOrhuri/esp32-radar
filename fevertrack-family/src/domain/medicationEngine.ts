import { DAY_MS, HOUR_MS, sortByTime, toMs } from './feverAnalytics';
import type { DrugRule, DrugRules, DrugType, Medication } from './types';

/**
 * Timing helpers only. This module never recommends a dose; it reports how much time
 * has passed relative to the intervals the family configured.
 */

export function dosesOf(meds: readonly Medication[], drugType: DrugType): Medication[] {
  return sortByTime(meds.filter((m) => m.drugType === drugType));
}

/** Most recent dose of the drug at or before `now` (future-dated entries are ignored). */
export function lastDose(
  meds: readonly Medication[],
  drugType: DrugType,
  now: number = Infinity,
): Medication | null {
  const past = dosesOf(meds, drugType).filter((m) => toMs(m.timestamp) <= now);
  return past.length ? past[past.length - 1] : null;
}

/** Doses within the rolling window (now − 24h, now], oldest first. */
export function dosesInRolling24h(
  meds: readonly Medication[],
  drugType: DrugType,
  now: number,
): Medication[] {
  return dosesOf(meds, drugType).filter((m) => {
    const t = toMs(m.timestamp);
    return t > now - DAY_MS && t <= now;
  });
}

export type DoseStatus = 'available' | 'past_min' | 'wait';

export const DOSE_STATUS_LABEL_HE: Record<DoseStatus, string> = {
  available: 'זמין עכשיו',
  past_min: 'עבר מינימום',
  wait: 'להמתין',
};

export interface DoseWindow {
  drugType: DrugType;
  lastDoseAt: number | null;
  elapsedMs: number | null;
  /** lastDose + min interval. */
  minAvailableAt: number | null;
  /** lastDose + preferred interval. */
  preferredAt: number | null;
  msUntilMin: number;
  msUntilPreferred: number;
  dosesIn24h: number;
  maxDosesPer24h: number;
  capReached: boolean;
  /** Oldest dose still inside the rolling window. */
  oldestInWindowAt: number | null;
  /** When that oldest dose leaves the 24h window. */
  oldestExitsAt: number | null;
  /** When enough doses have left the window to be below the cap again (null if not at cap). */
  capClearsAt: number | null;
  /** Earliest time both the min interval and the 24h cap are satisfied. */
  nextAllowedAt: number;
  status: DoseStatus;
}

/**
 * Status rules:
 *  - `wait`       – min interval not reached, or the rolling-24h cap is reached.
 *  - `past_min`   – min interval passed but the preferred interval not yet.
 *  - `available`  – preferred interval passed (or never given) and under the cap.
 */
export function doseWindow(
  meds: readonly Medication[],
  drugType: DrugType,
  rule: DrugRule,
  now: number,
): DoseWindow {
  const last = lastDose(meds, drugType, now);
  const lastDoseAt = last ? toMs(last.timestamp) : null;
  const minAvailableAt = lastDoseAt == null ? null : lastDoseAt + rule.minIntervalHours * HOUR_MS;
  const preferredAt =
    lastDoseAt == null ? null : lastDoseAt + rule.preferredIntervalHours * HOUR_MS;

  const window = dosesInRolling24h(meds, drugType, now);
  const dosesIn24h = window.length;
  const capReached = dosesIn24h >= rule.maxDosesPer24h;
  const oldestInWindowAt = window.length ? toMs(window[0].timestamp) : null;
  const oldestExitsAt = oldestInWindowAt == null ? null : oldestInWindowAt + DAY_MS;
  // To fall below the cap, (count − cap + 1) of the oldest doses must leave the window.
  const capClearsAt = capReached
    ? toMs(window[dosesIn24h - rule.maxDosesPer24h].timestamp) + DAY_MS
    : null;

  const nextAllowedAt = Math.max(now, minAvailableAt ?? now, capClearsAt ?? now);

  let status: DoseStatus;
  if (capReached || (minAvailableAt != null && now < minAvailableAt)) status = 'wait';
  else if (preferredAt != null && now < preferredAt) status = 'past_min';
  else status = 'available';

  return {
    drugType,
    lastDoseAt,
    elapsedMs: lastDoseAt == null ? null : now - lastDoseAt,
    minAvailableAt,
    preferredAt,
    msUntilMin: minAvailableAt == null ? 0 : Math.max(0, minAvailableAt - now),
    msUntilPreferred: preferredAt == null ? 0 : Math.max(0, preferredAt - now),
    dosesIn24h,
    maxDosesPer24h: rule.maxDosesPer24h,
    capReached,
    oldestInWindowAt,
    oldestExitsAt,
    capClearsAt,
    nextAllowedAt,
    status,
  };
}

export function allDoseWindows(
  meds: readonly Medication[],
  rules: DrugRules,
  now: number,
): Record<DrugType, DoseWindow> {
  return {
    ibuprofen: doseWindow(meds, 'ibuprofen', rules.ibuprofen, now),
    paracetamol: doseWindow(meds, 'paracetamol', rules.paracetamol, now),
  };
}

/** Time since the most recent dose of any drug. */
export function msSinceAnyDose(meds: readonly Medication[], now: number): number | null {
  const past = sortByTime(meds).filter((m) => toMs(m.timestamp) <= now);
  return past.length ? now - toMs(past[past.length - 1].timestamp) : null;
}

/** For each medication id: ms since the previous dose of the same drug (null for the first). */
export function intervalsFromPreviousSameDrug(
  meds: readonly Medication[],
): Map<string, number | null> {
  const result = new Map<string, number | null>();
  const lastByDrug = new Map<DrugType, number>();
  for (const m of sortByTime(meds)) {
    const t = toMs(m.timestamp);
    const prev = lastByDrug.get(m.drugType);
    result.set(m.id, prev == null ? null : t - prev);
    lastByDrug.set(m.drugType, t);
  }
  return result;
}

export function countByDrug(meds: readonly Medication[]): Record<DrugType, number> {
  return {
    ibuprofen: meds.filter((m) => m.drugType === 'ibuprofen').length,
    paracetamol: meds.filter((m) => m.drugType === 'paracetamol').length,
  };
}

export function totalDosesIn24h(meds: readonly Medication[], now: number): number {
  return meds.filter((m) => {
    const t = toMs(m.timestamp);
    return t > now - DAY_MS && t <= now;
  }).length;
}
