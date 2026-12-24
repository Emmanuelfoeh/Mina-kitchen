import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';

/**
 * What a route may hand over where the browser will read `T`.
 *
 * JSON turns a `Date` into a string, and `db.ts` makes a `Decimal` serialise as
 * a number, so a record straight from Prisma is allowed in both places.
 */
export type Sendable<T> = T extends number
  ? T | Prisma.Decimal
  : T extends string
    ? string extends T
      ? T | Date
      : T
    : T extends Date
      ? T
      : T extends ReadonlyArray<infer Item>
        ? ReadonlyArray<Sendable<Item>>
        : T extends object
          ? { [Key in keyof T]: Sendable<T[Key]> }
          : T;

/**
 * Answer with `data` in the envelope `@/lib/api-client` opens.
 *
 * Name the same type here and in the hook that reads it. The two used to be
 * written separately, so orders were saved while the browser, looking for a
 * field that was not there, told the customer they had failed.
 */
export function sendData<T>(
  data: Sendable<NoInfer<T>>,
  message?: string
): NextResponse {
  return NextResponse.json({
    success: true,
    data,
    ...(message && { message }),
  });
}
