/**
 * @jest-environment node
 */

import { planMigration } from '../../../scripts/migration-target';

const url = (host: string, name = 'app') =>
  `postgresql://owner:placeholder@${host}/${name}?sslmode=require`;

const LIVE = 'ep-live.region.example.com';
const LIVE_POOLED = 'ep-live-pooler.region.example.com';
const BRANCH = 'ep-branch.region.example.com';
const BRANCH_POOLED = 'ep-branch-pooler.region.example.com';

describe('a preview build', () => {
  const preview = { VERCEL_ENV: 'preview', PRODUCTION_DATABASE_HOST: LIVE };

  it('migrates a database of its own', () => {
    expect(
      planMigration({ ...preview, DATABASE_URL: url(BRANCH) })
    ).toMatchObject({ action: 'migrate', host: BRANCH });
  });

  it.each([LIVE, LIVE_POOLED, LIVE.toUpperCase()])(
    'fails when connected to production as %s',
    host => {
      expect(
        planMigration({ ...preview, DATABASE_URL: url(host) }).action
      ).toBe('fail');
    }
  );

  it('recognises production when the setting holds the pooled address', () => {
    expect(
      planMigration({
        VERCEL_ENV: 'preview',
        PRODUCTION_DATABASE_HOST: LIVE_POOLED,
        DATABASE_URL: url(LIVE),
      }).action
    ).toBe('fail');
  });

  it('leaves the database alone when it does not know what production is', () => {
    expect(
      planMigration({ VERCEL_ENV: 'preview', DATABASE_URL: url(BRANCH) }).action
    ).toBe('skip');
  });
});

describe('a production build', () => {
  it('migrates the production database', () => {
    expect(
      planMigration({
        VERCEL_ENV: 'production',
        PRODUCTION_DATABASE_HOST: LIVE,
        DATABASE_URL: url(LIVE_POOLED),
      })
    ).toMatchObject({ action: 'migrate', host: LIVE });
  });

  it('still migrates before PRODUCTION_DATABASE_HOST has been set', () => {
    expect(
      planMigration({ VERCEL_ENV: 'production', DATABASE_URL: url(LIVE) })
        .action
    ).toBe('migrate');
  });

  it('fails when it is connected to some other database', () => {
    expect(
      planMigration({
        VERCEL_ENV: 'production',
        PRODUCTION_DATABASE_HOST: LIVE,
        DATABASE_URL: url(BRANCH),
      }).action
    ).toBe('fail');
  });
});

describe('the direct connection', () => {
  const production = { VERCEL_ENV: 'production' };

  it('is preferred for migrations', () => {
    expect(
      planMigration({
        ...production,
        DATABASE_URL: url(LIVE_POOLED),
        DATABASE_URL_UNPOOLED: url(LIVE),
      })
    ).toMatchObject({ action: 'migrate', url: url(LIVE) });
  });

  it.each([
    ['another host', url(BRANCH)],
    ['another database on the same host', url(LIVE, 'old')],
    ['not an address', 'nonsense'],
  ])('is refused when it is %s', (_, direct) => {
    expect(
      planMigration({
        ...production,
        DATABASE_URL: url(LIVE_POOLED),
        DATABASE_URL_UNPOOLED: direct,
      }).action
    ).toBe('fail');
  });
});

describe('anything unclear', () => {
  it('does nothing outside Vercel', () => {
    expect(planMigration({ DATABASE_URL: url(LIVE) }).action).toBe('skip');
  });

  it.each([undefined, '', 'nonsense'])(
    'fails when DATABASE_URL is %p',
    value => {
      expect(
        planMigration({ VERCEL_ENV: 'production', DATABASE_URL: value }).action
      ).toBe('fail');
    }
  );

  it('refuses a full connection string as the production host', () => {
    const plan = planMigration({
      VERCEL_ENV: 'preview',
      PRODUCTION_DATABASE_HOST: url(LIVE),
      DATABASE_URL: url(BRANCH),
    });

    expect(plan.action).toBe('fail');
    // Reasons are printed in the build log.
    expect(JSON.stringify(plan)).not.toContain('placeholder');
  });

  it.each([
    { VERCEL_ENV: 'preview', DATABASE_URL: url(BRANCH) },
    {
      VERCEL_ENV: 'preview',
      DATABASE_URL: url(LIVE_POOLED),
      PRODUCTION_DATABASE_HOST: LIVE,
    },
    {
      VERCEL_ENV: 'production',
      DATABASE_URL: url(BRANCH_POOLED),
      PRODUCTION_DATABASE_HOST: LIVE,
    },
  ])('never puts a password in a reason', env => {
    const plan = planMigration(env);

    expect(plan.action).not.toBe('migrate');
    expect(JSON.stringify(plan)).not.toContain('placeholder');
  });
});
