'use client';

import { useCapabilities } from '@/hooks/use-capabilities';
import type { Capability } from '@/lib/permissions';

/**
 * Shows a control only to people it will work for. Presentation only: the
 * server checks again.
 */
export function IfCan({
  capability,
  children,
}: {
  capability: Capability;
  children: React.ReactNode;
}) {
  return useCapabilities().can(capability) ? children : null;
}
