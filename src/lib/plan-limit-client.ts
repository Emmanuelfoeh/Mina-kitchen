import { toast } from 'sonner';

import { RESOURCE_LABELS, type CountedResource } from '@/lib/plans';

/**
 * Turning a 402 into something the vendor can act on.
 *
 * The API answers a plan limit with the numbers — `{ resource, limit, current,
 * plan, upgradeTo }` — precisely so the UI can say "you have 50 of 50 menu
 * items, Professional allows 250" instead of "something went wrong". Nothing
 * was reading them, so every limit landed as a generic error toast and the
 * vendor had no idea what to do next.
 */

export interface PlanLimitBody {
  reason?: string;
  error?: string;
  resource?: CountedResource;
  limit?: number;
  current?: number;
  plan?: string;
  upgradeTo?: string | null;
}

export function isPlanLimit(
  status: number,
  body: unknown
): body is PlanLimitBody {
  return (
    status === 402 &&
    !!body &&
    typeof body === 'object' &&
    (body as PlanLimitBody).reason === 'plan_limit'
  );
}

/** What to tell them, in one sentence they can act on. */
export function planLimitMessage(body: PlanLimitBody): string {
  const label = body.resource
    ? RESOURCE_LABELS[body.resource]
    : 'items on this plan';

  const used =
    body.current !== undefined && body.limit !== undefined
      ? `You're using ${body.current} of ${body.limit} ${label}.`
      : `You've reached your limit for ${label}.`;

  const next = body.upgradeTo
    ? ` The ${titleCase(body.upgradeTo)} plan allows more.`
    : ' Contact support to raise it.';

  return used + next;
}

/**
 * Handle a response that may be a plan limit.
 *
 * Returns whether it was one, so a caller can fall through to its own error
 * handling for everything else rather than swallowing real failures.
 */
export function handlePlanLimit(status: number, body: unknown): boolean {
  if (!isPlanLimit(status, body)) return false;

  toast.error(planLimitMessage(body), {
    duration: 8000,
    // Somewhere to go, not just bad news. Billing is where a plan changes.
    action: {
      label: 'View plans',
      onClick: () => {
        window.location.href = '/admin/settings';
      },
    },
  });

  return true;
}

function titleCase(value: string): string {
  return value.charAt(0) + value.slice(1).toLowerCase();
}
