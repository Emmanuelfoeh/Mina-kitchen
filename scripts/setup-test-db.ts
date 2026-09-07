/**
 * Create and migrate the database used by route-handler tests.
 *
 * Those tests run against a real Postgres — the queries under test are the
 * queries that ship — and they truncate between tests, so they must never
 * point at a development database. This creates a sibling `_test` database
 * from DATABASE_URL and writes `.env.test`, which Next loads for `NODE_ENV=test`.
 *
 *   pnpm test:db:setup
 */
import 'dotenv/config';
import { execFileSync } from 'node:child_process';
import { writeFileSync, existsSync, readFileSync } from 'node:fs';
import { Client } from 'pg';

const ENV_TEST = '.env.test';

function testUrlFrom(devUrl: string): { url: string; name: string } {
  const parsed = new URL(devUrl);
  const devName = parsed.pathname.replace(/^\//, '') || 'postgres';
  const name = devName.endsWith('_test') ? devName : `${devName}_test`;
  parsed.pathname = `/${name}`;
  return { url: parsed.toString(), name };
}

async function main(): Promise<void> {
  const devUrl = process.env.DATABASE_URL;
  if (!devUrl) {
    throw new Error('DATABASE_URL is not set — cannot derive a test database.');
  }

  const { url: testUrl, name } = testUrlFrom(devUrl);

  // Connect to the maintenance database to issue CREATE DATABASE.
  const adminUrl = new URL(devUrl);
  adminUrl.pathname = '/postgres';
  adminUrl.search = '';

  const client = new Client({ connectionString: adminUrl.toString() });
  await client.connect();
  try {
    const { rowCount } = await client.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [name]
    );
    if (rowCount === 0) {
      // Identifier can't be parameterised; `name` is derived from our own URL.
      await client.query(`CREATE DATABASE "${name.replace(/"/g, '""')}"`);
      console.log(`Created database ${name}`);
    } else {
      console.log(`Database ${name} already exists`);
    }
  } finally {
    await client.end();
  }

  execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: testUrl },
  });

  const line = `DATABASE_URL="${testUrl}"`;
  const existing = existsSync(ENV_TEST) ? readFileSync(ENV_TEST, 'utf8') : '';
  if (!existing.includes(line)) {
    writeFileSync(ENV_TEST, `${line}\n`);
    console.log(`Wrote ${ENV_TEST}`);
  }

  console.log('Test database ready. Run: pnpm test');
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
