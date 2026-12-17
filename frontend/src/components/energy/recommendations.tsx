'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Check, Snowflake, SunDim, X } from 'lucide-react';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { fill } from '@/lib/format';
import { Button, Notice, Panel, Tag, ui } from '@/components/ui';
import { useErrorText } from '@/components/ui/use-error';
import s from './energy.module.css';

export type Recommendation = {
  id: string;
  buildingId: string;
  kind: 'reduce_cooling_lighting' | 'prepare_additional_cooling';
  currentPercent: number;
  predictedPercent: number;
  status: 'open' | 'accepted' | 'dismissed';
  createdAt: string;
  decidedByName: string | null;
  decidedAt: string | null;
};

export function Recommendations({ open, history, names }: { open: Recommendation[]; history: Recommendation[]; names: Record<string, string> }) {
  const { m, f } = useI18n();
  const router = useRouter();
  const errorText = useErrorText();
  const [busy, setBusy] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const decide = async (id: string, decision: 'accepted' | 'dismissed') => {
    setBusy(id + decision);
    setFlash(null);
    try {
      await api(`/energy/recommendations/${id}/decision`, { method: 'POST', body: { decision } });
      setFlash({ tone: 'ok', text: m.energy.decided });
      router.refresh();
    } catch (e) {
      setFlash({ tone: 'bad', text: errorText(e) });
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className={s.recWrap}>
      <Panel title={m.energy.open} flush>
        {flash ? (
          <div style={{ padding: '0.75rem 1.25rem 0' }}>
            <Notice tone={flash.tone} live>{flash.text}</Notice>
          </div>
        ) : null}
        {open.length === 0 ? (
          <p className={ui.hint} style={{ padding: '1rem 1.25rem' }}>{m.energy.noOpen}</p>
        ) : (
          <ul className={s.recs}>
            {open.map((r) => {
              const Icon = r.kind === 'reduce_cooling_lighting' ? SunDim : Snowflake;
              return (
                <li key={r.id} className={s.rec}>
                  <span className={s.recIcon} data-kind={r.kind} aria-hidden>
                    <Icon size={20} />
                  </span>
                  <div>
                    <div className={ui.cellMain}>{m.energy[`kind_${r.kind}`]}</div>
                    <div className={ui.cellSub}>
                      {names[r.buildingId]} · {f.relative(r.createdAt)}
                    </div>
                    <div className={ui.hint} style={{ marginBlockStart: 4 }}>
                      {fill(m.energy.why, { current: Math.round(r.currentPercent), predicted: Math.round(r.predictedPercent) })}
                    </div>
                  </div>
                  <div className={s.recActions}>
                    <Button size="small" busy={busy === r.id + 'dismissed'} onClick={() => decide(r.id, 'dismissed')}>
                      <X size={14} aria-hidden />
                      {m.energy.dismiss}
                    </Button>
                    <Button size="small" variant="primary" busy={busy === r.id + 'accepted'} onClick={() => decide(r.id, 'accepted')}>
                      <Check size={14} aria-hidden />
                      {m.energy.accept}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
      <Panel title={m.energy.history} flush>
        {history.length === 0 ? (
          <p className={ui.hint} style={{ padding: '1rem 1.25rem' }}>—</p>
        ) : (
          <ul className={s.recs}>
            {history.map((r) => (
              <li key={r.id} className={s.histItem}>
                <div>
                  <div className={ui.cellMain} style={{ fontWeight: 400 }}>{m.energy[`kind_${r.kind}`]}</div>
                  <div className={ui.cellSub}>
                    {names[r.buildingId]} · {r.decidedAt ? fill(m.energy.decidedBy, { name: r.decidedByName ?? '', time: f.dateTime(r.decidedAt) }) : ''}
                  </div>
                </div>
                <Tag tone={r.status === 'accepted' ? 'ok' : 'neutral'}>{r.status === 'accepted' ? m.energy.accepted : m.energy.dismissed}</Tag>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
