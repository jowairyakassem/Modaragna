import type { Metadata } from 'next';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { PageHeader } from '@/components/ui';
import { Assistant } from '@/components/ops/assistant';

export const metadata: Metadata = { title: 'Campus assistant' };

export default async function AssistantPage() {
  await requireRole('administrator', 'it_administrator');
  const { m } = await getI18n();
  return (
    <>
      <PageHeader title={m.assistant.title} lead={m.assistant.lead} />
      <Assistant />
    </>
  );
}
