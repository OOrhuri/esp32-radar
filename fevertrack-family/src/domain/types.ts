// Pure domain types. No React / DOM / Supabase imports allowed in src/domain.

/** ISO-8601 timestamp with offset, e.g. "2026-12-17T01:00:00+02:00". */
export type IsoTime = string;

export type DrugType = 'ibuprofen' | 'paracetamol';
export const DRUG_TYPES: readonly DrugType[] = ['ibuprofen', 'paracetamol'] as const;

export type EntrySource =
  | 'manual'
  | 'whatsapp_paste'
  | 'whatsapp_share'
  | 'whatsapp_bot'
  | 'android_auto'
  | 'demo';

export interface DrugRule {
  brandHe: string;
  color: string;
  minIntervalHours: number;
  preferredIntervalHours: number;
  maxDosesPer24h: number;
  /** Optional default dose in ml, as entered by the family (never a recommendation). */
  defaultDoseMl?: number | null;
}

export type DrugRules = Record<DrugType, DrugRule>;

export const DEFAULT_DRUG_RULES: DrugRules = {
  ibuprofen: {
    brandHe: 'נורופן',
    color: '#DC2626',
    minIntervalHours: 6,
    preferredIntervalHours: 8,
    maxDosesPer24h: 3,
  },
  paracetamol: {
    brandHe: 'נובימול',
    color: '#0284C7',
    minIntervalHours: 6,
    preferredIntervalHours: 8,
    maxDosesPer24h: 4,
  },
};

export const FEVER_THRESHOLD = 38.0;
export const HIGH_FEVER_THRESHOLD = 39.0;
export const MIN_VALID_TEMP = 35.0;
export const MAX_VALID_TEMP = 42.5;

interface EntryBase {
  id: string;
  timestamp: IsoTime;
  note?: string;
  source?: EntrySource;
  rawMessage?: string;
  needsReview?: boolean;
  createdBy?: string;
}

export interface Reading extends EntryBase {
  /** One or more measurements taken together (e.g. double reading). */
  temps: number[];
  /** Highest of `temps`; this is the value plotted and analysed. */
  maxTemp: number;
}

export interface Medication extends EntryBase {
  drugType: DrugType;
  brandHe: string;
  doseMl: number | null;
}

export type EventType = 'doctor_visit' | 'shower' | 'vomit' | 'other';

export interface EpisodeEvent extends EntryBase {
  eventType: EventType;
  title: string;
}

export interface Episode {
  id: string;
  familyId: string;
  childId: string;
  title: string;
  startedAt: IsoTime;
  endedAt: IsoTime | null;
  status: 'active' | 'archived';
  readings: Reading[];
  medications: Medication[];
  events: EpisodeEvent[];
}

export interface Child {
  id: string;
  familyId: string;
  name: string;
  weightKg: number | null;
  drugRules: DrugRules;
}

export interface Family {
  id: string;
  name: string;
  joinCode: string;
}
