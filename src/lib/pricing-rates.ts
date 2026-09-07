/**
 * Tax and fee rates, shared by the server pricing authority (`@/lib/pricing`)
 * and the client-side display helpers in `@/utils`.
 *
 * This module deliberately imports nothing: `@/lib/pricing` pulls in Prisma, so
 * the browser bundle must be able to read these rates without it. Keeping them
 * here is what stops the cart from showing one total and the server charging
 * another.
 *
 * These are platform-wide today. When they become per-tenant, the server side
 * moves into `@/lib/pricing` and the client reads them from the tenant payload
 * — this file is the seam.
 */

/** 13% HST (Ontario). */
export const TAX_RATE = 0.13;

export const DELIVERY_FEE_CENTS = 599;

export const PICKUP_FEE_CENTS = 0;

/** Hard ceiling on a single line's quantity. */
export const MAX_LINE_QUANTITY = 50;
