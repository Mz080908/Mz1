import { useState, type FormEvent } from 'react';
import { Ban, CheckCircle2, Plus, Shield, UserCog } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLoad } from '../lib/data';
import { errorCode, supabase } from '../lib/supabase';
import { errorMessage, useI18n } from '../lib/i18n';
import { formatDate } from '../lib/date';
import type { AdminUser, Invitation, Role } from '../lib/types';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  PageHeader,
  Select,
  Spinner,
  useToast,
} from '../components/ui';

interface AdminData {
  users: AdminUser[];
  invitations: Invitation[];
}

export default function AdminPage() {
  const { profile, settings } = useAuth();
  const { t, lang } = useI18n();
  const { toast } = useToast();
  const uid = profile?.id ?? '';
  const tz = settings?.timezone ?? 'UTC';
  const calendar = settings?.calendar_type ?? 'gregorian';
  const dateOpts = { tz, calendar, lang };
  const isAdmin = profile?.role === 'admin';

  const { data, loading, error, reload } = useLoad<AdminData>(async () => {
    if (!isAdmin) return { users: [], invitations: [] };
    const [usersRes, invitationsRes] = await Promise.all([
      supabase.rpc('admin_list_users'),
      supabase.from('invitations').select('*').order('created_at', { ascending: false }).limit(200),
    ]);
    if (usersRes.error) throw usersRes.error;
    if (invitationsRes.error) throw invitationsRes.error;
    return {
      users: (usersRes.data ?? []) as AdminUser[],
      invitations: (invitationsRes.data ?? []) as Invitation[],
    };
  }, [isAdmin, uid]);

  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('user');
  const [days, setDays] = useState('7');
  const [busy, setBusy] = useState<string | null>(null);

  if (!isAdmin) {
    return (
      <div>
        <PageHeader title={t('admin.title')} subtitle={t('admin.subtitle')} />
        <EmptyState title={t('admin.adminOnly')} hint={t('admin.adminOnlyDesc')} />
      </div>
    );
  }
  if (loading && !data) {
    return (
      <div className="flex items-center gap-2 py-16 text-sm text-soft">
        <Spinner /> {t('common.loading')}
      </div>
    );
  }
  if (error || !data) {
    return <ErrorBox message={t('common.error')} onRetry={reload} retryLabel={t('common.retry')} />;
  }

  const { users, invitations } = data;
  const fail = (err: unknown) => toast(errorMessage(t, errorCode(err)), 'error');
  const roleLabel = (value: Role) => (value === 'admin' ? t('admin.adminRole') : t('admin.userRole'));

  const createInvitation = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const expires = Number(days);
    if (!email.trim()) {
      toast(t('common.required'), 'error');
      return;
    }
    if (!Number.isInteger(expires) || expires < 1 || expires > 30) {
      toast(t('exams.validNumbers'), 'error');
      return;
    }
    setBusy('invite');
    const { error: rpcError } = await supabase.rpc('admin_create_invitation', {
      p_email: email.trim().toLowerCase(),
      p_role: role,
      p_expires_days: expires,
    });
    setBusy(null);
    if (rpcError) return fail(rpcError);
    setEmail('');
    setRole('user');
    setDays('7');
    toast(t('admin.invitedToast'));
    reload();
  };

  const revokeInvitation = async (invitation: Invitation) => {
    if (busy) return;
    if (!window.confirm(t('admin.revokeConfirm'))) return;
    setBusy(`revoke-${invitation.id}`);
    const { error: rpcError } = await supabase.rpc('admin_revoke_invitation', { p_invitation_id: invitation.id });
    setBusy(null);
    if (rpcError) return fail(rpcError);
    toast(t('admin.revokedToast'));
    reload();
  };

  const setAccountStatus = async (user: AdminUser, status: 'active' | 'suspended') => {
    if (busy) return;
    if (status === 'suspended' && !window.confirm(t('admin.suspendConfirm', { name: user.display_name || user.email }))) return;
    setBusy(`status-${user.id}`);
    const { error: rpcError } = await supabase.rpc('admin_set_account_status', { p_user_id: user.id, p_status: status });
    setBusy(null);
    if (rpcError) return fail(rpcError);
    toast(t('admin.statusUpdated'));
    reload();
  };

  const setUserRole = async (user: AdminUser, nextRole: Role) => {
    if (busy) return;
    if (nextRole === 'user' && !window.confirm(t('admin.demoteConfirm', { name: user.display_name || user.email }))) return;
    setBusy(`role-${user.id}`);
    const { error: rpcError } = await supabase.rpc('admin_set_user_role', { p_user_id: user.id, p_role: nextRole });
    setBusy(null);
    if (rpcError) return fail(rpcError);
    toast(t('admin.roleUpdated'));
    reload();
  };

  const invitationState = (invitation: Invitation): { label: string; tone: 'neutral' | 'good' | 'danger' | 'info' } => {
    if (invitation.status === 'pending' && new Date(invitation.expires_at).getTime() < Date.now()) {
      return { label: t('admin.statusExpired'), tone: 'neutral' };
    }
    if (invitation.status === 'pending') return { label: t('admin.statusPending'), tone: 'info' };
    if (invitation.status === 'accepted') return { label: t('admin.statusAccepted'), tone: 'good' };
    if (invitation.status === 'revoked') return { label: t('admin.statusRevoked'), tone: 'danger' };
    return { label: t('admin.statusExpired'), tone: 'neutral' };
  };

  return (
    <div>
      <PageHeader title={t('admin.title')} subtitle={t('admin.subtitle')} />

      <Card className="mb-4">
        <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold">
          <Shield className="h-4 w-4" /> {t('admin.inviteUser')}
        </h2>
        <p className="mb-3 text-xs text-soft">{t('admin.inviteNote')}</p>
        <form onSubmit={createInvitation} className="grid gap-3 sm:grid-cols-[1fr_140px_120px_auto] sm:items-end">
          <Field label={t('admin.inviteEmail')} required>
            <Input
              type="email"
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              required
            />
          </Field>
          <Field label={t('admin.inviteRole')}>
            <Select value={role} onChange={(e) => setRole(e.target.value as Role)}>
              <option value="user">{t('admin.userRole')}</option>
              <option value="admin">{t('admin.adminRole')}</option>
            </Select>
          </Field>
          <Field label={t('admin.expiresIn')}>
            <Input type="number" min={1} max={30} value={days} onChange={(e) => setDays(e.target.value)} />
          </Field>
          <Button type="submit" disabled={busy !== null}>
            <Plus className="h-4 w-4" /> {busy === 'invite' ? t('common.working') : t('admin.invite')}
          </Button>
        </form>
      </Card>

      <div className="space-y-4">
        <Card>
          <h2 className="mb-3 text-sm font-semibold">{t('admin.users')}</h2>
          {users.length === 0 ? (
            <EmptyState title={t('admin.noUsers')} />
          ) : (
            <div className="-mx-2 overflow-x-auto">
              <table className="w-full min-w-[640px] text-start text-sm">
                <thead>
                  <tr className="text-[11px] text-soft">
                    <th className="px-2 pb-2 text-start font-medium">{t('admin.nameCol')}</th>
                    <th className="px-2 pb-2 text-start font-medium">{t('admin.emailCol')}</th>
                    <th className="px-2 pb-2 text-start font-medium">{t('admin.roleCol')}</th>
                    <th className="px-2 pb-2 text-start font-medium">{t('admin.statusCol')}</th>
                    <th className="px-2 pb-2 text-start font-medium">{t('admin.createdCol')}</th>
                    <th className="px-2 pb-2 text-start font-medium">{t('admin.actionsCol')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface/40">
                  {users.map((user) => {
                    const self = user.id === uid;
                    const name = user.display_name || user.email;
                    return (
                      <tr key={user.id}>
                        <td className="px-2 py-2.5">
                          <span className="text-ink">{name}</span>
                          {self ? <span className="ms-2"><Badge tone="info">{t('admin.you')}</Badge></span> : null}
                        </td>
                        <td className="px-2 py-2.5 text-xs text-soft" dir="ltr">
                          {user.email}
                        </td>
                        <td className="px-2 py-2.5">
                          <Badge tone={user.role === 'admin' ? 'info' : 'neutral'}>{roleLabel(user.role)}</Badge>
                        </td>
                        <td className="px-2 py-2.5">
                          <Badge tone={user.account_status === 'active' ? 'good' : 'danger'}>
                            {user.account_status === 'active' ? t('admin.activeStatus') : t('admin.suspendedStatus')}
                          </Badge>
                        </td>
                        <td className="px-2 py-2.5 text-xs text-soft">{formatDate(user.created_at, dateOpts)}</td>
                        <td className="px-2 py-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {user.account_status === 'active' ? (
                              <Button
                                size="sm"
                                variant="danger"
                                disabled={self || busy !== null}
                                onClick={() => void setAccountStatus(user, 'suspended')}
                              >
                                <Ban className="h-3.5 w-3.5" /> {t('admin.suspend')}
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={busy !== null}
                                onClick={() => void setAccountStatus(user, 'active')}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" /> {t('admin.activate')}
                              </Button>
                            )}
                            {user.role === 'admin' ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={busy !== null}
                                onClick={() => void setUserRole(user, 'user')}
                              >
                                <UserCog className="h-3.5 w-3.5" /> {t('admin.makeUser')}
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={busy !== null}
                                onClick={() => void setUserRole(user, 'admin')}
                              >
                                <UserCog className="h-3.5 w-3.5" /> {t('admin.makeAdmin')}
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card>
          <h2 className="mb-3 text-sm font-semibold">{t('admin.invitations')}</h2>
          {invitations.length === 0 ? (
            <EmptyState title={t('admin.noInvitations')} />
          ) : (
            <div className="-mx-2 overflow-x-auto">
              <table className="w-full min-w-[620px] text-start text-sm">
                <thead>
                  <tr className="text-[11px] text-soft">
                    <th className="px-2 pb-2 text-start font-medium">{t('admin.emailCol')}</th>
                    <th className="px-2 pb-2 text-start font-medium">{t('admin.roleCol')}</th>
                    <th className="px-2 pb-2 text-start font-medium">{t('admin.statusCol')}</th>
                    <th className="px-2 pb-2 text-start font-medium">{t('admin.expiresCol')}</th>
                    <th className="px-2 pb-2 text-start font-medium">{t('admin.createdCol')}</th>
                    <th className="px-2 pb-2 text-start font-medium">{t('admin.actionsCol')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface/40">
                  {invitations.map((invitation) => {
                    const state = invitationState(invitation);
                    return (
                      <tr key={invitation.id}>
                        <td className="px-2 py-2.5 text-xs text-ink" dir="ltr">
                          {invitation.email}
                        </td>
                        <td className="px-2 py-2.5">
                          <Badge tone={invitation.role === 'admin' ? 'info' : 'neutral'}>{roleLabel(invitation.role)}</Badge>
                        </td>
                        <td className="px-2 py-2.5">
                          <Badge tone={state.tone}>{state.label}</Badge>
                        </td>
                        <td className="px-2 py-2.5 text-xs text-soft">{formatDate(invitation.expires_at, { ...dateOpts, withTime: true })}</td>
                        <td className="px-2 py-2.5 text-xs text-soft">{formatDate(invitation.created_at, dateOpts)}</td>
                        <td className="px-2 py-2.5">
                          {invitation.status === 'pending' && state.label === t('admin.statusPending') ? (
                            <Button
                              size="sm"
                              variant="danger"
                              disabled={busy !== null}
                              onClick={() => void revokeInvitation(invitation)}
                            >
                              {t('admin.revoke')}
                            </Button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
