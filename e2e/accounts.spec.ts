import { expect, test } from '@playwright/test';

import { signIn } from './sign-in';
import { FORMER_STAFF, STORES } from './stores';

const { url } = STORES.rival;

test('disabling an account ends its session at the next click', async ({
  page,
  browser,
}) => {
  const theirs = await (await browser.newContext()).newPage();
  await signIn(theirs, url, FORMER_STAFF.email, '/admin/orders');
  await expect(theirs.getByText('RIVAL-1').first()).toBeVisible();

  // The owner opens the person from the list. This page used to say
  // "not found" for everybody.
  await signIn(page, url, 'owner@rival.example.com', '/admin/customers');
  await page
    .getByRole('button', { name: `Actions for ${FORMER_STAFF.name}` })
    .click();
  await page.getByRole('menuitem', { name: 'View Profile' }).click();
  await expect(page.getByText(FORMER_STAFF.email)).toBeVisible();
  await page
    .getByRole('link', { name: 'Edit, disable or change role' })
    .click();
  await page.getByRole('button', { name: 'Disable account' }).click();
  await expect(
    page.getByRole('button', { name: 'Enable account' })
  ).toBeVisible();

  await theirs.getByRole('link', { name: 'Menu', exact: true }).click();
  await theirs.waitForURL(/\/auth\/login/);

  await theirs.getByLabel('Email Address').fill(FORMER_STAFF.email);
  await theirs.getByLabel('Password').fill('TestPass123');
  await theirs.getByRole('button', { name: 'Sign In', exact: true }).click();
  await expect(theirs.getByText(/account has been disabled/)).toBeVisible();

  // Switched back on, they can work again.
  await page.goto(`${url}/admin/customers?`);
  await page
    .getByRole('button', { name: `Actions for ${FORMER_STAFF.name}` })
    .click();
  await page.getByRole('menuitem', { name: 'Enable account' }).click();
  await expect(
    page.getByRole('row', { name: FORMER_STAFF.name }).getByText('Enabled')
  ).toBeVisible();
  await signIn(theirs, url, FORMER_STAFF.email, '/admin/orders');
});

test('a customer’s page shows what they ordered and spent', async ({
  page,
}) => {
  await signIn(page, url, 'owner@rival.example.com', '/admin/customers');
  await page
    .getByRole('button', { name: 'Actions for diner@rival.example.com' })
    .click();
  await page.getByRole('menuitem', { name: 'View Profile' }).click();

  const main = page.getByRole('main').last();
  await expect(main).toContainText('18,000.00');
  await page.getByRole('tab', { name: 'Orders (3)' }).click();
  await expect(main).toContainText('OUT FOR DELIVERY');
  await page.getByRole('link', { name: 'View order' }).first().click();
  await page.waitForURL(/\/admin\/orders\/[^/]+$/);
});
