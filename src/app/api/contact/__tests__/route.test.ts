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

const sendInquiryNotification = jest.fn().mockResolvedValue(true);
jest.mock('@/lib/notifications', () => ({
  NotificationService: {
    sendInquiryNotification: (...args: unknown[]) =>
      sendInquiryNotification(...args),
  },
}));

import { db } from '@/lib/db';
import { resetMemoryRateLimits } from '@/lib/rate-limit';
import {
  resetDatabase,
  seedFixtures,
  disconnect,
  type Fixtures,
} from '@/test/db';
import { makeRequest, readJson } from '@/test/request';

import { POST as contact } from '../route';

jest.setTimeout(30_000);

let f: Fixtures;

beforeEach(async () => {
  await resetDatabase();
  f = await seedFixtures();
  resetMemoryRateLimits();
  sendInquiryNotification.mockClear();
  afterCallbacks.length = 0;
});

afterAll(disconnect);

const valid = {
  name: 'Ada Okafor',
  email: 'ada@example.com',
  subject: 'Catering for 40 people',
  message: 'Do you cater office events in the west end? Budget is flexible.',
};

async function submit(body: unknown) {
  return readJson(
    await contact(makeRequest('/api/contact', { method: 'POST', body }))
  );
}

describe('POST /api/contact', () => {
  it('persists the enquiry', async () => {
    // The whole point: this route used to log a subject line and discard the
    // message while telling the customer it had been received.
    const { status, body } = await submit(valid);

    expect(status).toBe(201);
    expect(body.success).toBe(true);

    const inquiry = await db.inquiry.findFirstOrThrow();
    expect(inquiry).toMatchObject({
      name: 'Ada Okafor',
      email: 'ada@example.com',
      subject: 'Catering for 40 people',
      status: 'NEW',
      vendorId: f.vendor.id,
    });
    expect(inquiry.message).toContain('cater office events');
  });

  it('emails the store after responding, not during', async () => {
    await submit(valid);

    expect(sendInquiryNotification).not.toHaveBeenCalled();

    await runAfterCallbacks();
    expect(sendInquiryNotification).toHaveBeenCalledTimes(1);
    expect(sendInquiryNotification.mock.calls[0][0]).toMatchObject({
      to: 'test@example.com', // the vendor's businessEmail
    });
  });

  it('keeps the enquiry when the email fails', async () => {
    sendInquiryNotification.mockResolvedValueOnce(false);

    const { status } = await submit(valid);
    await runAfterCallbacks();

    expect(status).toBe(201);
    expect(await db.inquiry.count()).toBe(1);
  });

  it.each([
    ['missing name', { ...valid, name: undefined }],
    ['short name', { ...valid, name: 'A' }],
    ['bad email', { ...valid, email: 'not-an-email' }],
    ['missing subject', { ...valid, subject: undefined }],
    ['short subject', { ...valid, subject: 'hi' }],
    ['short message', { ...valid, message: 'too short' }],
  ])('rejects %s without storing anything', async (_label, body) => {
    const { status } = await submit(body);
    expect(status).toBe(400);
    expect(await db.inquiry.count()).toBe(0);
  });

  it('accepts a message containing the word "script"', async () => {
    // The old suspicious-pattern filter rejected any message matching /script/i,
    // which blocks legitimate mail — "transcript", "prescription", "Scripture".
    const { status } = await submit({
      ...valid,
      message: 'Could you send a transcript of the tasting menu description?',
    });
    expect(status).toBe(201);
  });

  it('stores markup as inert text rather than rejecting the message', async () => {
    const { status } = await submit({
      ...valid,
      message: 'My budget is <b>400</b> dollars for 40 guests, is that enough?',
    });

    expect(status).toBe(201);
    const inquiry = await db.inquiry.findFirstOrThrow();
    expect(inquiry.message).not.toContain('<b>');
  });

  it('rate limits a single client', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) {
      const { status } = await readJson(
        await contact(
          makeRequest('/api/contact', {
            method: 'POST',
            body: { ...valid, subject: `Enquiry number ${i}` },
            clientIp: '198.51.100.200',
          })
        )
      );
      statuses.push(status);
    }

    expect(statuses.filter(s => s === 201)).toHaveLength(5);
    expect(statuses.filter(s => s === 429)).toHaveLength(2);
  });

  it('scopes the enquiry to the requesting vendor', async () => {
    await submit(valid);
    const inquiry = await db.inquiry.findFirstOrThrow();
    expect(inquiry.vendorId).toBe(f.vendor.id);
    expect(inquiry.vendorId).not.toBe(f.otherVendor.id);
  });
});
