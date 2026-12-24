/**
 * @jest-environment node
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { NextRequest } from 'next/server';

import { isUnlaunchedApi, launchState } from '@/lib/launch';

import { middleware } from '../../../middleware';

const SWITCHES = [
  'ENABLE_PACKAGES',
  'ENABLE_SUBSCRIPTIONS',
  'ENABLE_CUSTOM_DOMAINS',
];
const everything = (value: string) =>
  SWITCHES.forEach(name => (process.env[name] = value));

const original = { ...process.env };
beforeEach(() => SWITCHES.forEach(name => delete process.env[name]));
afterAll(() => {
  process.env = original;
});

describe('the switches', () => {
  it.each(['', 'false', '1', 'TRUE'])('are off for %p', value => {
    everything(value);
    expect(Object.values(launchState())).toEqual([false, false, false]);
  });

  it('are on only for "true"', () => {
    everything('true');
    expect(Object.values(launchState())).toEqual([true, true, true]);
  });

  it('keep subscriptions off without the packages they are for', () => {
    process.env.ENABLE_SUBSCRIPTIONS = 'true';
    expect(launchState().subscriptions).toBe(false);
  });
});

// Read from disk, so an address added later cannot be left open by accident.
describe('every page and API of a part that is off', () => {
  const app = join(__dirname, '../../app');
  const files = readdirSync(app, { recursive: true, encoding: 'utf8' }).filter(
    file => /(^|[\\/])(packages|subscriptions|domains?)[\\/]/.test(file)
  );
  const address = (file: string) =>
    '/' +
    dirname(file)
      .split(sep)
      .join('/')
      .replace(/\[.+?\]/g, 'x');

  const apis = files.filter(file => /(^|[\\/])route\.ts$/.test(file));
  const pages = files.filter(file => /(^|[\\/])page\.tsx$/.test(file));

  it('was found', () => {
    expect(apis.length).toBeGreaterThanOrEqual(11);
    expect(pages.length).toBeGreaterThanOrEqual(8);
  });

  it.each(apis.map(address))('%s', path => {
    expect(isUnlaunchedApi(path)).toBe(true);
    everything('true');
    expect(isUnlaunchedApi(path)).toBe(false);
  });

  it.each(pages)('%s', page => {
    const layouts: string[] = [];
    for (let dir = dirname(page); dir !== '.'; dir = dirname(dir)) {
      const layout = join(app, dir, 'layout.tsx');
      if (existsSync(layout)) layouts.push(readFileSync(layout, 'utf8'));
    }
    expect(layouts.join()).toContain('launchLayout(');
  });

  it('leaves its neighbours alone', () => {
    for (const path of [
      '/api/admin/vendor',
      '/api/orders',
      '/api/admin/packages-report',
      '/api/platform/metrics',
    ]) {
      expect([path, isUnlaunchedApi(path)]).toEqual([path, false]);
    }
  });
});

describe('middleware', () => {
  const ask = (path: string, host = 'shop.example.test') =>
    middleware(
      new NextRequest(`http://${host}${path}`, {
        method: 'POST',
        headers: { host },
      })
    );

  it('answers 404 for an API that is off, and lets it through when on', async () => {
    expect((await ask('/api/subscriptions')).status).toBe(404);
    expect((await ask('/api/packages/slug/a.png')).status).toBe(404);

    everything('true');
    expect((await ask('/api/subscriptions')).status).toBe(200);
  });

  it('does so on the operator host too', async () => {
    process.env.PLATFORM_ADMIN_HOST = 'admin.example.test';
    const domains = () => ask('/api/platform/domains', 'admin.example.test');

    expect((await domains()).status).toBe(404);
    everything('true');
    expect((await domains()).status).toBe(200);
  });
});
