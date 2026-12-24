/**
 * Parts of the product that are built but not ready to be offered.
 *
 * Each is off unless its variable is exactly `true`. Off means it does not
 * exist: its pages and API answer 404, and nothing links to it or advertises
 * it. This is one switch for the whole platform. What a restaurant's plan
 * includes is `plans.ts`.
 *
 * Pure, and read on every call, so middleware can use it and a deployment can
 * change it without a code change. Browser code cannot read these variables:
 * use `useLaunched()`.
 */
export type LaunchFeature = 'packages' | 'subscriptions' | 'customDomains';

export type LaunchState = Readonly<Record<LaunchFeature, boolean>>;

export function launchState(): LaunchState {
  const packages = process.env.ENABLE_PACKAGES === 'true';

  return {
    packages,
    // A subscription is to a package.
    subscriptions: packages && process.env.ENABLE_SUBSCRIPTIONS === 'true',
    customDomains: process.env.ENABLE_CUSTOM_DOMAINS === 'true',
  };
}

export function isLaunched(feature: LaunchFeature): boolean {
  return launchState()[feature];
}

const API_PATHS: Record<LaunchFeature, readonly string[]> = {
  packages: ['/api/packages', '/api/admin/packages'],
  subscriptions: ['/api/subscriptions'],
  customDomains: ['/api/admin/vendor/domain', '/api/platform/domains'],
};

/** Whether this address belongs to an API that is switched off. */
export function isUnlaunchedApi(pathname: string): boolean {
  const state = launchState();

  return (Object.keys(API_PATHS) as LaunchFeature[]).some(
    feature =>
      !state[feature] &&
      API_PATHS[feature].some(
        path => pathname === path || pathname.startsWith(`${path}/`)
      )
  );
}
