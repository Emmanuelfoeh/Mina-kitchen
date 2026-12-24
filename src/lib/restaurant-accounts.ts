import type { Prisma } from '@prisma/client';

import type { ScopedDb } from '@/lib/db-scoped';

/**
 * The accounts a restaurant may list, open or change.
 *
 * Every account has to belong to a restaurant, so the platform's operators sit
 * in one too, normally the first. They are not its customers or staff: its
 * owner could rename one, or demote them out of the console.
 */
export const RESTAURANT_ACCOUNTS = {
  role: { not: 'PLATFORM_ADMIN' },
} satisfies Prisma.UserWhereInput;

/** One account, as the restaurant's admin shows it. */
export async function findAccount(db: ScopedDb, id: string) {
  const account = await db.user.findFirst({
    where: { id, ...RESTAURANT_ACCOUNTS },
    omit: { passwordHash: true, isVerified: true },
    include: {
      addresses: true,
      orders: {
        take: 10,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          orderNumber: true,
          total: true,
          status: true,
          createdAt: true,
        },
      },
      _count: { select: { orders: true, addresses: true } },
    },
  });
  if (!account) return null;

  // Over every order, not the ten above. Counted as the dashboard counts.
  const spent = await db.order.aggregate({
    where: { customerId: id, status: { not: 'CANCELLED' } },
    _sum: { total: true },
    _avg: { total: true },
  });

  return {
    ...account,
    orders: account.orders.map(order => ({
      ...order,
      total: Number(order.total),
    })),
    totalSpent: Number(spent._sum.total ?? 0),
    averageOrder: Number(spent._avg.total ?? 0),
  };
}

export type Account = NonNullable<Awaited<ReturnType<typeof findAccount>>>;

/**
 * Take back any invitation these people have not accepted yet. Accepting one
 * switches an account on, so an old one would undo disabling it.
 */
export async function revokeInvitations(db: ScopedDb, userIds: string[]) {
  const people = await db.user.findMany({
    where: { id: { in: userIds }, ...RESTAURANT_ACCOUNTS },
    select: { email: true },
  });

  await db.vendorInvitation.updateMany({
    where: {
      email: { in: people.map(({ email }) => email) },
      acceptedAt: null,
      revokedAt: null,
    },
    data: { revokedAt: new Date() },
  });
}
