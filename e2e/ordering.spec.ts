import { expect, test, type Page } from '@playwright/test';

import { ORDERED, SEEDED_ORDER, SHARED_SLUG, STORES } from './stores';

const { url } = STORES.default;

// Every test here signs in, and the store allows ten sign-ins per address in
// fifteen minutes. The forwarded address keeps the tests out of each other's way.
test.beforeEach(async ({ context }, info) => {
  await context.setExtraHTTPHeaders({
    'x-forwarded-for': `10.9.${info.retry}.${info.line % 250}`,
  });
});

async function addJollof(page: Page) {
  await page.goto(`${url}/menu/items/${SHARED_SLUG}`);
  await page.getByRole('radio', { name: /^hot/i }).click();
  await page.getByRole('button', { name: /^add 1 item to cart/i }).click();
  await expect(cartButton(page, 1)).toBeVisible();
}

const cartButton = (page: Page, items: number) =>
  page.getByRole('button', {
    name: new RegExp(`^shopping cart with ${items} item`, 'i'),
  });

async function signIn(page: Page, email: string, redirect: string) {
  await page.goto(`${url}/auth/login?redirect=${redirect}`);
  await page.getByLabel('Email Address').fill(email);
  await page.getByLabel('Password').fill('TestPass123');
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await page.waitForURL(`${url}${redirect}`);
}

async function next(page: Page) {
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
}

/** From the first step of checkout to the review step. */
async function fillCheckout(page: Page, how: 'delivery' | 'pickup') {
  if (how === 'pickup') {
    await page.getByRole('heading', { name: 'Pickup', exact: true }).click();
  }
  await next(page);
  if (how === 'delivery') await page.getByText('1 Test Street').click();
  await next(page);

  const main = page.getByRole('main').last();
  for (const select of [0, 1]) {
    await main.getByRole('combobox').nth(select).click();
    await page.getByRole('option').nth(2).click();
  }
  await next(page);
}

const placeOrder = (page: Page) =>
  page.getByRole('button', { name: /^place order/i }).click();

test('a guest signs in, orders a delivery and sees it confirmed', async ({
  page,
}) => {
  await addJollof(page);
  await signIn(page, 'customer@example.com', '/checkout');
  await expect(cartButton(page, 1)).toBeVisible();

  await fillCheckout(page, 'delivery');
  await placeOrder(page);

  await page.waitForURL(/\/order-confirmation\?orderId=/);
  await expect(
    page.getByRole('heading', { name: 'Order received!' })
  ).toBeVisible();
  await expect(page.getByText('Order placed successfully!')).toBeVisible();

  const orderNumber = await page
    .getByText('Order Number')
    .locator('xpath=following-sibling::*')
    .innerText();
  expect(orderNumber).not.toBe('');
  await expect(page.getByText('Delivery Address')).toBeVisible();
  await expect(page.getByText('1 Test Street')).toBeVisible();
  await expect(page.getByText('Pepper Level: Hot')).toBeVisible();
  await expect(page.getByText('test@example.com').first()).toBeVisible();
  // Another restaurant's details, once shown to everybody.
  await expect(page.locator('body')).not.toContainText(
    /123 Main|Chef Mina|support@minakitchen/
  );

  // The cart is empty, and stays empty when the page is loaded again.
  await expect(cartButton(page, 0)).toBeVisible();
  await page.goto(`${url}/orders`);
  await expect(cartButton(page, 0)).toBeVisible();
  const order = page
    .getByText(`Order ${orderNumber}`)
    .locator('xpath=../../..');
  await expect(order).toBeVisible();
  await expect(
    page.getByText('Delivery', { exact: true }).first()
  ).toBeVisible();
  await expect(page.getByText('Pickup', { exact: true })).toHaveCount(0);
});

test('a retry after a lost answer does not order twice', async ({ page }) => {
  await signIn(page, 'other@example.com', '/menu');
  await addJollof(page);
  await page.goto(`${url}/checkout`);
  await fillCheckout(page, 'pickup');

  // The order reaches the restaurant, and the answer never reaches the browser.
  let isLost = false;
  await page.route('**/api/orders', async route => {
    if (route.request().method() !== 'POST' || isLost) return route.continue();
    isLost = true;
    await route.fetch();
    await route.abort();
  });
  await placeOrder(page);
  await expect(page.getByText('Failed to create order')).toBeVisible();

  await placeOrder(page);
  await page.waitForURL(/\/order-confirmation\?orderId=/);
  await expect(
    page.getByText('This order had already gone through')
  ).toBeVisible();
  await expect(page.getByText('Collect from')).toBeVisible();

  await page.goto(`${url}/orders`);
  await expect(page.getByText('1 order found')).toBeVisible();
  await expect(page.getByText('Pickup', { exact: true })).toBeVisible();
});

test('a signed-in cart stays the same when the page reloads', async ({
  page,
}) => {
  await signIn(page, 'staff@example.com', '/menu');
  await addJollof(page);

  for (let load = 0; load < 5; load++) {
    const loaded = page.waitForResponse(/\/api\/cart/);
    await page.reload();
    await loaded;
    await expect(cartButton(page, 1)).toBeVisible();
  }

  // Loading the cart must not trigger loading it again.
  let requests = 0;
  page.on('request', request => {
    if (request.url().includes('/api/cart')) requests += 1;
  });
  await page.reload();
  await page.waitForTimeout(2_000);
  expect(requests).toBeLessThan(6);
});

test('the restaurant moves an order and sees that it worked', async ({
  page,
}) => {
  await signIn(page, 'admin@example.com', '/admin/orders');

  await page
    .getByRole('button', { name: `Actions for ${SEEDED_ORDER}` })
    .click();
  await page.getByRole('menuitem', { name: 'Confirm Order' }).click();
  await expect(page.getByText('Order status updated')).toBeVisible();
  await expect(page.getByText(/is now confirmed/)).toBeVisible();

  await page
    .getByRole('button', { name: `Actions for ${SEEDED_ORDER}` })
    .click();
  await page.getByRole('menuitem', { name: 'View Details' }).click();
  // The order's own copies, not today's menu and address book.
  await expect(page.getByText(ORDERED.dish)).toBeVisible();
  await expect(page.getByText(ORDERED.street)).toBeVisible();
  await page.getByRole('button', { name: 'Update Status' }).click();

  const dialog = page.getByRole('dialog');
  // It used to say Pending here whatever the order was.
  await expect(dialog).toContainText('Confirmed');
  await dialog.getByRole('combobox').click();
  await page.getByRole('option', { name: 'Preparing' }).click();
  await dialog.getByRole('button', { name: 'Update Status' }).click();

  await expect(page.getByText(/is now preparing/)).toBeVisible();
  await expect(page.getByText('Kitchen is preparing your order')).toBeVisible();
  await expect(page.getByText('PREPARING', { exact: true })).toBeVisible();
});
