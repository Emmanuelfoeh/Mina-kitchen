import { expect, test, type Page } from '@playwright/test';

import { signIn } from './sign-in';
import { DAILY, SHARED_SLUG, STORES } from './stores';

const { url } = STORES.rival;

const row = (page: Page) => page.getByRole('row', { name: DAILY.name });

test('staff take a dish off sale, and put it back', async ({
  page,
  browser,
}) => {
  const visitor = await browser.newContext();
  const customer = await visitor.newPage();
  const dishPage = `${url}/menu/items/${DAILY.slug}`;
  const add = customer.getByRole('button', { name: /^add 1 item to cart/i });

  await signIn(page, url, 'staff@rival.example.com', '/admin/menu');
  await expect(row(page)).toContainText('Active');
  // Staff cannot change the dish itself, so they are not offered it.
  await expect(page.getByRole('link', { name: 'Add Item' })).toHaveCount(0);
  await customer.goto(dishPage);
  await expect(add).toBeEnabled();

  const soldOut = page.getByRole('switch', {
    name: `${DAILY.name} is sold out`,
  });
  await soldOut.click();
  await expect(page.getByText(`${DAILY.name} is now sold out.`)).toBeVisible();
  await expect(soldOut).toBeEnabled();
  await expect(soldOut).toBeChecked();

  await customer.reload();
  await expect(customer.getByText('Sold Out').first()).toBeVisible();
  await expect(add).toHaveCount(0);
  await customer.goto(`${url}/menu`);
  await expect(customer.getByText('Rival Special').first()).toBeVisible();
  await expect(customer.getByText(DAILY.name)).toHaveCount(0);

  await soldOut.click();
  await expect(page.getByText(`${DAILY.name} is now active.`)).toBeVisible();
  await customer.goto(dishPage);
  await expect(add).toBeEnabled();

  await page.getByRole('button', { name: `Actions for ${DAILY.name}` }).click();
  await expect(page.getByRole('menuitem', { name: 'Delete' })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Deactivate' }).click();
  await expect(row(page)).toContainText('Inactive');
  await expect(soldOut).toHaveCount(0);
  await page.getByRole('button', { name: `Actions for ${DAILY.name}` }).click();
  await page.getByRole('menuitem', { name: 'Activate' }).click();
  await expect(soldOut).toBeVisible();

  await visitor.close();
});

test('the admin fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await signIn(page, url, 'staff@rival.example.com', '/admin/menu');

  const soldOut = page.getByRole('switch', {
    name: `${DAILY.name} is sold out`,
  });
  await soldOut.scrollIntoViewIfNeeded();
  await expect(soldOut).toBeInViewport({ ratio: 1 });

  for (const path of ['/admin/menu', '/admin/orders', '/admin']) {
    await page.goto(url + path);
    await expect(
      page.getByRole('main').last().getByRole('table')
    ).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});

test('an owner filters the menu, and an edit keeps the tags', async ({
  page,
}) => {
  await signIn(page, url, 'owner@rival.example.com', '/admin/menu');
  await expect(row(page)).toContainText(DAILY.tag);

  const category = page.getByRole('combobox').first();
  await category.click();
  await page.getByRole('option', { name: 'Drinks' }).click();
  await expect(page.getByText('No menu items found')).toBeVisible();
  await category.click();
  await page.getByRole('option', { name: 'All Categories' }).click();

  await page.getByRole('button', { name: `Actions for ${DAILY.name}` }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await expect(page.getByText(DAILY.tag, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^(update|save)/i }).click();
  await page.waitForURL(`${url}/admin/menu`);

  await expect(async () => {
    await page.reload();
    await expect(row(page)).toContainText(DAILY.tag);
  }).toPass();
});

test('another restaurant’s dish cannot be opened in the admin', async ({
  page,
  context,
}) => {
  const other = STORES.default;
  const { data } = await (
    await page.request.get(`${other.url}/api/menu/items`)
  ).json();
  const theirs = data.find((dish: { slug: string }) => {
    return dish.slug === SHARED_SLUG;
  }).id as string;

  await signIn(page, url, 'owner@rival.example.com', '/admin/menu');
  await page.getByRole('button', { name: `Actions for ${DAILY.name}` }).click();
  await page.getByRole('menuitem', { name: 'View Details' }).click();
  await expect(page.getByText('Menu Item Details')).toBeVisible();

  // The rival's sign-in, sent to the other restaurant's own address as well.
  const session = (await context.cookies()).find(
    ({ name }) => name === 'auth-token'
  )!;
  await context.addCookies([
    {
      name: session.name,
      value: session.value,
      url: other.url,
      httpOnly: true,
    },
  ]);

  for (const store of [url, other.url]) {
    for (const view of ['view', 'edit']) {
      // Asked directly: a browser would also sign them out and move on.
      const response = await page.request.get(
        `${store}/admin/menu/${theirs}/${view}`
      );
      expect(response.status(), `${store} ${view}`).toBe(404);
      expect(await response.text()).not.toContain(other.description);
    }
  }
});
