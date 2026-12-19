import cases from '../../../data/whatsapp_parser_test_cases.json';
import {
  detectDrugs, filterRecent, parseWhatsApp, resolveItemDate, toEntries, toLocalIso,
} from '../whatsappParser';

type Snake = Record<string, unknown>;
const camel = (o: Snake) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k.replace(/_(\w)/g, (_, c: string) => c.toUpperCase()), v]));

describe('whatsapp_parser_test_cases.json', () => {
  for (const c of cases as { name: string; input: string; expected: { readings: Snake[]; medications: Snake[] } }[]) {
    it(c.name, () => {
      const r = parseWhatsApp(c.input);
      expect(r.readings).toHaveLength(c.expected.readings.length);
      expect(r.medications).toHaveLength(c.expected.medications.length);
      c.expected.readings.forEach((e, i) => expect(r.readings[i]).toMatchObject(camel(e)));
      c.expected.medications.forEach((e, i) => expect(r.medications[i]).toMatchObject(camel(e)));
    });
  }
});

describe('parseWhatsApp — details', () => {
  it('flags future / not-given talk for review instead of logging it', () => {
    const r = parseWhatsApp('12/17/26, 06:25 - Orhay: סבבה. נורופן שוב מותר רק אחרי 7 נתת ב 1');
    expect(r.review).toHaveLength(1);
    expect(r.review[0]).toMatchObject({ kind: 'medication', drugType: 'ibuprofen', reason: 'future_or_not_given', sender: 'Orhay' });
  });

  it.each([
    'אחכה עם הנורופן',
    'לא נתתי נובימול',
    'לתת נורופן?',
    'רציתי לתת אקמול',
    'כדאי לתת נורופן עכשיו',
  ])('review: %s', (text) => {
    const r = parseWhatsApp(text);
    expect(r.medications).toEqual([]);
    expect(r.review).toHaveLength(1);
  });

  it('keeps sender, date and year from export headers', () => {
    const r = parseWhatsApp('12/17/26, 01:00 - תאירילוש: 39.3\n40\nנורופן');
    expect(r.readings[0]).toMatchObject({ sender: 'תאירילוש', dateMd: '12/17', year: 2026, maxTemp: 40 });
  });

  it('reads Israeli dd/mm/yyyy exports', () => {
    const r = parseWhatsApp('17/12/2026, 13:55 - אבא: 37.2 37.9');
    expect(r.readings[0]).toMatchObject({ dateMd: '12/17', year: 2026, time: '13:55', temps: [37.2, 37.9], maxTemp: 37.9 });
  });

  it('handles AM/PM exports and bidi marks', () => {
    const r = parseWhatsApp('\u200e12/17/26, 1:05\u202fPM - Mom: 38.6');
    expect(r.readings[0]).toMatchObject({ time: '13:05', sender: 'Mom', temps: [38.6] });
  });

  it('splits multiple messages in an export', () => {
    const text = [
      '12/18/26, 09:28 - אמא: 39',
      '38.9',
      'קמה עם חיוך',
      '12/18/26, 09:37 - אבא: נתתי נורופן 7.5 מל',
      '12/18/26, 10:17 - אמא: 37.6 ו-37.2',
    ].join('\n');
    const r = parseWhatsApp(text);
    expect(r.readings.map((x) => x.temps)).toEqual([[39, 38.9], [37.6, 37.2]]);
    expect(r.readings[0].note).toBe('קמה עם חיוך');
    expect(r.medications).toEqual([expect.objectContaining({ time: '09:37', drugType: 'ibuprofen', doseMl: 7.5 })]);
  });

  it('detects both drugs in one message without assigning an ambiguous dose', () => {
    const r = parseWhatsApp('נתנו נורופן ואקמול 5 מ"ל');
    expect(r.medications.map((m) => m.drugType)).toEqual(['ibuprofen', 'paracetamol']);
    expect(r.medications.every((m) => m.doseMl === undefined)).toBe(true);
  });

  it.each([
    ['37.5%', 0], ['40 דקות', 0], ['38 שקל', 0], ['₪39', 0], ['קנינו 36 חבילות', 0],
    ['יש לה 39 חום', 1], ['39°', 1], ['38,7', 1], ['43.0', 0], ['34.9', 0], ['38.50', 1],
  ])('temperature filter: %s → %i readings', (text, count) => {
    expect(parseWhatsApp(text as string).readings).toHaveLength(count as number);
  });

  it('accepts dose unit variants', () => {
    expect(parseWhatsApp('נובימול 7.5 מ״ל').medications[0].doseMl).toBe(7.5);
    expect(parseWhatsApp('nurofen 5ml').medications[0].doseMl).toBe(5);
  });

  it('does not treat dates as numbers', () => {
    expect(parseWhatsApp('ביקור ב-17.12.2026').readings).toEqual([]);
  });

  it('returns empty for empty input', () => {
    expect(parseWhatsApp('')).toEqual({ readings: [], medications: [], review: [] });
  });

  it('detectDrugs knows all synonyms', () => {
    for (const w of ['נורופן', 'נירופן', 'נורפן', 'נרופן', 'אדוויל', 'איבופן', 'איבופרופן', 'Nurofen', 'ADVIL'])
      expect(detectDrugs(w)).toEqual(['ibuprofen']);
    for (const w of ['נובימול', 'נובימ', 'אקמולי', 'אקמול', 'דקסמול', 'פראצטמול', 'novimol', 'Acamol'])
      expect(detectDrugs(w)).toEqual(['paracetamol']);
    expect(detectDrugs('מים')).toEqual([]);
  });
});

describe('time resolution', () => {
  const now = new Date('2026-12-19T15:00:00+02:00');
  const base = { raw: '', messageIndex: 0 };

  it('full date + year', () => {
    expect(toLocalIso(resolveItemDate({ ...base, time: '01:00', dateMd: '12/17', year: 2026 }, now))).toBe('2026-12-17T01:00:00+02:00');
  });
  it('MM/DD without year picks a non-future year', () => {
    expect(resolveItemDate({ ...base, time: '14:18', dateMd: '12/19' }, now).getFullYear()).toBe(2026);
    expect(resolveItemDate({ ...base, time: '10:00', dateMd: '12/25' }, now).getFullYear()).toBe(2025);
  });
  it('time only → today, or yesterday if in the future', () => {
    expect(toLocalIso(resolveItemDate({ ...base, time: '14:00' }, now))).toBe('2026-12-19T14:00:00+02:00');
    expect(toLocalIso(resolveItemDate({ ...base, time: '21:30' }, now))).toBe('2026-12-18T21:30:00+02:00');
  });
  it('now / no time → now', () => {
    expect(resolveItemDate({ ...base, isNow: true }, now).getTime()).toBe(now.getTime());
  });

  it('filterRecent keeps only the last N days', () => {
    const r = parseWhatsApp('12/10/26, 10:00 - a: 39.0\n12/18/26, 10:00 - a: 38.0');
    const kept = filterRecent(r, now, 3);
    expect(kept.readings.map((x) => x.dateMd)).toEqual(['12/18']);
  });

  it('toEntries builds domain entries with ISO timestamps and brand names', () => {
    let i = 0;
    const r = parseWhatsApp('18:10 39.1 אקמולי 5 מל');
    const e = toEntries(r, { now, source: 'whatsapp_paste', newId: () => `id${++i}` });
    expect(e.readings[0]).toMatchObject({ id: 'id1', timestamp: '2026-12-18T18:10:00+02:00', temps: [39.1], maxTemp: 39.1, source: 'whatsapp_paste' });
    expect(e.medications[0]).toMatchObject({ drugType: 'paracetamol', brandHe: 'נובימול', doseMl: 5 });
  });
});
