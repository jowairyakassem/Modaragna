'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PRIORITY_FACTORS } from '@modaragna/contracts';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { Button, Field, Input, Notice, Panel, ui } from '@/components/ui';
import { useSubmit } from '@/components/ui/use-submit';

export function PriorityRules({ weights }: { weights: Record<string, number> }) {
  const { m } = useI18n();
  const router = useRouter();
  const [w, setW] = useState(weights);
  const { busy, flash, run } = useSubmit();
  const total = PRIORITY_FACTORS.reduce((a, f) => a + (Number(w[f]) || 0), 0) || 1;
  return (
    <Panel>
      <form
        className={ui.formGrid}
        onSubmit={async (e) => {
          e.preventDefault();
          const body = Object.fromEntries(PRIORITY_FACTORS.map((f) => [f, Number(w[f]) || 0]));
          if (await run(() => api('/allocation/priority/rules', { method: 'PUT', body }), m.shared.saved)) router.refresh();
        }}
      >
        {flash ? <Notice tone={flash.tone} live>{flash.text}</Notice> : null}
        {PRIORITY_FACTORS.map((f) => (
          <Field key={f} label={`${m.req.detail.factor[f]} · ${Math.round(((Number(w[f]) || 0) / total) * 100)}%`} htmlFor={`pw-${f}`} hint={m.req.rulesPage.explain[f]}>
            <Input id={`pw-${f}`} type="number" min={0} max={100} step={1} value={w[f] ?? 0} onChange={(e) => setW({ ...w, [f]: Number(e.target.value) })} style={{ maxWidth: 140 }} />
          </Field>
        ))}
        <p className={ui.hint}>{m.req.rulesPage.tieBreak}</p>
        <div><Button type="submit" variant="primary" busy={busy}>{m.shared.save}</Button></div>
      </form>
    </Panel>
  );
}
