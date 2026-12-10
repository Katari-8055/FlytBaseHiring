/** Where an invite link leads: a name, a role, and you are in. No account, nothing to install. */
import { useEffect, useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { INCIDENT_LIMITS, ROLES, ROLE_LABELS } from '@cockpit/protocol';
import type { InviteInfo, Role } from '@cockpit/protocol';
import { ApiError, apiFetch } from '../api/client';
import { incidentUiConfig } from '../incident/config';
import { useIncidentStore } from '../incident/incident.store';
import { TESTIDS } from '../testids';
import { CockpitPage } from './CockpitPage';

type Invite = { state: 'loading' } | { state: 'ok'; title: string } | { state: 'invalid' } | { state: 'error' };

function JoinForm({ token }: { token: string }) {
  const [invite, setInvite] = useState<Invite>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('field');
  const pending = useIncidentStore((s) => s.pending);
  const error = useIncidentStore((s) => s.error);
  const join = useIncidentStore((s) => s.join);

  useEffect(() => {
    let stopped = false;
    setInvite({ state: 'loading' });
    apiFetch<InviteInfo>(`/api/invites/${encodeURIComponent(token)}`, { timeoutMs: incidentUiConfig.requestTimeoutMs })
      .then((res) => !stopped && setInvite({ state: 'ok', title: res.incident.title }))
      .catch((e) => !stopped && setInvite({ state: e instanceof ApiError && e.status === 404 ? 'invalid' : 'error' }));
    return () => {
      stopped = true;
    };
  }, [token, attempt]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim()) void join(token, name.trim(), role);
  };

  return (
    <main className="join-page" data-testid={TESTIDS.joinPage} data-state={invite.state}>
      <section className="panel join-card">
        <h2>Live incident</h2>
        {invite.state === 'loading' && <p className="muted">Checking your invite…</p>}
        {invite.state === 'invalid' && (
          <p className="incident-error" role="alert" data-testid={TESTIDS.joinInvalid}>
            This invite link is not valid.
          </p>
        )}
        {invite.state === 'error' && (
          <>
            <p className="incident-error" role="alert" data-testid={TESTIDS.incidentError}>
              Could not reach the server.
            </p>
            <button type="button" className="btn" onClick={() => setAttempt(attempt + 1)}>
              Try again
            </button>
          </>
        )}
        {invite.state === 'ok' && (
          <form onSubmit={submit} className="join-form">
            <p className="join-title" data-testid={TESTIDS.joinTitle}>
              {invite.title}
            </p>
            <label>
              Your name
              <input
                className="field"
                autoFocus
                data-testid={TESTIDS.incidentName}
                maxLength={INCIDENT_LIMITS.name}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              Your role
              <select className="field" data-testid={TESTIDS.joinRole} value={role} onChange={(e) => setRole(e.target.value as Role)}>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="btn btn-primary" data-testid={TESTIDS.incidentJoin} disabled={pending !== null || !name.trim()}>
              {pending === 'join' ? 'Joining…' : 'Join'}
            </button>
            <p className="muted">While you are in, your location is shared with the others in this incident.</p>
          </form>
        )}
        {error && (
          <p className="incident-error" role="alert" data-testid={TESTIDS.incidentError}>
            {error}
          </p>
        )}
      </section>
    </main>
  );
}

export function JoinPage() {
  const { token = '' } = useParams();
  const inside = useIncidentStore((s) => s.session?.inviteToken === token);
  return inside ? <CockpitPage guest /> : <JoinForm key={token} token={token} />;
}
