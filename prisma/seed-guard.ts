/** Hosts that can only be a database on this machine. */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '']);

/**
 * Why the seed must not run here, or `null` when it may.
 *
 * The seed creates a restaurant owner whose password is written in this
 * repository, so running it against a hosted database publishes an admin login.
 * Checking for "production" is not enough: seeding a hosted database is
 * normally done from a laptop, where NODE_ENV says nothing of the kind. The
 * address being written to is what matters.
 */
export function seedRefusal(
  env: Record<string, string | undefined>
): string | null {
  if (env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production') {
    return 'this is a production environment';
  }

  let host: string;
  try {
    host = new URL(env.DATABASE_URL ?? '').hostname;
  } catch {
    return 'DATABASE_URL is missing or is not a valid address';
  }

  return LOCAL_HOSTS.has(host.toLowerCase())
    ? null
    : `DATABASE_URL points at ${host}, which is not this machine`;
}
