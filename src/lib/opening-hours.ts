/**
 * A vendor's opening hours, as entered, turned into something readable.
 *
 * `VendorSettings.openingHours` is stored in schema.org's format because the
 * structured data the storefront emits needs it that way — `'Mo-Th 11:00-22:00'`.
 * That is not a thing to show a diner, so this converts it.
 *
 * Pure, and deliberately so: it is used by a Server Component rendering the
 * storefront and by the contact page, and both must agree.
 *
 * **It never invents a time.** A vendor who has entered nothing gets an empty
 * result and the calling page renders no hours at all. The contact page used to
 * ship a hardcoded 11:00–21:00 table for every restaurant on the platform,
 * which is worse than silence: a diner turning up at 20:00 on the strength of
 * it has been told something false by the restaurant's own website.
 *
 * No "open now" is derived anywhere. `Vendor` carries no timezone, so the only
 * honest answer would be computed in the reader's, which for a delivery
 * restaurant is frequently the wrong one.
 */

/** Days in display order, Monday first. */
const DAYS = [
  { token: 'Mo', label: 'Monday', short: 'Mon' },
  { token: 'Tu', label: 'Tuesday', short: 'Tue' },
  { token: 'We', label: 'Wednesday', short: 'Wed' },
  { token: 'Th', label: 'Thursday', short: 'Thu' },
  { token: 'Fr', label: 'Friday', short: 'Fri' },
  { token: 'Sa', label: 'Saturday', short: 'Sat' },
  { token: 'Su', label: 'Sunday', short: 'Sun' },
] as const;

// Typed as plain strings: lookups come from user-entered specs, not literals.
const TOKEN_INDEX = new Map<string, number>(
  DAYS.map((day, index) => [day.token as string, index])
);

export interface OpeningHoursDay {
  /** `'Monday'` */
  label: string;
  /** `'Mon'` */
  short: string;
  /** `'11:00 – 22:00'`, or null when the vendor is closed that day. */
  hours: string | null;
  /** Whether this row is today, in the reader's own timezone. */
  isToday: boolean;
}

/** `'22:00'` to `'10:00 pm'` when the locale wants it; left alone otherwise. */
function formatTime(value: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return value.trim();

  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isFinite(hour) || hour > 24 || minute > 59) return value.trim();

  // A fixed reference date, so only the time part is meaningful.
  const date = new Date(2000, 0, 1, hour % 24, minute);
  return date.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** Expand `'Mo-Th'`, `'Mo,We'` or `'Sa'` into day indices. */
function expandDays(spec: string): number[] {
  const indices = new Set<number>();

  for (const part of spec.split(',')) {
    const token = part.trim();
    if (!token) continue;

    const range = /^([A-Za-z]{2})\s*-\s*([A-Za-z]{2})$/.exec(token);

    if (range) {
      const from = TOKEN_INDEX.get(normaliseToken(range[1]));
      const to = TOKEN_INDEX.get(normaliseToken(range[2]));
      if (from === undefined || to === undefined) continue;

      // `Sa-Mo` wraps around the end of the week rather than being empty.
      for (let i = from; ; i = (i + 1) % DAYS.length) {
        indices.add(i);
        if (i === to) break;
      }
      continue;
    }

    const single = TOKEN_INDEX.get(normaliseToken(token));
    if (single !== undefined) indices.add(single);
  }

  return [...indices];
}

function normaliseToken(token: string): string {
  return token.charAt(0).toUpperCase() + token.charAt(1).toLowerCase();
}

/**
 * Turn the stored specs into seven rows, Monday first.
 *
 * Returns an empty array when the vendor has entered nothing — the caller
 * should render no hours section at all rather than a table of "Closed".
 */
export function parseOpeningHours(
  specs: string[] | undefined | null,
  now: Date = new Date()
): OpeningHoursDay[] {
  if (!specs || specs.length === 0) return [];

  const byDay = new Map<number, string[]>();

  for (const spec of specs) {
    if (typeof spec !== 'string') continue;

    // `'Mo-Th 11:00-22:00'` — days, then the time range.
    const match =
      /^([A-Za-z,\-\s]+?)\s+(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/.exec(
        spec.trim()
      );
    if (!match) continue;

    const range = `${formatTime(match[2])} – ${formatTime(match[3])}`;

    for (const index of expandDays(match[1])) {
      const existing = byDay.get(index) ?? [];
      if (!existing.includes(range)) existing.push(range);
      byDay.set(index, existing);
    }
  }

  if (byDay.size === 0) return [];

  // `getDay()` is Sunday-first; these rows are Monday-first.
  const todayIndex = (now.getDay() + 6) % 7;

  return DAYS.map((day, index) => ({
    label: day.label,
    short: day.short,
    hours: byDay.get(index)?.join(', ') ?? null,
    isToday: index === todayIndex,
  }));
}

/** Today's hours, for a one-line summary. `null` when unknown or closed. */
export function hoursToday(
  specs: string[] | undefined | null,
  now: Date = new Date()
): string | null {
  return parseOpeningHours(specs, now).find(day => day.isToday)?.hours ?? null;
}
