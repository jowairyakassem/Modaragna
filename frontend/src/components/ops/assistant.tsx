'use client';

import { useState } from 'react';
import { Bot } from 'lucide-react';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { Button, Notice, Panel, Tag, Textarea, ui } from '@/components/ui';
import { useSubmit } from '@/components/ui/use-submit';
import s from '@/app/(app)/pages.module.css';

type Answer = {
  mode: 'ai' | 'rules';
  answer: string | null;
  refused?: boolean;
  calls: { tool: string; input: Record<string, unknown>; ok: boolean }[];
  data?: { tool: string; data: unknown } | null;
};

/** Read-only questions about live campus data. Shows which data was used and whether AI or a fixed rule answered. */
export function Assistant() {
  const { m } = useI18n();
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState<{ q: string; a: Answer }[]>([]);
  const { busy, flash, run } = useSubmit();
  const ask = async (q: string) => {
    if (q.trim().length < 3) return;
    const a = await run(() => api<Answer>('/reports/insights/assistant', { method: 'POST', body: { question: q.trim() } }));
    if (a) {
      setHistory((h) => [{ q: q.trim(), a }, ...h]);
      setQuestion('');
    }
  };
  const toolName = (t: string) => m.assistant.tools[t as keyof typeof m.assistant.tools] ?? t;
  return (
    <div className={s.stack}>
      <Panel>
        <form className={ui.formGrid} onSubmit={(e) => { e.preventDefault(); void ask(question); }}>
          {flash ? <Notice tone={flash.tone} live>{flash.text}</Notice> : null}
          <Textarea aria-label={m.assistant.ask} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={m.assistant.placeholder} rows={2} maxLength={1000} />
          <div className={s.chips}>
            {m.assistant.examples.map((x) => (
              <button key={x} type="button" className={s.chip} onClick={() => ask(x)} disabled={busy}>{x}</button>
            ))}
          </div>
          <div><Button type="submit" variant="primary" busy={busy}>{m.assistant.ask}</Button></div>
        </form>
      </Panel>
      {history.map(({ q, a }, i) => (
        <Panel key={history.length - i} title={q}>
          <div className={s.stackSm}>
            <div className={s.row}>
              <Tag icon={<Bot size={14} />} tone={a.mode === 'ai' ? 'info' : 'neutral'}>{a.mode === 'ai' ? m.shared.ai : m.shared.rules}</Tag>
              <span className={s.muted}>{a.mode === 'ai' ? m.assistant.modeAi : m.assistant.modeRules}</span>
            </div>
            {a.refused ? <Notice tone="warn">{m.assistant.refused}</Notice> : null}
            {a.answer ? <div className={s.prose} style={{ whiteSpace: 'pre-wrap' }}>{a.answer}</div> : null}
            {!a.answer && !a.refused && !a.data ? <p className={s.muted}>{m.assistant.noAnswer}</p> : null}
            {a.calls.length ? <p className={s.muted}>{m.assistant.sources}: {a.calls.map((c) => toolName(c.tool)).join(', ')}</p> : null}
            {a.data ? <RuleView tool={a.data.tool} data={a.data.data} /> : null}
            {a.data ? (
              <details>
                <summary>{m.assistant.rawData}</summary>
                <pre dir="ltr" style={{ whiteSpace: 'pre-wrap', fontSize: 'var(--step--1)', maxHeight: 400, overflow: 'auto' }}>{JSON.stringify(a.data.data, null, 2)}</pre>
              </details>
            ) : null}
          </div>
        </Panel>
      ))}
    </div>
  );
}

/** A readable summary of the report a rule picked, built only from the returned figures. */
function RuleView({ tool, data }: { tool: string; data: unknown }) {
  const { m, locale } = useI18n();
  const d = data as Record<string, unknown>;
  const fmt = (n: unknown) => (typeof n === 'number' ? new Intl.NumberFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en', { maximumFractionDigits: 1 }).format(n) : String(n ?? '—'));
  if (tool === 'room_utilisation') {
    const rows = (d.rows as { buildingCode: string; name: string; percent: number | null }[]) ?? [];
    return <ol>{rows.map((r, i) => <li key={i}>{r.buildingCode} {r.name}: {r.percent === null ? '—' : `${fmt(r.percent)}%`}</li>)}</ol>;
  }
  if (tool === 'room_requests') {
    const items = (d.items as { requester: string; status: string; score: number; startsAt: string }[]) ?? [];
    return (
      <div>
        <p><strong>{fmt(d.count)}</strong> {m.nav.requests.toLowerCase()}</p>
        <ul>{items.slice(0, 10).map((r, i) => <li key={i}>{r.requester} · {m.req.status[r.status as keyof typeof m.req.status] ?? r.status} · {fmt(r.score)}</li>)}</ul>
      </div>
    );
  }
  if (tool === 'lab_access_summary') {
    const labs = (d.labs as { spaceName: string; granted: number; denied: number }[]) ?? [];
    return <ul>{labs.map((l, i) => <li key={i}>{l.spaceName}: {m.dash.granted} {fmt(l.granted)}, {m.dash.denied} {fmt(l.denied)}</li>)}</ul>;
  }
  if (tool === 'utilisation_forecast') {
    const all = ((d.demand as { label: string; forecast: number[]; confidence: string }[]) ?? []).find((x) => x.label === 'all');
    return all ? <p>{m.insights.forecast}: {all.forecast.map(fmt).join(', ')} · {m.insights.confidence[all.confidence as 'low']}</p> : null;
  }
  if (tool === 'campus_overview') {
    const k = (d.kpis as Record<string, number | null>) ?? {};
    const ins = (d.insights as { code: string; params: Record<string, string | number> }[]) ?? [];
    return (
      <div>
        <p>{m.dash.kpi.rooms}: {fmt(k.rooms)} · {m.dash.kpi.utilisation}: {k.averageUtilisation === null ? '—' : `${fmt(k.averageUtilisation)}%`} · {m.dash.kpi.openRequests}: {fmt(k.openRequests)} · {m.dash.kpi.openAlerts}: {fmt(k.openAlerts)}</p>
        <ul>{ins.map((x, i) => <li key={i}>{fillText(m.dash.insight[x.code as keyof typeof m.dash.insight] ?? x.code, x.params)}</li>)}</ul>
      </div>
    );
  }
  return null;
}

const fillText = (t: string, p: Record<string, string | number>) => t.replace(/\{(\w+)\}/g, (_, k: string) => String(p[k] ?? ''));
