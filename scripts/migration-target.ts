/**
 * Which database a Vercel build may migrate, if any.
 *
 * Every build used to run `prisma migrate deploy` against whatever
 * DATABASE_URL it was given, so opening a pull request could change the
 * production schema. A preview now has to prove it is not looking at
 * production, and it can only do that when it knows what production is.
 */
export type MigrationPlan =
  | { action: 'migrate'; url: string; host: string }
  | { action: 'skip'; reason: string }
  | { action: 'fail'; reason: string };

/**
 * Neon serves one database at two addresses, pooled (`ep-x-pooler.…`) and
 * direct (`ep-x.…`). Comparing them as written would call them different.
 */
function normaliseHost(host: string): string {
  return host
    .toLowerCase()
    .replace(/\.$/, '')
    .replace(/^([^.]+)-pooler\./, '$1.');
}

/** `null` when the address is unusable. Never throws: the error would quote it. */
function parseTarget(url: string | undefined) {
  try {
    const { hostname, pathname } = new URL(url ?? '');
    return hostname ? { host: normaliseHost(hostname), name: pathname } : null;
  } catch {
    return null;
  }
}

export function planMigration(
  env: Record<string, string | undefined>
): MigrationPlan {
  // Vercel reports custom environments such as staging as `preview`, which is
  // the treatment they need: anything that is not production is held to the
  // same rule.
  const environment = env.VERCEL_ENV;
  if (!environment) {
    return {
      action: 'skip',
      reason:
        'this is not a Vercel build. Run `pnpm exec prisma migrate deploy` yourself',
    };
  }

  const app = parseTarget(env.DATABASE_URL);
  if (!app) {
    return {
      action: 'fail',
      reason: `DATABASE_URL is missing or is not a valid address in the ${environment} environment`,
    };
  }

  // Migrations need a direct connection; the pooled one does not hold the
  // session-level lock Prisma takes.
  const url = env.DATABASE_URL_UNPOOLED || env.DATABASE_URL!;
  const target = parseTarget(url);
  if (!target || target.host !== app.host || target.name !== app.name) {
    // What happens when a project moves to a new database and only one of the
    // two variables is updated: the old database would be migrated and the app
    // would run against the new, empty one.
    return {
      action: 'fail',
      reason:
        'DATABASE_URL_UNPOOLED and DATABASE_URL are not the same database. ' +
        'Update both, or remove DATABASE_URL_UNPOOLED',
    };
  }

  const configured = env.PRODUCTION_DATABASE_HOST?.trim();
  if (configured && !/^[a-z0-9.-]+$/i.test(configured)) {
    return {
      action: 'fail',
      reason:
        'PRODUCTION_DATABASE_HOST must be only the host name, with no ' +
        'protocol, user, password, port or database name',
    };
  }
  const productionHost = configured ? normaliseHost(configured) : null;

  if (environment === 'production') {
    if (productionHost && target.host !== productionHost) {
      return {
        action: 'fail',
        reason: `DATABASE_URL points at ${target.host}, but PRODUCTION_DATABASE_HOST is ${productionHost}`,
      };
    }
    return { action: 'migrate', url, host: target.host };
  }

  if (!productionHost) {
    return {
      action: 'skip',
      reason:
        `PRODUCTION_DATABASE_HOST is not set, so this ${environment} build ` +
        `cannot tell whether ${target.host} is the production database`,
    };
  }
  if (target.host === productionHost) {
    return {
      action: 'fail',
      reason: `this ${environment} build is connected to the production database (${target.host}). Give it a database of its own`,
    };
  }
  return { action: 'migrate', url, host: target.host };
}
