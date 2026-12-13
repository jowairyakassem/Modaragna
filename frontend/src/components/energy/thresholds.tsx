'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { fill } from '@/lib/format';
import { Button, Field, Input, Notice, ui } from '@/components/ui';
import { useErrorText } from '@/components/ui/use-error';

export function ThresholdsForm({ initial }: { initial: { lowPercent: number; highPercent: number; updatedAt: string; updatedByName: string | null } }) {
  const { m, f } = useI18n();
  const router = useRouter();
  const errorText = useErrorText();
  const [low, setLow] = useState(String(initial.lowPercent));
  const [high, setHigh] = useState(String(initial.highPercent));
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const bad = Number(low) >= Number(high);
  return (
    <form
      className={ui.formGrid}
      onSubmit={async (e) => {
        e.preventDefault();
        if (bad) return;
        setBusy(true);
        setFlash(null);
        try {
          await api('/energy/thresholds', { method: 'PUT', body: { lowPercent: Number(low), highPercent: Number(high) } });
          setFlash({ tone: 'ok', text: m.energy.thresholdsSaved });
          router.refresh();
        } catch (err) {
          setFlash({ tone: 'bad', text: errorText(err) });
        } finally {
          setBusy(false);
        }
      }}
    >
      {flash ? <Notice tone={flash.tone} live>{flash.text}</Notice> : null}
      <div className={ui.formRow}>
        <Field label={m.energy.low} htmlFor="t-low">
          <Input id="t-low" type="number" min={0} max={100} value={low} onChange={(e) => setLow(e.target.value)} required />
        </Field>
        <Field label={m.energy.high} htmlFor="t-high" error={bad ? m.energy.thresholdOrder : undefined}>
          <Input id="t-high" type="number" min={0} max={100} value={high} onChange={(e) => setHigh(e.target.value)} required aria-invalid={bad} />
        </Field>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
        <span className={ui.hint}>{fill(m.energy.lastChanged, { time: f.dateTime(initial.updatedAt), name: initial.updatedByName ?? '—' })}</span>
        <Button type="submit" variant="primary" busy={busy} disabled={bad}>
          {m.common.save}
        </Button>
      </div>
    </form>
  );
}
