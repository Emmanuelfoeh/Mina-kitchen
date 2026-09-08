'use client';

import { useEffect, useState } from 'react';

/**
 * A permanent reminder that this is not your account.
 *
 * The one piece of impersonation that is purely about human error: a support
 * session looks exactly like the vendor's own admin, and an operator who
 * forgets which they are in will eventually do something on the wrong one.
 * Deliberately loud, fixed to the top, and impossible to dismiss.
 */
interface Session {
  actorEmail: string;
  write: boolean;
}

export function ImpersonationBanner() {
  const [session, setSession] = useState<Session | null>(null);
  const [ending, setEnding] = useState(false);

  useEffect(() => {
    let cancelled = false;

    fetch('/api/auth/me')
      .then(response => (response.ok ? response.json() : null))
      .then(body => {
        if (!cancelled && body?.impersonation) setSession(body.impersonation);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  if (!session) return null;

  async function end() {
    setEnding(true);
    try {
      await fetch('/api/platform/impersonate', { method: 'DELETE' });
    } finally {
      // A full reload rather than a router refresh: the session lived in a
      // cookie, and every cached client fetch was made as the vendor.
      window.location.reload();
    }
  }

  return (
    <div className="sticky top-0 z-50 flex flex-wrap items-center justify-between gap-3 bg-amber-500 px-4 py-2 text-sm text-amber-950">
      <p>
        <strong>Support session.</strong> You are viewing this store as its
        owner, signed in as {session.actorEmail}.{' '}
        {session.write ? (
          <span className="font-semibold">Changes you make are real.</span>
        ) : (
          <span>Read-only — changes are blocked.</span>
        )}
      </p>
      <button
        type="button"
        onClick={end}
        disabled={ending}
        className="rounded bg-amber-950 px-3 py-1 font-medium text-amber-50 hover:bg-amber-900 disabled:opacity-60"
      >
        {ending ? 'Ending…' : 'End session'}
      </button>
    </div>
  );
}
