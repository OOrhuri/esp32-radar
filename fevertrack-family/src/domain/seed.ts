import { maxOf } from './feverAnalytics';
import type {
  Child,
  DrugRule,
  DrugRules,
  DrugType,
  Episode,
  EventType,
  Family,
} from './types';

/** Snake-case shapes of data/demo_seed_orian.json. */
interface SeedDrugRule {
  brand_he: string;
  color: string;
  min_interval_hours: number;
  preferred_interval_hours: number;
  max_doses_per_24h: number;
}

export interface DemoSeed {
  schema_version: string;
  demo_episode: {
    family_name: string;
    child: { name: string; weight_kg: number | null; birth_year: number | null };
    episode: {
      title: string;
      started_at: string;
      status: 'active' | 'archived';
      drug_rules: Record<DrugType, SeedDrugRule>;
    };
    readings: { id: string; timestamp: string; temps: number[]; max_temp: number; note: string }[];
    medications: {
      id: string;
      timestamp: string;
      drug_type: DrugType;
      brand_he: string;
      dose_ml: number | null;
    }[];
    events: { id: string; timestamp: string; event_type: string; title: string; note?: string }[];
    expected_analytics_for_tests: Record<string, number>;
  };
}

export function drugRuleFromSnake(r: SeedDrugRule): DrugRule {
  return {
    brandHe: r.brand_he,
    color: r.color,
    minIntervalHours: r.min_interval_hours,
    preferredIntervalHours: r.preferred_interval_hours,
    maxDosesPer24h: r.max_doses_per_24h,
  };
}

const EVENT_TYPES: readonly EventType[] = ['doctor_visit', 'shower', 'vomit', 'other'];

export const DEMO_IDS = {
  family: 'demo-family',
  child: 'demo-child-orian',
  episode: 'demo-episode-flu-2026-12',
} as const;

export function loadDemoSeed(seed: DemoSeed): { family: Family; child: Child; episode: Episode } {
  const d = seed.demo_episode;
  const drugRules: DrugRules = {
    ibuprofen: drugRuleFromSnake(d.episode.drug_rules.ibuprofen),
    paracetamol: drugRuleFromSnake(d.episode.drug_rules.paracetamol),
  };
  const family: Family = { id: DEMO_IDS.family, name: d.family_name, joinCode: 'DEMO00' };
  const child: Child = {
    id: DEMO_IDS.child,
    familyId: family.id,
    name: d.child.name,
    weightKg: d.child.weight_kg,
    drugRules,
  };
  const episode: Episode = {
    id: DEMO_IDS.episode,
    familyId: family.id,
    childId: child.id,
    title: d.episode.title,
    startedAt: d.episode.started_at,
    endedAt: null,
    status: d.episode.status,
    readings: d.readings.map((r) => ({
      id: r.id,
      timestamp: r.timestamp,
      temps: r.temps,
      maxTemp: r.max_temp ?? maxOf(r.temps),
      note: r.note || undefined,
      source: 'demo',
    })),
    medications: d.medications.map((m) => ({
      id: m.id,
      timestamp: m.timestamp,
      drugType: m.drug_type,
      brandHe: m.brand_he,
      doseMl: m.dose_ml,
      source: 'demo',
    })),
    events: d.events.map((e) => ({
      id: e.id,
      timestamp: e.timestamp,
      eventType: (EVENT_TYPES as readonly string[]).includes(e.event_type)
        ? (e.event_type as EventType)
        : 'other',
      title: e.title,
      note: e.note,
      source: 'demo',
    })),
  };
  return { family, child, episode };
}
