import 'dotenv/config';

import { runBillingSweep } from '@/lib/billing/sweep';
import { closeDb } from '@/lib/db';

/**
 * Apply the status changes that a passing date causes.
 *
 * Trials that ended unpaid, grace periods that ran out, cancellations reaching
 * the date they were paid through. Nothing else notices these, because no
 * request arrives when a deadline passes.
 *
 * Idempotent — run it as often as you like. Once an hour from cron is plenty.
 *
 *   pnpm billing:sweep
 */
async function main() {
  const result = await runBillingSweep();

  console.log(`Trials expired:          ${result.trialExpired.length}`);
  console.log(`Grace periods expired:   ${result.graceExpired.length}`);
  console.log(
    `Cancellations effected:  ${result.cancellationTookEffect.length}`
  );

  const total =
    result.trialExpired.length +
    result.graceExpired.length +
    result.cancellationTookEffect.length;

  if (total === 0) console.log('Nothing to do.');
}

main()
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(closeDb);
