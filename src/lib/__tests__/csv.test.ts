import { csvDateStamp, toCsv } from '@/lib/csv';

/** The document without its BOM, for readable assertions. */
const body = (csv: string) => csv.replace(/^﻿/, '');

describe('toCsv', () => {
  it('writes a header and rows with CRLF endings', () => {
    const csv = body(
      toCsv(
        ['a', 'b'],
        [
          [1, 2],
          [3, 4],
        ]
      )
    );
    expect(csv).toBe('a,b\r\n1,2\r\n3,4\r\n');
  });

  it('starts with a BOM so Excel reads it as UTF-8', () => {
    // Without it, ₦ and any non-ASCII name arrive mangled.
    expect(toCsv(['x'], [['₦4,500']]).charCodeAt(0)).toBe(0xfeff);
  });

  // A comma in a name silently shifts every column to its right.
  it('quotes values containing a comma, quote or newline', () => {
    expect(body(toCsv(['n'], [['Okafor, Ada']]))).toContain('"Okafor, Ada"');
    expect(body(toCsv(['n'], [['5" plate']]))).toContain('"5"" plate"');
    expect(body(toCsv(['n'], [['line1\nline2']]))).toContain('"line1\nline2"');
  });

  it('leaves ordinary values unquoted', () => {
    expect(body(toCsv(['n'], [['Ada Nwosu']]))).toBe('n\r\nAda Nwosu\r\n');
  });

  // Customers type their own names. A spreadsheet treats a leading =, +, - or
  // @ as a formula, so this is attacker-controlled executable content in the
  // restaurant owner's Excel unless it is defused.
  it.each([
    ['=HYPERLINK("http://evil","click")'],
    ['+1+1'],
    ['-2+3'],
    ['@SUM(A1:A9)'],
    ['\tstartsWithTab'],
  ])('defuses the formula %p', value => {
    const cell = body(toCsv(['n'], [[value]])).split('\r\n')[1];
    expect(cell.startsWith("'") || cell.startsWith('"\'')).toBe(true);
  });

  it('renders null and undefined as empty cells', () => {
    expect(body(toCsv(['a', 'b'], [[null, undefined]]))).toBe('a,b\r\n,\r\n');
  });

  it('handles an empty result set without losing the header', () => {
    expect(body(toCsv(['a', 'b'], []))).toBe('a,b\r\n');
  });
});

describe('csvDateStamp', () => {
  it('is filename-safe', () => {
    expect(csvDateStamp(new Date('2026-09-14T22:10:00Z'))).toBe('2026-09-14');
  });
});
