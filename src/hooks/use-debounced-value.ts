'use client';

import { useEffect, useState } from 'react';

/**
 * A value that settles before anyone acts on it.
 *
 * Used by the admin's order search so a query is not fired per keystroke —
 * "ORD-1042" would otherwise be eight requests, seven of them already stale by
 * the time they land, and the last one not necessarily last to return.
 *
 * The update is scheduled rather than performed during the effect, which is
 * what keeps it clear of the React Compiler's synchronous-setState rule.
 */
export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [settled, setSettled] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return settled;
}
