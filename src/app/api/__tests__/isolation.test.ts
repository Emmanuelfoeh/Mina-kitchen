/**
 * @jest-environment node
 */

/**
 * One restaurant must never reach another's records.
 *
 * Signs in at restaurant A and asks every endpoint that takes an id for
 * restaurant B's record. Two things keep the answers honest:
 *
 *  - the same request is made for the caller's own record and has to succeed,
 *    so a 404 cannot come from a malformed request;
 *  - the endpoints are read from disk, so a new `[id]` route fails this suite
 *    until it is listed here.
 */

jest.mock('next/headers', () => ({
  headers: async () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/test/request').currentTestHeaders(),
}));

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { NextRequest } from 'next/server';

import { db } from '@/lib/db';
import {
  resetDatabase,
  seedFixtures,
  disconnect,
  type Fixtures,
} from '@/test/db';
import { makeRequest, signTestToken } from '@/test/request';

jest.setTimeout(30_000);

const API_ROOT = join(process.cwd(), 'src/app/api');
const PASSWORD = 'TestPass123';

/** Appears in every record of the other restaurant, and in nothing else. */
const THEIRS = 'zanzibar';
const OURS = 'ourown';

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
type Handler = (
  request: NextRequest,
  context: { params: Promise<Record<string, string>> }
) => Promise<Response>;

/** One of everything a restaurant has that can be asked for by id. */
async function stock(vendorId: string, tag: string) {
  const customer = await db.user.create({
    data: {
      vendorId,
      email: `${tag}@example.com`,
      name: `${tag} customer`,
      phone: `${tag}-phone`,
      // `TestPass123`, copied from a fixture so this hashes nothing.
      passwordHash: (await db.user.findFirstOrThrow()).passwordHash,
      emailVerifiedAt: new Date(),
    },
  });
  const address = await db.address.create({
    data: {
      userId: customer.id,
      street: `1 ${tag} street`,
      city: tag,
      province: 'ON',
      postalCode: 'M5V3A8',
    },
  });

  const category = await db.menuCategory.create({
    data: { vendorId, name: `${tag} mains`, description: tag },
  });
  const emptyCategory = await db.menuCategory.create({
    data: { vendorId, name: `${tag} empty`, description: tag },
  });
  const dish = (name: string) =>
    db.menuItem.create({
      data: {
        vendorId,
        categoryId: category.id,
        name: `${tag} ${name}`,
        slug: `${tag}-${name}`,
        description: tag,
        basePrice: 10,
        image: '/x.png',
        tags: '[]',
        status: 'ACTIVE',
      },
    });
  const item = await dish('stew');
  const unusedItem = await dish('salad');

  const pkg = await db.package.create({
    data: {
      vendorId,
      name: `${tag} package`,
      slug: `${tag}-package`,
      description: tag,
      type: 'WEEKLY',
      price: 50,
      features: '[]',
      includedItems: {
        create: { menuItemId: item.id, includedCustomizations: '[]' },
      },
    },
  });
  const unusedPackage = await db.package.create({
    data: {
      vendorId,
      name: `${tag} spare`,
      slug: `${tag}-spare`,
      description: tag,
      type: 'DAILY',
      price: 5,
      features: '[]',
    },
  });
  const subscription = await db.subscription.create({
    data: {
      vendorId,
      userId: customer.id,
      packageId: pkg.id,
      frequency: 'WEEKLY',
      price: 50,
      nextDelivery: new Date('2030-01-01'),
      deliverySchedule: '{"frequency":"weekly","time":"12:00"}',
      deliveryAddress: JSON.stringify({ street: tag }),
    },
  });

  const order = await db.order.create({
    data: {
      vendorId,
      orderNumber: `${tag}-0001`,
      customerId: customer.id,
      deliveryAddressId: address.id,
      deliveryType: 'DELIVERY',
      subtotal: 10,
      tax: 0,
      deliveryFee: 0,
      total: 10,
      items: {
        create: {
          menuItemId: item.id,
          quantity: 1,
          unitPrice: 10,
          totalPrice: 10,
          customizations: '[]',
        },
      },
    },
  });
  const cart = await db.cart.create({
    data: {
      vendorId,
      userId: customer.id,
      items: {
        create: {
          menuItemId: item.id,
          quantity: 1,
          unitPrice: 10,
          totalPrice: 10,
          selectedCustomizations: '[]',
        },
      },
    },
    include: { items: true },
  });
  const invitation = await db.vendorInvitation.create({
    data: {
      vendorId,
      email: `${tag}-staff@example.com`,
      role: 'VENDOR_STAFF',
      tokenHash: `${tag}-hash`,
      expiresAt: new Date('2030-01-01'),
    },
  });

  return {
    customer,
    address,
    category,
    emptyCategory,
    item,
    unusedItem,
    pkg,
    unusedPackage,
    subscription,
    order,
    cartItem: cart.items[0],
    invitation,
  };
}

type Records = Awaited<ReturnType<typeof stock>>;

/**
 * Everything the other restaurant owns, to compare before and after. A refusal
 * that has already written something is not a refusal.
 */
async function everythingOwnedBy(vendorId: string) {
  return JSON.stringify(
    await db.vendor.findUniqueOrThrow({
      where: { id: vendorId },
      include: {
        users: { include: { addresses: true }, orderBy: { id: 'asc' } },
        menuCategories: { orderBy: { id: 'asc' } },
        menuItems: { orderBy: { id: 'asc' } },
        packages: { include: { includedItems: true }, orderBy: { id: 'asc' } },
        orders: { include: { items: true }, orderBy: { id: 'asc' } },
        carts: { include: { items: true }, orderBy: { id: 'asc' } },
        subscriptions: { orderBy: { id: 'asc' } },
        invitations: { orderBy: { id: 'asc' } },
      },
    })
  );
}

interface Endpoint {
  route: string;
  method: Method;
  params: (r: Records) => Record<string, string>;
  body?: unknown;
  /** Who may make this request for a record of their own. */
  as: 'owner' | 'customer' | 'anyone';
}

const id = (pick: (r: Records) => { id: string }) => (r: Records) => ({
  id: pick(r).id,
});
const addressParams = (r: Records) => ({
  id: r.customer.id,
  addressId: r.address.id,
});

const ENDPOINTS: Endpoint[] = [
  // The restaurant's own admin
  ...(['GET', 'PATCH'] as const).map(method => ({
    route: 'admin/orders/[id]',
    method,
    params: id(r => r.order),
    body: { status: 'CONFIRMED' },
    as: 'owner' as const,
  })),
  {
    route: 'admin/orders/[id]/timeline',
    method: 'GET',
    params: id(r => r.order),
    as: 'owner',
  },
  ...(['GET', 'PATCH', 'DELETE'] as const).map(method => ({
    route: 'admin/menu/items/[id]',
    method,
    params: id(r => r.unusedItem),
    body: { name: 'Renamed' },
    as: 'owner' as const,
  })),
  ...(['GET', 'PATCH', 'DELETE'] as const).map(method => ({
    route: 'admin/menu/categories/[id]',
    method,
    params: id(r => r.emptyCategory),
    body: { name: 'Renamed' },
    as: 'owner' as const,
  })),
  ...(['GET', 'PUT', 'PATCH', 'DELETE'] as const).map(method => ({
    route: 'admin/packages/[id]',
    method,
    params: id(r => r.unusedPackage),
    body: method === 'PATCH' ? { isActive: false } : { name: 'Renamed' },
    as: 'owner' as const,
  })),
  ...(['GET', 'PATCH', 'DELETE'] as const).map(method => ({
    route: 'admin/users/[id]',
    method,
    params: id(r => r.customer),
    body: { name: 'Renamed' },
    as: 'owner' as const,
  })),
  {
    route: 'admin/staff/invitations/[id]',
    method: 'DELETE',
    params: id(r => r.invitation),
    as: 'owner',
  },

  // A signed-in customer's own things
  ...(['GET', 'PATCH'] as const).map(method => ({
    route: 'users/[id]',
    method,
    params: id(r => r.customer),
    body: { name: 'Renamed' },
    as: 'customer' as const,
  })),
  {
    route: 'users/[id]/password',
    method: 'PATCH',
    params: id(r => r.customer),
    body: { currentPassword: PASSWORD, newPassword: 'Different456' },
    as: 'customer',
  },
  {
    route: 'users/[id]/addresses',
    method: 'GET',
    params: id(r => r.customer),
    as: 'customer',
  },
  {
    route: 'users/[id]/addresses',
    method: 'POST',
    params: id(r => r.customer),
    body: {
      street: '22 New Street',
      city: 'Toronto',
      province: 'ON',
      postalCode: 'M5V 3A8',
    },
    as: 'customer',
  },
  ...(['PATCH', 'DELETE'] as const).map(method => ({
    route: 'users/[id]/addresses/[addressId]',
    method,
    params: addressParams,
    body: { city: 'Ottawa' },
    as: 'customer' as const,
  })),
  {
    route: 'users/[id]/addresses/[addressId]/default',
    method: 'PATCH',
    params: addressParams,
    as: 'customer',
  },
  ...(['PATCH', 'DELETE'] as const).map(method => ({
    route: 'cart/items/[id]',
    method,
    params: id(r => r.cartItem),
    body: { quantity: 3 },
    as: 'customer' as const,
  })),
  ...(['PATCH', 'DELETE'] as const).map(method => ({
    route: 'subscriptions/[id]',
    method,
    params: id(r => r.subscription),
    body: { status: 'paused' },
    as: 'customer' as const,
  })),

  // The public storefront
  {
    route: 'menu/items/[slug]',
    method: 'GET',
    params: r => ({ slug: r.item.slug }),
    as: 'anyone',
  },
  {
    route: 'menu/items/[slug]/related',
    method: 'GET',
    params: r => ({ slug: r.item.slug }),
    as: 'anyone',
  },
  {
    route: 'packages/[id]',
    method: 'GET',
    params: id(r => r.pkg),
    as: 'anyone',
  },
  {
    route: 'packages/slug/[slug]',
    method: 'GET',
    params: r => ({ slug: r.pkg.slug! }),
    as: 'anyone',
  },
];

/** Cross-restaurant on purpose, and closed to everyone but the operator. */
const OPERATOR_ONLY = ['admin/vendors/[id]', 'platform/domains/[id]'];

function handlersOf(route: string): Record<string, Handler> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require(`@/app/api/${route}/route`);
}

function methodsOf(route: string): Method[] {
  const source = readFileSync(join(API_ROOT, route, 'route.ts'), 'utf8');
  return [
    ...source.matchAll(
      /export (?:const|async function|function) (GET|POST|PUT|PATCH|DELETE)\b/g
    ),
  ].map(match => match[1] as Method);
}

let f: Fixtures;
let ours: Records;
let theirs: Records;
let tokens: Record<'owner' | 'customer', string>;

beforeEach(async () => {
  await resetDatabase();
  f = await seedFixtures();
  ours = await stock(f.vendor.id, OURS);
  theirs = await stock(f.otherVendor.id, THEIRS);
  tokens = {
    owner: await signTestToken(f.admin),
    customer: await signTestToken(ours.customer),
  };
});

afterAll(disconnect);

async function call(
  route: string,
  method: Method,
  {
    params = {},
    ...options
  }: {
    params?: Record<string, string>;
    token?: string;
    body?: unknown;
    searchParams?: Record<string, string>;
    host?: string;
  } = {}
) {
  const path = route.replace(/\[(\w+)\]/g, (_, name) => params[name]);
  const response = await handlersOf(route)[method](
    makeRequest(`/api/${path}`, {
      method,
      ...options,
      body: method === 'GET' ? undefined : options.body,
    }),
    { params: Promise.resolve(params) }
  );
  return { status: response.status, text: await response.text() };
}

/** Like `expect(allowed).toContain(status)`, but a failure shows the answer. */
function expectStatus(
  { status, text }: { status: number; text: string },
  allowed: number[]
) {
  if (!allowed.includes(status)) {
    throw new Error(`Expected ${allowed.join(' or ')}, got ${status}: ${text}`);
  }
}

describe('asking for a record by its id', () => {
  it('covers every endpoint that takes one', () => {
    const onDisk = (
      readdirSync(API_ROOT, { recursive: true, encoding: 'utf8' }) as string[]
    )
      .filter(file => file.includes('[') && file.endsWith('/route.ts'))
      .map(file => file.replace(/\/route\.ts$/, ''))
      .filter(route => !OPERATOR_ONLY.includes(route))
      .flatMap(route => methodsOf(route).map(method => `${method} ${route}`));

    const covered = ENDPOINTS.map(e => `${e.method} ${e.route}`);
    expect(covered.sort()).toEqual(onDisk.sort());
  });

  describe.each(ENDPOINTS)('$method $route', endpoint => {
    const { route, method, body } = endpoint;

    it('works on your own', async () => {
      const answer = await call(route, method, {
        params: endpoint.params(ours),
        body,
        token: endpoint.as === 'anyone' ? undefined : tokens[endpoint.as],
      });

      expectStatus(answer, [200, 201]);
    });

    it("refuses another restaurant's", async () => {
      const before = await everythingOwnedBy(f.otherVendor.id);

      for (const token of [tokens.owner, tokens.customer, undefined]) {
        const answer = await call(route, method, {
          params: endpoint.params(theirs),
          body,
          token,
        });

        expectStatus(answer, [401, 403, 404]);
        expect(answer.text).not.toContain(THEIRS);
      }

      expect(await everythingOwnedBy(f.otherVendor.id)).toBe(before);
    });
  });

  it.each(OPERATOR_ONLY)('%s is closed to a restaurant owner', async route => {
    for (const method of methodsOf(route)) {
      const { status, text } = await call(route, method, {
        params: { id: f.otherVendor.id },
        body: {},
        token: tokens.owner,
      });
      expect(status).toBe(403);
      expect(text).not.toContain(THEIRS);
    }
  });
});

describe('GET /api/orders', () => {
  const read = (searchParams: Record<string, string>, token?: string) =>
    call('orders', 'GET', { searchParams, token });

  it('gives an owner their own restaurant’s order and customer', async () => {
    const byOrder = await read({ orderId: ours.order.id }, tokens.owner);
    expect(byOrder.status).toBe(200);
    expect(byOrder.text).toContain(ours.order.orderNumber);

    const byCustomer = await read(
      { customerId: ours.customer.id },
      tokens.owner
    );
    expect(byCustomer.status).toBe(200);
    expect(byCustomer.text).toContain(ours.order.orderNumber);
  });

  it('gives a customer their own order history, and nobody else’s', async () => {
    const own = await read({ customerId: ours.customer.id }, tokens.customer);
    expect(own.status).toBe(200);
    expect(own.text).toContain(ours.order.orderNumber);

    const someoneElse = await read(
      { customerId: f.customer.id },
      tokens.customer
    );
    expect(someoneElse.status).toBe(403);
  });

  it("does not give an owner another restaurant's order", async () => {
    const { status, text } = await read(
      { orderId: theirs.order.id },
      tokens.owner
    );
    expect(text).not.toContain(THEIRS);
    expect(status).toBe(404);
  });

  it("does not give an owner another restaurant's customer", async () => {
    const { text } = await read(
      { customerId: theirs.customer.id },
      tokens.owner
    );
    expect(text).not.toContain(THEIRS);
    expect(JSON.parse(text).data.pagination.total).toBe(0);
  });
});

describe('naming another restaurant’s record inside a request', () => {
  const DELIVERY = { deliveryType: 'PICKUP' };

  it.each<[string, Method, 'owner' | 'customer', () => unknown]>([
    [
      'admin/menu/items',
      'POST',
      'owner',
      () => ({
        name: 'New dish',
        description: 'New',
        basePrice: 5,
        categoryId: theirs.category.id,
      }),
    ],
    [
      'admin/packages',
      'POST',
      'owner',
      () => ({
        name: 'New package',
        description: 'New',
        type: 'DAILY',
        price: 5,
        includedItems: [{ menuItemId: theirs.item.id, quantity: 1 }],
      }),
    ],
    [
      'cart/items',
      'POST',
      'customer',
      () => ({ menuItemId: theirs.item.id, quantity: 1 }),
    ],
    [
      'orders',
      'POST',
      'customer',
      () => ({
        ...DELIVERY,
        items: [{ menuItemId: theirs.item.id, quantity: 1 }],
      }),
    ],
    [
      'orders',
      'POST',
      'customer',
      () => ({
        deliveryType: 'DELIVERY',
        deliveryAddressId: theirs.address.id,
        items: [{ menuItemId: ours.item.id, quantity: 1 }],
      }),
    ],
    [
      'subscriptions',
      'POST',
      'customer',
      () => ({
        packageId: theirs.pkg.id,
        startDate: '2030-01-01',
        nextDelivery: '2030-01-08',
        deliveryAddress: {
          id: ours.address.id,
          street: '1 Street',
          city: 'Toronto',
          province: 'ON',
          postalCode: 'M5V3A8',
        },
        deliverySchedule: { frequency: 'weekly', time: '12:00' },
      }),
    ],
  ])('%s %s is refused (%s)', async (route, method, who, body) => {
    const answer = await call(route, method, {
      body: body(),
      token: tokens[who],
    });

    expectStatus(answer, [400, 404]);
    expect(answer.text).not.toContain(THEIRS);
  });

  it('cannot put their dish in your package', async () => {
    const { status } = await call('admin/packages/[id]', 'PUT', {
      params: { id: ours.pkg.id },
      body: { includedItems: [{ menuItemId: theirs.item.id, quantity: 1 }] },
      token: tokens.owner,
    });
    expect(status).toBe(400);

    // Refused before anything was removed: the package still has its dish.
    const items = await db.packageItem.findMany({
      where: { packageId: ours.pkg.id },
    });
    expect(items.map(item => item.menuItemId)).toEqual([ours.item.id]);
  });

  it('cannot move your dish into their category', async () => {
    const { status } = await call('admin/menu/items/[id]', 'PATCH', {
      params: { id: ours.item.id },
      body: { categoryId: theirs.category.id },
      token: tokens.owner,
    });
    expect([400, 404]).toContain(status);
  });

  it('leaves their records alone in a bulk change', async () => {
    const before = await everythingOwnedBy(f.otherVendor.id);

    await call('admin/orders', 'PATCH', {
      body: {
        orderIds: [ours.order.id, theirs.order.id],
        status: 'CONFIRMED',
        bulkAction: true,
      },
      token: tokens.owner,
    });
    await call('admin/users', 'PATCH', {
      body: {
        userIds: [ours.customer.id, theirs.customer.id],
        disabled: true,
        bulkAction: true,
      },
      token: tokens.owner,
    });
    await call('cart/sync', 'POST', {
      body: { items: [{ menuItemId: theirs.item.id, quantity: 1 }] },
      token: tokens.customer,
    });

    expect(await everythingOwnedBy(f.otherVendor.id)).toBe(before);
    // The caller's own records did change, so the requests were real ones.
    const [order, customer, cart] = await Promise.all([
      db.order.findUniqueOrThrow({ where: { id: ours.order.id } }),
      db.user.findUniqueOrThrow({ where: { id: ours.customer.id } }),
      db.cartItem.findMany({
        where: { cart: { userId: ours.customer.id } },
      }),
    ]);
    expect(order.status).toBe('CONFIRMED');
    expect(customer.disabledAt).not.toBeNull();
    expect(cart.map(line => line.menuItemId)).not.toContain(theirs.item.id);
  });
});

describe('lists and downloads', () => {
  it.each<[string, 'owner' | 'customer']>([
    ['admin/dashboard/stats', 'owner'],
    ['admin/menu/categories', 'owner'],
    ['admin/menu/items', 'owner'],
    ['admin/orders', 'owner'],
    ['admin/orders/export', 'owner'],
    ['admin/orders/stats', 'owner'],
    ['admin/packages', 'owner'],
    ['admin/staff/invitations', 'owner'],
    ['admin/users', 'owner'],
    ['admin/users/export', 'owner'],
    ['cart', 'customer'],
    ['menu/categories', 'customer'],
    ['menu/items', 'customer'],
    ['packages', 'customer'],
    ['subscriptions', 'customer'],
  ])('%s holds only this restaurant’s', async (route, who) => {
    const { status, text } = await call(route, 'GET', { token: tokens[who] });
    expect(status).toBe(200);
    expect(text).not.toContain(THEIRS);
  });
});

// Two dish pages did, so an owner could open any restaurant's dish by its id.
it('no page under /admin reads the database unscoped', () => {
  const root = join(process.cwd(), 'src/app/admin');
  const pages = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(
    file => file.endsWith('.tsx')
  );
  expect(pages.length).toBeGreaterThan(10);
  expect(
    pages.filter(file =>
      /from '@\/lib\/db(-scoped)?'/.test(readFileSync(join(root, file), 'utf8'))
    )
  ).toEqual([]);
});

it('a sign-in from one restaurant is refused at another’s address', async () => {
  for (const route of ['admin/orders', 'admin/users', 'admin/packages']) {
    const { status } = await call(route, 'GET', {
      token: tokens.owner,
      host: 'rival.example.com',
    });
    expect(status).toBe(401);
  }
});
