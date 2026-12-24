import { expect, test } from '@playwright/test';

import { RIVAL_ONLY_SLUG, SHARED_SLUG, STORES } from './stores';

for (const [key, other] of [
  ['default', 'rival'],
  ['rival', 'default'],
] as const) {
  const store = STORES[key];

  test(`${store.name} serves its own version of a dish`, async ({ page }) => {
    const response = await page.goto(`${store.url}/menu/items/${SHARED_SLUG}`);

    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle(new RegExp(store.name));
    await expect(
      page.getByRole('heading', { level: 1, name: 'Smokey Jollof Rice' })
    ).toBeVisible();

    const dish = page.getByRole('main', { name: 'Product details' });
    await expect(dish).toContainText(store.description);
    await expect(dish).toContainText(store.price);
    // Both restaurants use this slug, so this is where a mix-up would show.
    await expect(dish).not.toContainText(STORES[other].description);
  });
}

test('a dish is not found on a restaurant that does not sell it', async ({
  page,
}) => {
  const path = `/menu/items/${RIVAL_ONLY_SLUG}`;

  expect((await page.goto(STORES.rival.url + path))?.status()).toBe(200);
  expect((await page.goto(STORES.default.url + path))?.status()).toBe(404);
});

test('a customer opens a dish from the menu and adds it to the cart', async ({
  page,
}) => {
  await page.goto(`${STORES.default.url}/menu`);
  // Jollof is first on the menu and needs a pepper level, so it has no
  // one-click button: ordering it means opening its page.
  await page.getByRole('button', { name: 'Customize & Add' }).first().click();
  await expect(page).toHaveURL(new RegExp(`/menu/items/${SHARED_SLUG}$`));

  const addToCart = page.getByRole('region', { name: 'Add to cart' });
  await expect(
    addToCart.getByRole('button', { name: /^add to cart/i })
  ).toBeDisabled();
  await page.getByRole('radio', { name: /^hot/i }).click();
  await addToCart.getByRole('button', { name: /^add 1 item to cart/i }).click();

  await page
    .getByRole('button', { name: /^shopping cart with 1 item/i })
    .click();
  const cart = page.getByRole('dialog', { name: 'Your Cart' });
  await expect(cart).toContainText('Smokey Jollof Rice');
  // 18.00 for the dish and 1.50 for the hot pepper.
  await expect(cart).toContainText('19.50');
});
