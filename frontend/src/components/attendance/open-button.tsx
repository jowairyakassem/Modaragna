'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { Button } from '@/components/ui';
import { useErrorText } from '@/components/ui/use-error';

export function OpenButton({ sessionId }: { sessionId: string }) {
  const { m } = useI18n();
  const router = useRouter();
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      {error ? <span role="alert" style={{ color: 'var(--bad)', fontSize: 'var(--step--1)' }}>{error}</span> : null}
      <Button
        size="small"
        busy={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const r = await api<{ occurrence: { id: string } }>(`/attendance/sessions/${sessionId}/open`, { method: 'POST' });
            router.push(`/teaching/${r.occurrence.id}`);
          } catch (e) {
            setError(errorText(e));
            setBusy(false);
          }
        }}
      >
        {m.teaching.open}
      </Button>
    </>
  );
}
