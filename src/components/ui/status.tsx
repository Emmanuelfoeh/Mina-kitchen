import type { LucideIcon } from 'lucide-react';
import {
  AlertTriangle,
  Check,
  CircleDashed,
  Clock,
  Info,
  Pause,
  X,
} from 'lucide-react';

import { cn } from '@/lib/utils';

/**
 * State, shown as a shape and a word — never as a colour alone.
 *
 * This is not a stylistic preference. Running the platform's lifecycle colours
 * through a CVD simulation put **active (`#0f7a3d`) and suspended (`#b3261e`)
 * at ΔE 4.1 under deuteranopia** — for a red-green colourblind operator those
 * two dots are the same dot, and "which of my restaurants is switched off" is
 * exactly the question this list exists to answer. Roughly one in twelve men
 * reads the screen that way.
 *
 * So every status here carries an icon whose silhouette differs from the
 * others, plus its label in ink. The colour is reinforcement for everyone
 * else. It also settles the contrast problem for free: `--warning` measures
 * 1.8:1 against a light surface and could never be the only signal.
 *
 * Status colours are fixed platform-wide and are never vendor-tinted. A
 * restaurant whose brand is red must not make every success read as a failure.
 */

export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

const TONES: Record<
  StatusTone,
  { icon: LucideIcon; pill: string; dot: string; text: string }
> = {
  success: {
    icon: Check,
    pill: 'bg-success-subtle border-success-border text-success-fg',
    dot: 'bg-success',
    text: 'text-success-fg',
  },
  warning: {
    icon: AlertTriangle,
    pill: 'bg-warning-subtle border-warning-border text-warning-fg',
    dot: 'bg-warning',
    text: 'text-warning-fg',
  },
  danger: {
    icon: Pause,
    pill: 'bg-danger-subtle border-danger-border text-danger-fg',
    dot: 'bg-danger',
    text: 'text-danger-fg',
  },
  info: {
    icon: Clock,
    pill: 'bg-info-subtle border-info-border text-info-fg',
    dot: 'bg-info',
    text: 'text-info-fg',
  },
  neutral: {
    icon: CircleDashed,
    pill: 'bg-muted border-border text-muted-foreground',
    dot: 'bg-gray-400',
    text: 'text-muted-foreground',
  },
};

/** Icons available to callers that want a silhouette other than the default. */
export const StatusIcons = {
  Check,
  Clock,
  AlertTriangle,
  Pause,
  CircleDashed,
  Cancelled: X,
  Info,
} as const;

interface StatusProps {
  tone: StatusTone;
  children: React.ReactNode;
  /**
   * Override the tone's default silhouette.
   *
   * Two states can legitimately share a tone — `PENDING_VERIFICATION` and
   * `CANCELLED` are both inert — and when they appear in the same list they
   * still need to be told apart by shape.
   */
  icon?: LucideIcon;
  className?: string;
}

/** A bordered pill. Use where the state is the row's headline. */
export function StatusPill({ tone, children, icon, className }: StatusProps) {
  const spec = TONES[tone];
  const Icon = icon ?? spec.icon;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold',
        spec.pill,
        className
      )}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      {children}
    </span>
  );
}

/** Icon plus label, no chrome. Use inside dense tables. */
export function StatusLabel({ tone, children, icon, className }: StatusProps) {
  const spec = TONES[tone];
  const Icon = icon ?? spec.icon;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 text-sm font-medium',
        spec.text,
        className
      )}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      {children}
    </span>
  );
}

/**
 * A dot plus label.
 *
 * The dot alone is never enough — the label is a required child, not an
 * optional one, which is what keeps the CVD problem above from coming back
 * the next time someone wants a tidier row.
 */
export function StatusDot({ tone, children, className }: StatusProps) {
  const spec = TONES[tone];

  return (
    <span className={cn('inline-flex items-center gap-2 text-sm', className)}>
      <span
        className={cn('size-2 shrink-0 rounded-full', spec.dot)}
        aria-hidden="true"
      />
      {children}
    </span>
  );
}
