import { countByDrug } from '../medicationEngine';
import { demo, expected } from './fixtures';

describe('loadDemoSeed', () => {
  it('maps the demo episode with all entries', () => {
    const { episode, child, family } = demo;
    expect(family.name).toBe('משפחת חורי (דוגמה)');
    expect(child.name).toBe('אוריאן');
    expect(child.drugRules.ibuprofen).toMatchObject({ brandHe: 'נורופן', color: '#DC2626', minIntervalHours: 6, preferredIntervalHours: 8, maxDosesPer24h: 3 });
    expect(child.drugRules.paracetamol.maxDosesPer24h).toBe(4);
    expect(episode.readings).toHaveLength(expected.reading_count);
    expect(episode.medications).toHaveLength(expected.medication_count);
    expect(episode.events).toHaveLength(1);
    expect(episode.events[0].eventType).toBe('doctor_visit');
    expect(episode.readings[0]).toMatchObject({ temps: [38.9, 39.3], maxTemp: 39.3, note: 'תחילת חום', source: 'demo' });
    expect(episode.readings[1].note).toBeUndefined();
  });

  it('counts doses per drug', () => {
    expect(countByDrug(demo.episode.medications)).toEqual({
      ibuprofen: expected.ibuprofen_count,
      paracetamol: expected.paracetamol_count,
    });
  });
});
