import type { Page } from '@playwright/test';

/** Sign in at a restaurant and land on `path`. */
export async function signIn(
  page: Page,
  store: string,
  email: string,
  path: string
): Promise<void> {
  // Everyone here is a different visitor. From one address, the tests between
  // them would reach the real limit on sign-ins.
  const part = () => Math.floor(Math.random() * 256);
  await page.setExtraHTTPHeaders({
    'x-forwarded-for': `10.${part()}.${part()}.${part()}`,
  });

  await page.goto(`${store}/auth/login?redirect=${path}`);
  await page.getByLabel('Email Address').fill(email);
  await page.getByLabel('Password').fill('TestPass123');
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await page.waitForURL(`${store}${path}`);
}
