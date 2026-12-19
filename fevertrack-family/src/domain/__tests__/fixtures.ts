import seedJson from '../../../data/demo_seed_orian.json';
import { loadDemoSeed, type DemoSeed } from '../seed';
import type { Reading } from '../types';

export const seed = seedJson as unknown as DemoSeed;
export const demo = loadDemoSeed(seed);
export const expected = seed.demo_episode.expected_analytics_for_tests;

let n = 0;
export function reading(timestamp: string, ...temps: number[]): Reading {
  return { id: `t${++n}`, timestamp, temps, maxTemp: Math.max(...temps) };
}
export const at = (iso: string) => Date.parse(iso);
