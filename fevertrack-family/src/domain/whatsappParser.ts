import { maxOf, round } from './feverAnalytics';
import {
  DEFAULT_DRUG_RULES,
  MAX_VALID_TEMP,
  MIN_VALID_TEMP,
  type DrugRules,
  type DrugType,
  type EntrySource,
  type Medication,
  type Reading,
} from './types';

/**
 * Deterministic WhatsApp / free-text parser (Hebrew + English).
 *
 * Supported inputs:
 *  - WhatsApp export:  "12/17/26, 01:00 - Name: ..."  or  "17/12/2026, 01:00 - Name: ..."
 *  - Copied messages:  "[12/19, 14:18] Name: ..."
 *  - Free text:        "ב 17:50", "21.30", "עכשיו", "18:10 39.1 אקמולי 5 מל"
 *
 * Anything that looks like planning, a question, or "not given" is never logged as a dose;
 * it is returned in `review` (needs_review) instead.
 */

// ---------- Public types ----------

export interface ParsedItemBase {
  sender?: string;
  /** "HH:MM" (24h) if known. */
  time?: string;
  /** "MM/DD" if known. */
  dateMd?: string;
  year?: number;
  /** Explicit "now" (עכשיו) with no other time reference. */
  isNow?: boolean;
  /** Original text of the message this item came from. */
  raw: string;
  messageIndex: number;
}

export interface ParsedReading extends ParsedItemBase {
  temps: number[];
  maxTemp: number;
  note?: string;
}

export interface ParsedMedication extends ParsedItemBase {
  drugType: DrugType;
  doseMl?: number;
}

export type ReviewReason = 'future_or_not_given' | 'question';

export interface ReviewItem extends ParsedItemBase {
  kind: 'medication';
  drugType: DrugType;
  doseMl?: number;
  reason: ReviewReason;
}

export interface ParseResult {
  readings: ParsedReading[];
  medications: ParsedMedication[];
  review: ReviewItem[];
}

export type DateOrder = 'auto' | 'MDY' | 'DMY';

export interface ParseOptions {
  /** How to read "a/b/yy" headers. `auto` infers from all headers in the text. */
  dateOrder?: DateOrder;
}

// ---------- Vocabulary ----------

export const DRUG_SYNONYMS: Record<DrugType, readonly string[]> = {
  ibuprofen: [
    'נורופן', 'נירופן', 'נורפן', 'נרופן', 'אדוויל', 'אדויל', 'איבופן', 'איבופרופן',
    'nurofen', 'advil', 'ibuprofen',
  ],
  paracetamol: [
    'נובימול', 'נובימ', 'אקמולי', 'אקמול', 'דקסמול', 'פראצטמול', 'פרצטמול',
    'novimol', 'acamol', 'paracetamol', 'tylenol', 'acetaminophen',
  ],
};

const REVIEW_PATTERNS: readonly RegExp[] = [
  /מותר\s*(?:רק\s*)?(?:אחרי|מ-?\s?\d)/,
  /(?:^|[\s,.])(?:א|נ|ל)חכ(?:ה|ות)/,
  /מחכים/,
  /לא\s+(?:נתתי|נתנו|נתת|נתן|נתנה|לתת|ניתן|קיבל|קיבלה|קיבלו)/,
  /(?:רציתי|כדאי|אפשר|צריך|צריכה|נרצה|רוצה|רוצים|אולי)\s+(?:ל)?(?:תת|לתת)/,
  /לתת\s*\?/,
  /(?:^|\s)(?:ניתן|נותן|נותנת)\s+(?:אחר\s*כך|בעוד)/,
  /\b(?:should|will give|not given|didn'?t give|wait(?:ing)? for|can i give|later)\b/i,
];

const NOW_RE = /עכשיו|כרגע|\bnow\b/i;
const DOSE_UNIT_RE = /^(?:מ["״'׳]?ל(?![א-ת])|מיל(?:״|")?ל(?![א-ת])|סמ["״']?ק|ml\b|cc\b)/i;
const BLACKLIST_AFTER_RE =
  /^(?:%|אחוז|שקיות|שקית|חבילות|חבילה|שקל|ש["״']?ח|₪|דקות|דק['׳]?(?![א-ת])|שעות|שעה|יחידות|ילדים|אנשים|גרם|ק["״]?ג|קילו|ס["״]?מ|מטר|קמ|ימים|יום|שנים|שנה|items?\b|bags?\b|min(?:utes)?\b|nis\b|\$|€)/i;
const TEMP_CONTEXT_RE = /חום|מעלות|°|טמפ|temp/i;

// ---------- Headers ----------

const BIDI_RE = /[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
const AMPM = String.raw`(?:[\s\u202f\u00a0]*([AaPp])\.?\s?[Mm]\.?)?`;
const EXPORT_RE = new RegExp(
  String.raw`^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::\d{2})?` +
    AMPM +
    String.raw`\s*[-–]\s+(.*)$`,
);
const BRACKET_RE = new RegExp(
  String.raw`^\[(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2,4}))?,?\s*(\d{1,2}):(\d{2})(?::\d{2})?` +
    AMPM +
    String.raw`\]\s*(.*)$`,
);
const SENDER_RE = /^([^:\n]{1,40}?):\s(.*)$|^([^:\n]{1,40}?):$/;

interface RawHeader {
  a: number;
  b: number;
  year?: number;
  yearDigits: number;
  hh: number;
  mm: number;
  rest: string;
}

function matchHeader(line: string): RawHeader | null {
  const m = EXPORT_RE.exec(line) ?? BRACKET_RE.exec(line);
  if (!m) return null;
  const [, a, b, y, h, min, ampm, rest] = m;
  let hh = Number(h);
  if (ampm) {
    const pm = ampm.toLowerCase() === 'p';
    if (pm && hh < 12) hh += 12;
    if (!pm && hh === 12) hh = 0;
  }
  const yearNum = y ? Number(y) : undefined;
  return {
    a: Number(a),
    b: Number(b),
    year: yearNum == null ? undefined : yearNum < 100 ? 2000 + yearNum : yearNum,
    yearDigits: y ? y.length : 0,
    hh,
    mm: Number(min),
    rest: rest ?? '',
  };
}

function inferDateOrder(headers: RawHeader[]): 'MDY' | 'DMY' {
  if (headers.some((h) => h.a > 12)) return 'DMY';
  if (headers.some((h) => h.b > 12)) return 'MDY';
  // Israeli exports usually use dd/mm/yyyy; US-style exports use m/d/yy.
  if (headers.some((h) => h.yearDigits === 4)) return 'DMY';
  return 'MDY';
}

// ---------- Messages ----------

interface Message {
  index: number;
  sender?: string;
  month?: number;
  day?: number;
  year?: number;
  time?: string;
  lines: string[];
  raw: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

function splitMessages(text: string, order: DateOrder): Message[] {
  const lines = text.replace(BIDI_RE, '').replace(/\r\n?/g, '\n').split('\n');
  const headers = lines.map(matchHeader);
  const resolvedOrder =
    order === 'auto' ? inferDateOrder(headers.filter((h): h is RawHeader => h !== null)) : order;

  const messages: Message[] = [];
  let current: Message | null = null;
  const rawLines: string[][] = [];

  lines.forEach((line, i) => {
    const h = headers[i];
    if (h) {
      const [month, day] = resolvedOrder === 'MDY' ? [h.a, h.b] : [h.b, h.a];
      const sm = SENDER_RE.exec(h.rest);
      const sender = sm ? (sm[1] ?? sm[3])?.trim() : undefined;
      const body = sm ? (sm[2] ?? '') : h.rest;
      current = {
        index: messages.length,
        sender,
        month,
        day,
        year: h.year,
        time: `${pad(h.hh)}:${pad(h.mm)}`,
        lines: [body],
        raw: '',
      };
      messages.push(current);
      rawLines.push([line]);
    } else {
      if (!current) {
        current = { index: messages.length, lines: [], raw: '' };
        messages.push(current);
        rawLines.push([]);
      }
      current.lines.push(line);
      rawLines[rawLines.length - 1].push(line);
    }
  });
  messages.forEach((m, i) => (m.raw = rawLines[i].join('\n').trim()));
  return messages;
}

// ---------- Line analysis ----------

interface LineInfo {
  times: string[];
  temps: number[];
  doses: number[];
  hasNow: boolean;
  drugs: DrugType[];
}

export function detectDrugs(text: string): DrugType[] {
  const lower = text.toLowerCase();
  return (Object.keys(DRUG_SYNONYMS) as DrugType[]).filter((d) =>
    DRUG_SYNONYMS[d].some((s) => lower.includes(s)),
  );
}

function isValidTemp(v: number): boolean {
  return v >= MIN_VALID_TEMP && v <= MAX_VALID_TEMP;
}

function analyzeLine(line: string): LineInfo {
  const info: LineInfo = { times: [], temps: [], doses: [], hasNow: NOW_RE.test(line), drugs: [] };
  const numRe = /\d+(?:[.,:]\d+)?/g;
  const bare = line.replace(/[\s°cC׳'"״]/g, '');
  for (let m = numRe.exec(line); m; m = numRe.exec(line)) {
    const tok = m[0];
    const start = m.index;
    const end = start + tok.length;
    const prev = line[start - 1] ?? '';
    const next = line[end] ?? '';
    // Part of a date like 17/12 or 17.12.2026.
    if (/[\/]/.test(prev) || /[\/]/.test(next)) continue;
    if (/[.\-]/.test(next) && /\d/.test(line[end + 1] ?? '')) continue;
    if (/[.\-]/.test(prev) && /\d/.test(line[start - 2] ?? '')) continue;

    if (tok.includes(':')) {
      const [h, mi] = tok.split(':').map(Number);
      if (h <= 23 && mi <= 59 && tok.split(':')[1].length === 2) info.times.push(`${pad(h)}:${pad(mi)}`);
      continue;
    }

    const after = line.slice(end).trimStart();
    const value = Number(tok.replace(',', '.'));
    if (DOSE_UNIT_RE.test(after)) {
      if (value > 0 && value <= 100) info.doses.push(value);
      continue;
    }
    if (BLACKLIST_AFTER_RE.test(after) || /[₪$€]\s*$/.test(line.slice(0, start))) continue;

    const sep = tok.match(/[.,]/);
    if (sep) {
      const [intPart, frac] = tok.split(/[.,]/);
      const h = Number(intPart);
      const mi = Number(frac);
      if (frac.length === 2 && h <= 23 && mi <= 59) {
        info.times.push(`${pad(h)}:${pad(mi)}`);
        continue;
      }
      if (isValidTemp(value)) info.temps.push(round(value, 1));
      continue;
    }

    // Integers count as temperatures only when they stand alone or sit in a fever context.
    if (isValidTemp(value) && (bare === tok || TEMP_CONTEXT_RE.test(line))) {
      info.temps.push(value);
    }
  }
  info.drugs = detectDrugs(line);
  return info;
}

// ---------- Segments ----------

interface Segment {
  time?: string;
  isNow?: boolean;
  temps: number[];
  doses: number[];
  drugs: DrugType[];
  text: string[];
}

const NOTE_STOPWORDS = new Set([
  'ב', 'ו', 'ל', 'ועכשיו', 'עכשיו', 'כרגע', 'נותנים', 'נתנו', 'נתתי', 'נתן', 'נתנה', 'קיבלה', 'קיבל',
  'חום', 'מעלות', 'מל', 'מ"ל', 'מ״ל', 'ml', 'בשעה', 'ו-', 'now',
]);

function buildNote(lines: string[]): string | undefined {
  const allSyn = Object.values(DRUG_SYNONYMS).flat();
  const words = lines
    .join(' ')
    .replace(/\d+(?:[.,:]\d+)?/g, ' ')
    .replace(/[°()[\],.:;!?\-–]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .filter((w) => !NOTE_STOPWORDS.has(w.toLowerCase()))
    .filter((w) => !allSyn.some((s) => w.toLowerCase().includes(s)));
  const note = words.join(' ').trim();
  return note.length >= 2 ? note : undefined;
}

function segmentMessage(msg: Message): Segment[] {
  const segments: Segment[] = [];
  const fresh = (): Segment => ({ time: msg.time, temps: [], doses: [], drugs: [], text: [] });
  let seg = fresh();
  let explicitTime = false;

  for (const rawLine of msg.lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const info = analyzeLine(line);
    const marksTime = info.times.length > 0 || info.hasNow;
    const hasContent = seg.temps.length > 0 || seg.drugs.length > 0;
    if (marksTime && (hasContent || explicitTime)) {
      segments.push(seg);
      seg = fresh();
      explicitTime = false;
    }
    if (info.times.length) {
      seg.time = info.times[0];
      seg.isNow = undefined;
      explicitTime = true;
    } else if (info.hasNow) {
      seg.time = msg.time; // "now" inside a dated message = the message time
      seg.isNow = msg.time ? undefined : true;
      explicitTime = true;
    }
    seg.temps.push(...info.temps);
    seg.doses.push(...info.doses);
    for (const d of info.drugs) if (!seg.drugs.includes(d)) seg.drugs.push(d);
    seg.text.push(line);
  }
  segments.push(seg);
  return segments.filter((s) => s.temps.length || s.drugs.length);
}

function reviewReason(text: string): ReviewReason | null {
  if (REVIEW_PATTERNS.some((re) => re.test(text))) return 'future_or_not_given';
  if (text.includes('?')) return 'question';
  return null;
}

// ---------- Main entry ----------

export function parseWhatsApp(text: string, options: ParseOptions = {}): ParseResult {
  const result: ParseResult = { readings: [], medications: [], review: [] };
  const messages = splitMessages(text, options.dateOrder ?? 'auto');

  for (const msg of messages) {
    const base = {
      sender: msg.sender,
      dateMd: msg.month && msg.day ? `${pad(msg.month)}/${pad(msg.day)}` : undefined,
      year: msg.year,
      raw: msg.raw,
      messageIndex: msg.index,
    };
    for (const seg of segmentMessage(msg)) {
      const timing = { time: seg.time, isNow: seg.isNow };
      const segText = seg.text.join('\n');
      if (seg.temps.length) {
        result.readings.push(
          clean({
            ...base,
            ...timing,
            temps: seg.temps,
            maxTemp: maxOf(seg.temps),
            note: seg.drugs.length ? undefined : buildNote(seg.text),
          }),
        );
      }
      const reason = seg.drugs.length ? reviewReason(segText) : null;
      seg.drugs.forEach((drugType) => {
        // A dose amount is only attributed when there is exactly one drug in the segment.
        const doseMl = seg.drugs.length === 1 && seg.doses.length ? seg.doses[0] : undefined;
        const item = clean({ ...base, ...timing, drugType, doseMl });
        if (reason) result.review.push({ ...item, kind: 'medication', reason });
        else result.medications.push(item);
      });
    }
  }
  return result;
}

function clean<T extends object>(obj: T): T {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;
}

// ---------- Time resolution ----------

const FUTURE_TOLERANCE_MS = 10 * 60_000;

/**
 * Resolve a parsed item to a concrete local Date, relative to `now`:
 *  - full date + time  → that moment
 *  - MM/DD + time, no year → that date in the year that is not in the future
 *  - time only → today, or yesterday if that would be in the future
 *  - "now" / nothing → now
 */
export function resolveItemDate(item: ParsedItemBase, now: Date): Date {
  if (!item.time) return new Date(now.getTime());
  const [hh, mm] = item.time.split(':').map(Number);
  if (item.dateMd) {
    const [month, day] = item.dateMd.split('/').map(Number);
    if (item.year) return new Date(item.year, month - 1, day, hh, mm);
    const d = new Date(now.getFullYear(), month - 1, day, hh, mm);
    if (d.getTime() > now.getTime() + FUTURE_TOLERANCE_MS) d.setFullYear(d.getFullYear() - 1);
    return d;
  }
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm);
  if (d.getTime() > now.getTime() + FUTURE_TOLERANCE_MS) d.setDate(d.getDate() - 1);
  return d;
}

/** ISO-8601 with the local offset, e.g. 2026-12-17T01:00:00+02:00. */
export function toLocalIso(d: Date): string {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const abs = Math.abs(off);
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` +
    `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  );
}

/** Keep only items from the last `days` days (used for long .txt chat exports). */
export function filterRecent(result: ParseResult, now: Date, days: number): ParseResult {
  const cutoff = now.getTime() - days * 86_400_000;
  const keep = <T extends ParsedItemBase>(xs: T[]) =>
    xs.filter((x) => resolveItemDate(x, now).getTime() >= cutoff);
  return {
    readings: keep(result.readings),
    medications: keep(result.medications),
    review: keep(result.review),
  };
}

export interface ToEntriesOptions {
  now: Date;
  source: EntrySource;
  newId: () => string;
  drugRules?: DrugRules;
  createdBy?: string;
}

/** Convert confident parse results into domain entries (review items are not included). */
export function toEntries(
  result: ParseResult,
  opts: ToEntriesOptions,
): { readings: Reading[]; medications: Medication[] } {
  const rules = opts.drugRules ?? DEFAULT_DRUG_RULES;
  return {
    readings: result.readings.map((r) => ({
      id: opts.newId(),
      timestamp: toLocalIso(resolveItemDate(r, opts.now)),
      temps: r.temps,
      maxTemp: r.maxTemp,
      note: r.note,
      source: opts.source,
      rawMessage: r.raw,
      createdBy: opts.createdBy ?? r.sender,
    })),
    medications: result.medications.map((m) => ({
      id: opts.newId(),
      timestamp: toLocalIso(resolveItemDate(m, opts.now)),
      drugType: m.drugType,
      brandHe: rules[m.drugType].brandHe,
      doseMl: m.doseMl ?? null,
      source: opts.source,
      rawMessage: m.raw,
      createdBy: opts.createdBy ?? m.sender,
    })),
  };
}
