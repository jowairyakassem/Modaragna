import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { askRequest, minutesContent, NO_ANSWER } from '@modaragna/contracts';
import { createService, forbidden, loadConfig, notFound, start } from '@modaragna/service-kit';
import { extractAnswer, normalizedTerms, relevant, toTsQuery, type Candidate } from './retrieval.js';
import { hasArabic, sentences } from './text.js';

const here = path.dirname(fileURLToPath(import.meta.url));

const indexBody = z.object({
  minutesId: z.uuid(),
  recordingId: z.uuid(),
  courseId: z.uuid(),
  lectureTitle: z.string(),
  lectureDate: z.iso.date(),
  content: minutesContent,
  transcript: z.string().max(2_000_000),
});

export async function buildApp() {
  const config = loadConfig(4009);
  const ctx = await createService({
    name: 'search',
    schema: 'search',
    config,
    migrationsDir: process.env.MIGRATIONS_DIR ?? path.resolve(here, '../migrations'),
    bodyLimit: 4 * 1024 * 1024,
  });
  const { app, sql, call } = ctx;

  /* Index a lecture when its minutes are published; replace any earlier version. */
  app.post('/internal/index', { preHandler: ctx.requireService }, async (req) => {
    const b = ctx.parse(indexBody, req.body);
    const chunks: { section: string; text: string }[] = [];
    chunks.push(...chunk(b.content.summary, 'summary'));
    for (const k of b.content.keyConcepts) chunks.push({ section: 'concept', text: k });
    for (const a of b.content.actionItems) chunks.push({ section: 'action', text: a });
    chunks.push(...chunk(b.transcript, 'transcript'));
    await sql.begin(async (tx) => {
      await tx`delete from passages where minutes_id = ${b.minutesId}`;
      let pos = 0;
      for (const c of chunks) {
        const t = normalizedTerms(c.text);
        if (!t) continue;
        await tx`
          insert into passages (minutes_id, recording_id, course_id, lecture_title, lecture_date, section, position, text, terms)
          values (${b.minutesId}, ${b.recordingId}, ${b.courseId}, ${b.lectureTitle}, ${b.lectureDate}, ${c.section}, ${pos++}, ${c.text}, ${t})`;
      }
    });
    return { indexed: chunks.length };
  });

  app.delete<{ Params: { id: string } }>('/internal/index/:id', { preHandler: ctx.requireService }, async (req) => {
    await sql`delete from passages where minutes_id = ${ctx.parse(z.uuid(), req.params.id)}`;
    return { ok: true };
  });

  /* FR 10.2–10.5: answer from the student's enrolled, published lectures only */
  app.post('/ask', { preHandler: ctx.requirePermission('search.ask') }, async (req) => {
    const started = Date.now();
    const me = ctx.user(req);
    const body = ctx.parse(askRequest, req.body);
    const { studying } = await call<{ studying: string[] }>('user', `/internal/users/${me.userId}/courses`);
    if (body.courseId && !studying.includes(body.courseId)) {
      ctx.auditDenied(req, 'search.ask');
      throw forbidden('You can only ask about your own courses.');
    }
    const courseIds = body.courseId ? [body.courseId] : studying;
    const [q] = await sql`insert into questions (student_id, course_id, question) values (${me.userId}, ${body.courseId ?? null}, ${body.question}) returning id`;

    let found: (Candidate & { coverage: number })[] = [];
    const tq = toTsQuery(body.question);
    if (tq && courseIds.length) {
      const cands = (await sql`
        select id, minutes_id, lecture_title, lecture_date, section, text, terms, ts_rank_cd(tsv, query) as rank
        from passages, to_tsquery('english', ${tq.query}) query
        where course_id in ${sql(courseIds)} and tsv @@ query
        order by rank desc limit 40`) as unknown as Candidate[];
      found = relevant(tq.terms, cands).slice(0, 6);
    }

    let text: string | null = null;
    let generator: 'claude' | 'builtin' = 'builtin';
    if (found.length) {
      if (process.env.ANTHROPIC_API_KEY) {
        const ai = await askClaude(body.question, found).catch(() => undefined);
        if (ai !== undefined) {
          text = ai;
          generator = 'claude';
        }
      }
      if (generator === 'builtin') text = extractAnswer(tq!.terms, found) || null;
    }
    // Sources: the lectures the answer was built from, best first.
    const sources: { minutesId: string; lectureTitle: string; lectureDate: string }[] = [];
    if (text)
      for (const f of found)
        if (!sources.some((s) => s.minutesId === f.minutesId))
          sources.push({ minutesId: f.minutesId, lectureTitle: f.lectureTitle, lectureDate: new Date(f.lectureDate).toISOString().slice(0, 10) });
    const latency = Date.now() - started;
    const [a] = await sql`
      insert into answers (question_id, found, text, sources, generator, latency_ms)
      values (${q!.id as string}, ${!!text}, ${text}, ${sql.json(sources.slice(0, 3) as never)}, ${generator}, ${latency})
      returning id`;
    return {
      answerId: a!.id,
      found: !!text,
      answer: text ?? NO_ANSWER,
      sources: sources.slice(0, 3),
      generator,
      language: hasArabic(body.question) ? 'ar' : 'en',
      latencyMs: latency,
    };
  });

  /* FR 10.6: rate an answer */
  app.post<{ Params: { id: string } }>('/answers/:id/rating', { preHandler: ctx.requirePermission('search.ask') }, async (req) => {
    const me = ctx.user(req);
    const { helpful } = ctx.parse(z.object({ helpful: z.boolean() }), req.body);
    const [r] = await sql`
      update answers a set helpful = ${helpful}, rated_at = now()
      from questions q where a.id = ${ctx.parse(z.uuid(), req.params.id)} and q.id = a.question_id and q.student_id = ${me.userId}
      returning a.id`;
    if (!r) throw notFound('answer');
    return { ok: true };
  });

  app.get('/history', { preHandler: ctx.requirePermission('search.ask') }, async (req) => {
    const me = ctx.user(req);
    return {
      items: await sql`
        select q.id, q.question, q.asked_at, a.id as answer_id, a.found, a.text, a.sources, a.helpful
        from questions q join answers a on a.question_id = q.id
        where q.student_id = ${me.userId} order by q.asked_at desc limit 20`,
    };
  });

  return ctx;
}

/** Splits long text into passages of about three sentences, overlapping by one. */
function chunk(text: string, section: string) {
  const s = sentences(text);
  if (!s.length) return text.trim() ? [{ section, text: text.trim() }] : [];
  const out: { section: string; text: string }[] = [];
  for (let i = 0; i < s.length; i += 2) out.push({ section, text: s.slice(i, i + 3).join(' ') });
  return out;
}

async function askClaude(question: string, passages: { lectureTitle: string; text: string }[]): Promise<string | null> {
  const context = passages.map((p, i) => `[${i + 1}] (${p.lectureTitle}) ${p.text}`).join('\n');
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY!, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODEL ?? 'claude-sonnet-5-5',
      max_tokens: 600,
      system:
        'Answer a student using ONLY the numbered lecture excerpts. Answer in the language of the question. ' +
        'If the excerpts do not answer the question, reply with exactly NO_ANSWER. Keep it under 120 words.',
      messages: [{ role: 'user', content: `Excerpts:\n${context}\n\nQuestion: ${question}` }],
    }),
    signal: AbortSignal.timeout(4500), // NFR4: answer within 5 seconds
  });
  if (!res.ok) throw new Error(String(res.status));
  const body = (await res.json()) as { content: { type: string; text?: string }[] };
  const text = (body.content.find((c) => c.type === 'text')?.text ?? '').trim();
  return text === 'NO_ANSWER' || !text ? null : text;
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) await start(await buildApp());
