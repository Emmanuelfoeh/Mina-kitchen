import { expect, test, type Page } from '@playwright/test';

import { signIn } from './sign-in';
import {
  LAUNCHED_PORT,
  PACKAGE,
  PORT,
  SHARED_SLUG,
  STORES,
  storeUrl,
} from './stores';

// Packages, subscriptions and custom domains are built but not ready to offer
// (`src/lib/launch.ts`). Both restaurants have a package on sale.

const status = (page: Page, path: string, method = 'GET') =>
  page.evaluate(
    async ([url, verb]) => (await fetch(url, { method: verb })).status,
    [path, method]
  );

test('what is switched off does not exist', async ({ page }) => {
  const { url } = STORES.rival;
  await signIn(page, url, 'owner@rival.example.com', '/admin');

  for (const [path, method] of [
    ['/api/packages'],
    [`/api/packages/slug/${PACKAGE.slug}`],
    ['/api/admin/packages'],
    ['/api/subscriptions', 'POST'],
    ['/api/admin/vendor/domain', 'POST'],
  ]) {
    expect([path, await status(page, path, method)]).toEqual([path, 404]);
  }
  for (const path of [
    '/packages',
    `/packages/${PACKAGE.slug}`,
    '/subscriptions',
    '/admin/packages',
    '/admin/packages/new',
  ]) {
    const response = await page.goto(url + path);
    expect([path, response?.status()]).toEqual([path, 404]);
    await expect(page.getByText('Page Not Found')).toBeVisible();
  }
});

test('nothing links to it or advertises it', async ({ page }) => {
  test.setTimeout(90_000);
  const { url } = STORES.rival;

  const expectNoTrace = async (address: string) => {
    await page.goto(address);
    // Menus and cards arrive after the page does, so wait until it stops
    // changing. Usage pings never stop, which rules out waiting for silence.
    let before = '';
    await expect
      .poll(
        async () => {
          const now = await page.evaluate(() => document.body.innerHTML.length);
          const settled = String(now) === before;
          before = String(now);
          return settled;
        },
        { intervals: [400] }
      )
      .toBe(true);
    await expect(page.locator('.animate-pulse, .animate-spin')).toHaveCount(0);

    const { hrefs, text } = await page.evaluate(() => ({
      hrefs: [...document.querySelectorAll('a[href]')].map(
        link => link.getAttribute('href') ?? ''
      ),
      text: document.body.innerText,
    }));
    expect(hrefs.length, address).toBeGreaterThan(0);
    expect(
      hrefs.filter(href => /\/(packages|subscriptions|domains)/.test(href)),
      address
    ).toEqual([]);
    expect(text, address).not.toMatch(/\bpackages?\b|(custom|own) domain/i);
  };

  await expectNoTrace(`http://www.e2e.localhost:${PORT}/`);

  // An owner sees every storefront page and every admin page.
  await signIn(page, url, 'owner@rival.example.com', '/admin');
  for (const path of [
    '/',
    '/menu',
    `/menu/items/${SHARED_SLUG}`,
    '/menu/items/not-a-dish',
    '/packages',
    '/about',
    '/contact',
    '/profile',
    '/admin',
    '/admin/dashboard',
    '/admin/orders',
    '/admin/menu',
    '/admin/customers',
    '/admin/settings',
    '/admin/settings/staff',
    '/admin/onboarding',
  ]) {
    await expectNoTrace(url + path);
  }

  const sitemap = await page.evaluate(async () =>
    (await fetch('/sitemap.xml')).text()
  );
  expect(sitemap).toContain('/menu/items/');
  expect(sitemap).not.toContain('/packages');
});

for (const store of ['default', 'rival'] as const) {
  test(`switched on, ${store} shows its own package`, async ({ page }) => {
    const url = storeUrl(store, LAUNCHED_PORT);

    await page.goto(url);
    await page.getByRole('link', { name: 'Choose this package' }).click();
    await page.waitForURL(`${url}/packages/${PACKAGE.slug}`);

    const response = await page.reload();
    expect(response?.status()).toBe(200);
    await expect(
      page.getByRole('heading', { name: PACKAGE.name, level: 1 })
    ).toBeVisible();
    await expect(page.getByRole('main').last()).toContainText(
      PACKAGE.price[store]
    );
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      new RegExp(`//${store}\\.e2e\\.localhost`)
    );

    expect(await status(page, '/api/packages')).toBe(200);
    expect(await status(page, '/api/subscriptions', 'POST')).toBe(401);
  });
}

test('switched on, an owner can open their package', async ({ page }) => {
  const url = storeUrl('rival', LAUNCHED_PORT);
  await signIn(page, url, 'owner@rival.example.com', '/admin/packages');

  const id = await page.evaluate(
    async slug =>
      (await (await fetch(`/api/packages/slug/${slug}`)).json()).data.id,
    PACKAGE.slug
  );
  await page.goto(`${url}/admin/packages/${id}/view`);
  await expect(page.getByRole('main').last()).toContainText('9,000.00');
  await page.goto(`${url}/admin/packages/${id}`);
  await expect(page.getByLabel(/name/i).first()).toHaveValue(PACKAGE.name);

  await page.goto(`${url}/admin/settings`);
  await expect(page.getByText(/custom domain/i).first()).toBeVisible();
});
