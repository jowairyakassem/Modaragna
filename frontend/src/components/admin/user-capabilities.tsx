'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { CAPABILITIES, type Capability } from '@modaragna/contracts';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { Button, Field, Input, Notice, Select, Tag, ui } from '@/components/ui';
import { useSubmit } from '@/components/ui/use-submit';

export type UserCapability = { capability: Capability; grantedAt: string; expiresAt: string | null; grantedByName: string | null };

/* Administrator grants and removes extra rights for instructors and teaching assistants.
   The user service checks users.manage on both calls and audits each change. */
export function UserCapabilities({ userId, items, canManage }: { userId: string; items: UserCapability[]; canManage: boolean }) {
  const { m, f } = useI18n();
  const router = useRouter();
  const act = useSubmit();
  const [cap, setCap] = useState<Capability>(CAPABILITIES[0]);
  const [until, setUntil] = useState('');
  return (
    <div className={ui.formGrid}>
      <p style={{ margin: 0, color: 'var(--muted)', fontSize: 'var(--step--1)' }}>{m.userOps.capabilitiesLead}</p>
      {act.flash ? <Notice tone={act.flash.tone} live>{act.flash.text}</Notice> : null}
      {items.length === 0 ? null : (
        <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.5rem' }}>
          {items.map((c) => (
            <li key={c.capability} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <span>
                <strong>{m.userOps.cap[c.capability]}</strong>{' '}
                <Tag tone={c.expiresAt && new Date(c.expiresAt) < new Date() ? 'warn' : 'ok'}>
                  {c.expiresAt ? `${m.userOps.expires} ${f.dateTime(c.expiresAt)}` : m.userOps.noExpiry}
                </Tag>
              </span>
              {canManage ? (
                <Button
                  busy={act.busy}
                  onClick={async () => {
                    if (await act.run(() => api(`/users/users/${userId}/capabilities/${c.capability}`, { method: 'DELETE' }))) router.refresh();
                  }}
                >
                  {m.userOps.revoke}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {canManage ? (
        <form
          className={ui.formRow}
          onSubmit={async (e) => {
            e.preventDefault();
            const body = { capability: cap, expiresAt: until ? new Date(until).toISOString() : null };
            if (await act.run(() => api(`/users/users/${userId}/capabilities`, { method: 'PUT', body }), m.userOps.granted)) {
              setUntil('');
              router.refresh();
            }
          }}
        >
          <Field label={m.userOps.capabilities} htmlFor="cap-k">
            <Select id="cap-k" value={cap} onChange={(e) => setCap(e.target.value as Capability)}>
              {CAPABILITIES.map((k) => <option key={k} value={k}>{m.userOps.cap[k]}</option>)}
            </Select>
          </Field>
          <Field label={m.userOps.expires} htmlFor="cap-u" optional={m.userOps.noExpiry}>
            <Input id="cap-u" type="datetime-local" value={until} onChange={(e) => setUntil(e.target.value)} />
          </Field>
          <div style={{ alignSelf: 'end' }}>
            <Button type="submit" variant="primary" busy={act.busy}>{m.userOps.grant}</Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
