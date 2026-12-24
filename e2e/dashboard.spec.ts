import { expect, test } from '@playwright/test';

import { STORES } from './stores';

const { url } = STORES.rival;

// The first screen an owner sees was an error, and the cards on the next one
// all said zero. Rival Kitchen has three orders that no other test touches.
test('an owner sees their own numbers', async ({ page }) => {
  await page.goto(`${url}/auth/login?redirect=/admin`);
  await page.getByLabel('Email Address').fill('owner@rival.example.com');
  await page.getByLabel('Password').fill('TestPass123');
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await page.waitForURL(`${url}/admin`);

  const card = (title: string) =>
    page.getByText(title, { exact: true }).locator('xpath=../..');

  await expect(card('Total Orders')).toContainText('3');
  await expect(card('Total Revenue')).toContainText('12,000');
  await expect(card('Pending Delivery')).toContainText('1 order');
  const main = page.getByRole('main').last();
  await expect(main).toContainText('12,000.00 revenue');
  await expect(main).toContainText('1x Rival Special');
  await expect(main).not.toContainText(/NaN|Failed to load|undefined/);

  await page.getByRole('link', { name: 'View order RIVAL-1' }).click();
  await page.waitForURL(/\/admin\/orders\/[^/]+$/);
  await expect(page.getByText('RIVAL-1').first()).toBeVisible();

  await page.goto(`${url}/admin/orders`);
  await expect(card('Total Orders')).toContainText(/3\s*3 placed today/);
  await expect(card('Pending Orders')).toContainText('1');
  await expect(card('Completed Today')).toContainText(/1\s*of 3 placed today/);
});
