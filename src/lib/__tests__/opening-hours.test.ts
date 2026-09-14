import { hoursToday, parseOpeningHours } from '@/lib/opening-hours';

/** A Wednesday. */
const WEDNESDAY = new Date(2026, 8, 9, 12, 0, 0);

describe('parseOpeningHours', () => {
  // The important case: a vendor who has entered nothing gets nothing, so the
  // page renders no hours rather than somebody else's.
  it.each([[undefined], [null], [[]], [['nonsense']], [['Mo']], [['11:00']]])(
    'returns nothing for %p',
    specs => {
      expect(parseOpeningHours(specs as string[] | null | undefined)).toEqual(
        []
      );
    }
  );

  it('expands a day range across the days it covers', () => {
    const week = parseOpeningHours(['Mo-Th 11:00-22:00'], WEDNESDAY);

    expect(week).toHaveLength(7);
    expect(week.map(day => day.short)).toEqual([
      'Mon',
      'Tue',
      'Wed',
      'Thu',
      'Fri',
      'Sat',
      'Sun',
    ]);
    expect(week[0].hours).toBeTruthy();
    expect(week[3].hours).toBeTruthy();
    // Friday onwards was never specified, so it is closed — not invented.
    expect(week[4].hours).toBeNull();
    expect(week[5].hours).toBeNull();
    expect(week[6].hours).toBeNull();
  });

  it('handles a comma list and a single day', () => {
    const week = parseOpeningHours(['Mo,We 09:00-17:00', 'Su 12:00-16:00']);

    expect(week[0].hours).toBeTruthy();
    expect(week[1].hours).toBeNull();
    expect(week[2].hours).toBeTruthy();
    expect(week[6].hours).toBeTruthy();
  });

  // `Sa-Mo` is a weekend that runs into Monday, not an empty set.
  it('wraps a range around the end of the week', () => {
    const week = parseOpeningHours(['Sa-Mo 10:00-14:00']);

    expect(week[5].hours).toBeTruthy(); // Sat
    expect(week[6].hours).toBeTruthy(); // Sun
    expect(week[0].hours).toBeTruthy(); // Mon
    expect(week[1].hours).toBeNull(); // Tue
  });

  it('combines two specs that both touch the same day', () => {
    const week = parseOpeningHours(['Mo 09:00-12:00', 'Mo 18:00-22:00']);

    expect(week[0].hours).toContain(',');
  });

  it('marks today, Monday-first', () => {
    const week = parseOpeningHours(['Mo-Su 09:00-17:00'], WEDNESDAY);
    const today = week.filter(day => day.isToday);

    expect(today).toHaveLength(1);
    expect(today[0].short).toBe('Wed');
  });

  it('is case-insensitive about day tokens', () => {
    expect(parseOpeningHours(['mo-th 11:00-22:00'])[0].hours).toBeTruthy();
    expect(parseOpeningHours(['MO-TH 11:00-22:00'])[0].hours).toBeTruthy();
  });
});

describe('hoursToday', () => {
  it('returns the current day’s hours', () => {
    expect(hoursToday(['Mo-Fr 11:00-22:00'], WEDNESDAY)).toBeTruthy();
  });

  it('returns null when closed today, and when nothing is stored', () => {
    expect(hoursToday(['Sa-Su 11:00-22:00'], WEDNESDAY)).toBeNull();
    expect(hoursToday(undefined, WEDNESDAY)).toBeNull();
  });
});
