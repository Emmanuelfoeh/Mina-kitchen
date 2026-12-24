import { existsSync, readFileSync } from 'node:fs';

import { defineConfig, devices } from '@playwright/test';
import { config as loadEnv, parse } from 'dotenv';

import { LAUNCHED_PORT, PORT, storeUrl } from './e2e/stores';

// The same database the Jest suite uses. `pnpm test:db:setup` creates it.
loadEnv({ path: '.env.test', quiet: true });

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('No test database. Run `pnpm test:db:setup` first.');
}

const SERVER_LOG = 'test-results/server.log';

/**
 * Every setting in the developer's own env files, blanked.
 *
 * Next loads those files into any build or server it starts, which would hand
 * the tests real email, payment, storage and analytics credentials. It never
 * overwrites a variable that already exists, so an empty value keeps them out.
 */
const blanked = Object.fromEntries(
  ['.env', '.env.local', '.env.production', '.env.production.local']
    .filter(existsSync)
    .flatMap(file => Object.keys(parse(readFileSync(file))))
    .filter(key => key !== 'NODE_ENV')
    .map(key => [key, ''])
);

const serverEnv = {
  ...blanked,
  DATABASE_URL: databaseUrl,
  JWT_SECRET: 'e2e-placeholder-not-used-outside-these-tests',
  RATE_LIMIT_FORCE_MEMORY: '1',
  NEXT_PUBLIC_BASE_URL: storeUrl('default'),
  PLATFORM_ADMIN_HOST: 'admin.e2e.localhost',
  PLATFORM_MARKETING_HOST: 'www.e2e.localhost',
};

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  // One database, so one test at a time.
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never' }]]
    : [['list']],
  use: { ...devices['Desktop Chrome'], trace: 'retain-on-failure' },
  // Started in order, so the second one runs the build the first one made.
  webServer: [
    {
      // The production build, on purpose. `next dev` renders every page on
      // demand, which hid dish pages that answered 500 once built.
      // The build alone prints about a thousand lines, so output goes to a file
      // and is shown only when the server does not come up.
      command:
        `mkdir -p test-results && (pnpm build && pnpm exec next start -p ${PORT})` +
        ` > ${SERVER_LOG} 2>&1 || (tail -40 ${SERVER_LOG} >&2; exit 1)`,
      url: `http://127.0.0.1:${PORT}/api/health`,
      timeout: 240_000,
      // A server left over from an earlier run would be testing an old build.
      reuseExistingServer: false,
      env: serverEnv,
    },
    {
      command: `pnpm exec next start -p ${LAUNCHED_PORT}`,
      url: `http://127.0.0.1:${LAUNCHED_PORT}/api/health`,
      reuseExistingServer: false,
      env: {
        ...serverEnv,
        ENABLE_PACKAGES: 'true',
        ENABLE_SUBSCRIPTIONS: 'true',
        ENABLE_CUSTOM_DOMAINS: 'true',
      },
    },
  ],
});
