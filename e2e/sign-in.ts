import type { Page } from '@playwright/test';

import { CONSOLE_URL } from './stores';

/**
 * Everyone here is a different visitor. From one address, the tests between
 * them would reach the real limit on sign-ins.
 */
async function asNewVisitor(page: Page): Promise<void> {
  const part = () => Math.floor(Math.random() * 256);
  await page.setExtraHTTPHeaders({
    'x-forwarded-for': `10.${part()}.${part()}.${part()}`,
  });
}

async function submit(page: Page, email: string): Promise<void> {
  await page.getByLabel('Email Address').fill(email);
  await page.getByLabel('Password').fill('TestPass123');
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
}

/** Sign in at a restaurant and land on `path`. */
export async function signIn(
  page: Page,
  store: string,
  email: string,
  path: string
): Promise<void> {
  await asNewVisitor(page);
  await page.goto(`${store}/auth/login?redirect=${path}`);
  await submit(page, email);
  await page.waitForURL(`${store}${path}`);
}

/** Try to sign in at the operator console. It may well refuse. */
export async function signInToConsole(
  page: Page,
  email: string
): Promise<void> {
  await asNewVisitor(page);
  await page.goto(`${CONSOLE_URL}/platform`);
  await page.waitForURL(/\/platform\/login/);
  await submit(page, email);
}
