/**
 * The migration step of a Vercel build. Runs after `next build`, so a build
 * that fails never changes a database.
 *
 * Deliberately does not load `.env`: Vercel supplies the environment, and
 * running `pnpm vercel-build` on a laptop must not migrate whatever `.env`
 * happens to name.
 */
import { execFileSync } from 'node:child_process';

import { planMigration } from './migration-target';

const plan = planMigration(process.env);

if (plan.action === 'fail') {
  console.error(`Migrations refused: ${plan.reason}.`);
  process.exitCode = 1;
} else if (plan.action === 'skip') {
  console.warn(`Migrations skipped: ${plan.reason}.`);
} else {
  console.log(`Migrating the ${process.env.VERCEL_ENV} database: ${plan.host}`);
  try {
    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      env: { ...process.env, DATABASE_URL: plan.url },
      stdio: 'inherit',
    });
  } catch {
    // Prisma has already printed why. Node's own error adds only noise.
    process.exitCode = 1;
  }
}
