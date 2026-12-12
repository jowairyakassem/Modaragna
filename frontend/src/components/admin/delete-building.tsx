'use client';

import { useRouter } from 'next/navigation';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { fill } from '@/lib/format';
import { ConfirmButton } from '@/components/ui/confirm';

export function DeleteBuilding({ id, name }: { id: string; name: string }) {
  const { m } = useI18n();
  const router = useRouter();
  return (
    <ConfirmButton
      size="small"
      label={m.campusAdmin.deleteBuilding}
      title={fill(m.campusAdmin.deleteBuildingTitle, { name })}
      body={m.campusAdmin.deleteBuildingBody}
      onConfirm={async () => {
        await api(`/campus/buildings/${id}`, { method: 'DELETE' });
        router.push('/campus');
        router.refresh();
      }}
    />
  );
}
