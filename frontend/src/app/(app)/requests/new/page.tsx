import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch } from '@/lib/api-server';
import type { Space } from '@/lib/ops-types';
import { Notice, PageHeader } from '@/components/ui';
import { RequestForm } from '@/components/ops/request-form';
import s from '../../pages.module.css';

export const metadata: Metadata = { title: 'New room request' };

export default async function NewRequestPage() {
  const me = await requireRole('instructor', 'teaching_assistant');
  const { m } = await getI18n();
  const [spaces, buildings, own] = await Promise.all([
    serverFetch<{ items: Space[] }>('campus', '/spaces?kind=teaching'),
    serverFetch<{ items: { id: string; code: string; name: string; nameAr: string | null }[] }>('campus', '/buildings'),
    serverFetch<{ sessions: { id: string; weekday: string; startMin: number; endMin: number; roomId: string; room: { name: string; buildingCode: string } | null }[] }>('allocation', '/me/overview'),
  ]);
  const caps = new Set((me.capabilities ?? []).map((c) => c.capability));
  const ta = me.role === 'teaching_assistant';
  return (
    <>
      <Link href="/requests" className={s.muted}><ArrowLeft size={14} aria-hidden className="flip-rtl" /> {m.nav.requests}</Link>
      <PageHeader title={m.req.form.title} lead={m.req.form.lead} />
      {ta && !caps.has('rooms.request') ? <Notice tone="warn">{m.req.form.taNeedsPermission}</Notice> : (
        <>
          {ta && !caps.has('labs.request') ? <Notice tone="info">{m.req.form.taLabs}</Notice> : null}
          <RequestForm
            rooms={spaces.items}
            buildings={buildings.items}
            sessions={own.sessions}
            canTerm={!ta}
            canLab={!ta || caps.has('labs.request')}
          />
        </>
      )}
    </>
  );
}
