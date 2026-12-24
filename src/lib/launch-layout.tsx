import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';

import { isLaunched, type LaunchFeature } from '@/lib/launch';

/** A layout whose pages do not exist until the feature is switched on. */
export function launchLayout(feature: LaunchFeature) {
  return async function LaunchLayout({ children }: { children: ReactNode }) {
    // The switch is read when the page is asked for, not when it is built.
    await connection();
    if (!isLaunched(feature)) notFound();

    return children;
  };
}
