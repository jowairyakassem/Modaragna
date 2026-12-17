import type { Metadata } from 'next';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch } from '@/lib/api-server';
import { fill } from '@/lib/format';
import { PageHeader } from '@/components/ui';
import { PriorityRules } from '@/components/ops/priority-rules';

export const metadata: Metadata = { title: 'Priority rules' };

export default async function RulesPage() {
  await requireRole('administrator');
  const { m } = await getI18n();
  const r = await serverFetch<{ weights: Record<string, number>; version: number }>('allocation', '/priority/rules');
  return (
    <>
      <PageHeader title={m.req.rulesPage.title} lead={m.req.rulesPage.lead} actions={<span>{fill(m.req.rulesPage.version, { version: r.version })}</span>} />
      <PriorityRules weights={r.weights} />
    </>
  );
}
