/**
 * @jest-environment node
 */

jest.mock('next/headers', () => ({
  headers: async () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/test/request').currentTestHeaders(),
}));

const afterCallbacks: Array<() => unknown> = [];
jest.mock('next/server', () => {
  const actual = jest.requireActual('next/server');
  return { ...actual, after: (fn: () => unknown) => afterCallbacks.push(fn) };
});

async function runAfterCallbacks(): Promise<void> {
  await Promise.all(afterCallbacks.splice(0).map(fn => fn()));
}

import { resetMemoryRateLimits } from '@/lib/rate-limit';
import { resetDatabase, seedFixtures, disconnect } from '@/test/db';
import { makeRequest, readJson } from '@/test/request';

import { POST as track, OPTIONS as preflight } from '../route';

jest.setTimeout(30_000);

const fetchMock = jest.fn();

beforeEach(async () => {
  await resetDatabase();
  await seedFixtures();
  resetMemoryRateLimits();
  afterCallbacks.length = 0;
  fetchMock.mockReset().mockResolvedValue({ ok: true });
  global.fetch = fetchMock as unknown as typeof fetch;
  delete process.env.ANALYTICS_WEBHOOK_URL;
  delete process.env.ANALYTICS_WEBHOOK_TOKEN;
});

afterAll(disconnect);

const valid = {
  event: 'add_to_cart',
  category: 'ecommerce',
  action: 'add',
  label: 'Jollof Rice',
  value: 18,
  session_id: 'sess_1',
  page_url: 'https://example.com/menu',
};

async function send(body: unknown, clientIp?: string) {
  return readJson(
    await track(
      makeRequest('/api/analytics', { method: 'POST', body, clientIp })
    )
  );
}

describe('POST /api/analytics', () => {
  it('accepts a well-formed event', async () => {
    const { status, body } = await send(valid);
    expect(status).toBe(202);
    expect(body.success).toBe(true);
  });

  it.each([
    ['missing event', { ...valid, event: undefined }],
    ['missing category', { ...valid, category: undefined }],
    ['missing action', { ...valid, action: undefined }],
    ['empty event', { ...valid, event: '' }],
    ['oversized event name', { ...valid, event: 'x'.repeat(65) }],
    ['oversized label', { ...valid, label: 'x'.repeat(201) }],
    ['oversized page_url', { ...valid, page_url: 'x'.repeat(2049) }],
    ['non-numeric value', { ...valid, value: 'lots' }],
  ])('rejects %s', async (_label, body) => {
    // The old handler cast the body to a type with three truthiness checks and
    // no bounds at all.
    const { status } = await send(body);
    expect(status).toBe(400);
  });

  it('rate limits a single client', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 125; i++) {
      const { status } = await send(valid, '198.51.100.210');
      statuses.push(status);
    }
    expect(statuses.filter(s => s === 202)).toHaveLength(120);
    expect(statuses.filter(s => s === 429)).toHaveLength(5);
  });
});

describe('webhook forwarding', () => {
  it('does not call out when no webhook is configured', async () => {
    await send(valid);
    await runAfterCallbacks();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('forwards after the response, with a timeout', async () => {
    process.env.ANALYTICS_WEBHOOK_URL = 'https://sink.example.com/events';

    await send(valid);
    // Nothing during the request — the browser must not wait on a third party.
    expect(fetchMock).not.toHaveBeenCalled();

    await runAfterCallbacks();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://sink.example.com/events');
    // Without a signal a hanging sink held the invocation open per event.
    expect((init as RequestInit).signal).toBeInstanceOf(AbortSignal);
  });

  it('sends the token only when one is set', async () => {
    process.env.ANALYTICS_WEBHOOK_URL = 'https://sink.example.com/events';
    await send(valid);
    await runAfterCallbacks();
    expect(
      (fetchMock.mock.calls[0][1] as RequestInit).headers
    ).not.toHaveProperty('Authorization');

    fetchMock.mockClear();
    process.env.ANALYTICS_WEBHOOK_TOKEN = 'secret';
    await send(valid);
    await runAfterCallbacks();
    expect((fetchMock.mock.calls[0][1] as RequestInit).headers).toMatchObject({
      Authorization: 'Bearer secret',
    });
  });

  it('still returns success when the webhook fails', async () => {
    process.env.ANALYTICS_WEBHOOK_URL = 'https://sink.example.com/events';
    fetchMock.mockRejectedValueOnce(new Error('timeout'));

    const { status } = await send(valid);
    await expect(runAfterCallbacks()).resolves.toBeUndefined();
    expect(status).toBe(202);
  });
});

describe('OPTIONS /api/analytics', () => {
  it('does not answer with a wildcard origin', async () => {
    // The previous handler returned `Access-Control-Allow-Origin: *`.
    const response = await preflight(
      makeRequest('/api/analytics', {
        method: 'OPTIONS',
        headers: { origin: 'https://evil.example.com' },
      })
    );
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('allows the tenant’s own origin', async () => {
    const response = await preflight(
      makeRequest('/api/analytics', {
        method: 'OPTIONS',
        headers: { origin: 'http://localhost:3000' },
      })
    );
    expect(response.headers.get('access-control-allow-origin')).toBe(
      'http://localhost:3000'
    );
  });

  it('varies on Origin so the answer is not cached across sites', async () => {
    const response = await preflight(
      makeRequest('/api/analytics', {
        method: 'OPTIONS',
        headers: { origin: 'https://evil.example.com' },
      })
    );
    expect(response.headers.get('vary')).toBe('Origin');
  });
});
