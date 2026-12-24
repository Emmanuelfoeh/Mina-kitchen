import { expect, test } from '@playwright/test';

import { db } from '@/lib/db';

import { signIn, signInToConsole } from './sign-in';
import { CONSOLE_URL, OPERATOR, STORES } from './stores';

const HOME = `${CONSOLE_URL}/platform`;

test('an operator signs in, looks around and signs out', async ({ page }) => {
  await signInToConsole(page, OPERATOR.email);
  await page.waitForURL(HOME);
  await expect(page.getByText('By status')).toBeVisible();

  // Opening the page afresh used to end at the login page, signed in or not.
  await page.reload();
  await expect(page.getByText('By status')).toBeVisible();
  await expect(page).toHaveURL(HOME);

  await page.getByRole('link', { name: 'Audit log' }).click();
  await expect(page.getByRole('heading', { name: 'Audit log' })).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL(`${HOME}/login`);
  await page.goto(`${HOME}/audit`);
  await expect(page).toHaveURL(/\/platform\/login/);
});

for (const email of ['owner@rival.example.com', 'diner@rival.example.com']) {
  test(`the console refuses ${email}`, async ({ page }) => {
    // They have an account, and the right password.
    await signIn(page, STORES.rival.url, email, '/');

    await signInToConsole(page, email);
    await expect(page.getByText('Invalid email or password')).toBeVisible();

    await page.goto(`${HOME}/audit`);
    await expect(page).toHaveURL(/\/platform\/login/);
    // Nor does the page offer them anywhere else to go.
    await expect(page.getByRole('link', { name: 'Audit log' })).toHaveCount(0);
    await expect(page.getByText('Sign up here')).toHaveCount(0);
  });
}

test('disabling an operator ends their session at the next click', async ({
  page,
}) => {
  await signInToConsole(page, OPERATOR.email);
  await page.waitForURL(HOME);

  const where = { email: OPERATOR.email };
  await db.user.updateMany({ where, data: { disabledAt: new Date() } });
  try {
    await page.getByRole('link', { name: 'Audit log' }).click();
    await page.waitForURL(`${HOME}/login`);
  } finally {
    await db.user.updateMany({ where, data: { disabledAt: null } });
  }
});
