'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

type InvitableRole = 'VENDOR_STAFF' | 'VENDOR_OWNER';

interface Invitation {
  id: string;
  email: string;
  role: InvitableRole;
  expiresAt: string;
  createdAt: string;
  expired: boolean;
}

const ROLE_LABELS: Record<InvitableRole, string> = {
  VENDOR_STAFF: 'Staff',
  VENDOR_OWNER: 'Owner',
};

const ROLE_HELP: Record<InvitableRole, string> = {
  VENDOR_STAFF: 'Orders and menu availability — the day-to-day.',
  VENDOR_OWNER: 'Everything, including staff, branding and billing.',
};

export function StaffInvitations() {
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<InvitableRole>('VENDOR_STAFF');
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/admin/staff/invitations');
      const body = await response.json();
      if (!response.ok) {
        toast.error(body.error ?? 'Could not load invitations');
        return;
      }
      setInvitations(body.data.invitations);
    } catch {
      toast.error('Could not load invitations');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    load();
  }, [load]);

  async function invite(event: React.FormEvent) {
    event.preventDefault();
    setSending(true);

    try {
      const response = await fetch('/api/admin/staff/invitations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, role }),
      });
      const body = await response.json();

      if (!response.ok) {
        // 502 means the row exists but the email did not go out — worth
        // saying plainly, because the invitee is waiting on a mail that never
        // arrived and nothing else in the UI would reveal that.
        toast.error(
          body.hint ? `${body.error}. ${body.hint}` : (body.error ?? 'Failed')
        );
        await load();
        return;
      }

      toast.success(body.message ?? 'Invitation sent');
      setEmail('');
      await load();
    } catch {
      toast.error('Could not send the invitation');
    } finally {
      setSending(false);
    }
  }

  async function revoke(invitation: Invitation) {
    try {
      const response = await fetch(
        `/api/admin/staff/invitations/${invitation.id}`,
        { method: 'DELETE' }
      );
      const body = await response.json();

      if (!response.ok) {
        toast.error(body.error ?? 'Could not revoke');
        return;
      }

      toast.success('Invitation revoked');
      await load();
    } catch {
      toast.error('Could not revoke');
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Invite a colleague</CardTitle>
          <CardDescription>
            They’ll get an email, prove the address is theirs, and choose their
            own password. You never see it.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={invite} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-[1fr_200px]">
              <div className="space-y-2">
                <Label htmlFor="invite-email">Email address</Label>
                <Input
                  id="invite-email"
                  type="email"
                  required
                  placeholder="chef@example.com"
                  value={email}
                  onChange={event => setEmail(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="invite-role">Role</Label>
                <Select
                  value={role}
                  onValueChange={value => setRole(value as InvitableRole)}
                >
                  <SelectTrigger id="invite-role">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="VENDOR_STAFF">Staff</SelectItem>
                    <SelectItem value="VENDOR_OWNER">Owner</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <p className="text-sm text-gray-600">{ROLE_HELP[role]}</p>

            <div className="flex justify-end">
              <Button type="submit" disabled={sending || !email}>
                {sending ? 'Sending…' : 'Send invitation'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Pending invitations</CardTitle>
          <CardDescription>
            Not yet accepted. Revoking one stops its link working immediately.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading && <p className="text-sm text-gray-500">Loading…</p>}
          {!loading && invitations.length === 0 && (
            <p className="text-sm text-gray-500">No invitations outstanding.</p>
          )}
          {!loading && invitations.length > 0 && (
            <ul className="divide-y divide-gray-100">
              {invitations.map(invitation => (
                <li
                  key={invitation.id}
                  className="flex items-center justify-between gap-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-gray-900">
                      {invitation.email}
                    </p>
                    <p className="text-sm text-gray-500">
                      {ROLE_LABELS[invitation.role]} ·{' '}
                      {invitation.expired ? (
                        <span className="text-red-600">
                          expired{' '}
                          {new Date(invitation.expiresAt).toLocaleDateString()}
                        </span>
                      ) : (
                        <>
                          expires{' '}
                          {new Date(invitation.expiresAt).toLocaleDateString()}
                        </>
                      )}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => revoke(invitation)}
                  >
                    Revoke
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
