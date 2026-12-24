import type { CalendarType, Language } from './types';

/** Offset of a timezone at a given instant (local wall time minus UTC), in milliseconds. */
export function tzOffsetMs(date: Date, tz: string): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts: Record<string, string> = {};
  for (const part of dtf.formatToParts(date)) parts[part.type] = part.value;
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return asUtc - (date.getTime() - date.getMilliseconds());
}

/** Interprets a wall-clock date + time in the user's timezone and returns a UTC Date. */
export function zonedToUtc(dateKey: string, time: string, tz: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  let ts = Date.UTC(y, m - 1, d, hh || 0, mm || 0, 0);
  for (let i = 0; i < 2; i++) {
    ts = Date.UTC(y, m - 1, d, hh || 0, mm || 0, 0) - tzOffsetMs(new Date(ts), tz);
  }
  return new Date(ts);
}

/** Calendar date (YYYY-MM-DD) of an instant in the given timezone. */
export function dateKeyInTz(date: Date, tz: string): string {
  const dtf = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts: Record<string, string> = {};
  for (const part of dtf.formatToParts(date)) parts[part.type] = part.value;
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function todayKey(tz: string): string {
  return dateKeyInTz(new Date(), tz);
}

export function addDays(dateKey: string, n: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function dayStartUtc(dateKey: string, tz: string): Date {
  return zonedToUtc(dateKey, '00:00', tz);
}

export function dayEndUtc(dateKey: string, tz: string): Date {
  return dayStartUtc(addDays(dateKey, 1), tz);
}

export function startOfWeek(dateKey: string, lang: Language): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  const weekStart = lang === 'fa' ? 6 : 1; // Saturday for Persian, Monday for English
  const diff = (dow - weekStart + 7) % 7;
  return addDays(dateKey, -diff);
}

function keyFromUtc(dt: Date): string {
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

const jalaliMonthFormat = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', {
  timeZone: 'UTC',
  year: 'numeric',
  month: 'numeric',
});

/** Jalali year + month of a calendar date key (noon UTC avoids timezone drift). */
function jalaliYearMonth(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const parts = jalaliMonthFormat.formatToParts(new Date(Date.UTC(y, m - 1, d, 12)));
  const year = parts.find((part) => part.type === 'year')?.value ?? '';
  const month = parts.find((part) => part.type === 'month')?.value ?? '';
  return `${year}-${month}`;
}

/** First and last calendar date key of the month that contains dateKey, in the chosen calendar. */
export function monthBounds(dateKey: string, calendar: CalendarType): { start: string; end: string } {
  if (calendar === 'gregorian') {
    const [y, m] = dateKey.split('-').map(Number);
    return {
      start: keyFromUtc(new Date(Date.UTC(y, m - 1, 1))),
      end: keyFromUtc(new Date(Date.UTC(y, m, 0))),
    };
  }
  const target = jalaliYearMonth(dateKey);
  let start = dateKey;
  while (jalaliYearMonth(addDays(start, -1)) === target) start = addDays(start, -1);
  let end = dateKey;
  while (jalaliYearMonth(addDays(end, 1)) === target) end = addDays(end, 1);
  return { start, end };
}

interface FormatOpts {
  tz: string;
  calendar: CalendarType;
  lang: Language;
  withTime?: boolean;
}

function localeFor(lang: Language): string {
  return lang === 'fa' ? 'fa-IR' : 'en-US';
}

export function formatDate(value: Date | string, opts: FormatOpts): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '—';
  const options: Intl.DateTimeFormatOptions = {
    timeZone: opts.tz,
    calendar: opts.calendar === 'jalali' ? 'persian' : 'gregory',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  };
  if (opts.withTime) {
    options.hour = '2-digit';
    options.minute = '2-digit';
    options.hourCycle = 'h23';
  }
  return new Intl.DateTimeFormat(localeFor(opts.lang), options).format(date);
}

/** Formats a calendar date key (YYYY-MM-DD) without timezone drift. */
export function formatDateKey(dateKey: string, opts: Omit<FormatOpts, 'withTime'>): string {
  if (!dateKey) return '—';
  return formatDate(zonedToUtc(dateKey, '12:00', opts.tz), opts);
}

export function formatTime(value: Date | string, tz: string, lang: Language): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(localeFor(lang), {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date);
}

export function formatWeekday(dateKey: string, tz: string, lang: Language): string {
  const date = zonedToUtc(dateKey, '12:00', tz);
  return new Intl.DateTimeFormat(localeFor(lang), { timeZone: tz, weekday: 'short' }).format(date);
}

export function formatMinutes(totalSecondsOrMinutes: number, lang: Language, unit: 'minutes' | 'seconds' = 'minutes'): string {
  const minutes = unit === 'seconds' ? totalSecondsOrMinutes / 60 : totalSecondsOrMinutes;
  const rounded = Math.max(0, Math.round(minutes));
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  if (lang === 'fa') {
    const fa = (value: number) => new Intl.NumberFormat('fa-IR').format(value);
    if (h && m) return `${fa(h)} ساعت و ${fa(m)} دقیقه`;
    if (h) return `${fa(h)} ساعت`;
    return `${fa(m)} دقیقه`;
  }
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
}

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(sec).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatNumber(n: number, lang: Language): string {
  return new Intl.NumberFormat(localeFor(lang)).format(n);
}

/** Common IANA zones offered in settings; the list of all supported zones is appended at runtime. */
export const COMMON_TIMEZONES = [
  'Asia/Tehran',
  'UTC',
  'Asia/Dubai',
  'Asia/Istanbul',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Paris',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
];

export function allTimezones(): string[] {
  try {
    const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
    const zones = intl.supportedValuesOf?.('timeZone') ?? [];
    const merged = new Set([...COMMON_TIMEZONES, ...zones]);
    return Array.from(merged).sort();
  } catch {
    return COMMON_TIMEZONES;
  }
}

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}
