'use client';

import { createContext, useContext, type ReactNode } from 'react';

import type { LaunchFeature, LaunchState } from '@/lib/launch';

const LaunchContext = createContext<LaunchState>({
  packages: false,
  subscriptions: false,
  customDomains: false,
});

/** Carries the server's switches to the browser. Mounted in the root layout. */
export function LaunchProvider({
  value,
  children,
}: {
  value: LaunchState;
  children: ReactNode;
}) {
  return (
    <LaunchContext.Provider value={value}>{children}</LaunchContext.Provider>
  );
}

export function useLaunch(): LaunchState {
  return useContext(LaunchContext);
}

/** Whether to show a link or control. The server refuses regardless. */
export function useLaunched(feature: LaunchFeature): boolean {
  return useLaunch()[feature];
}
