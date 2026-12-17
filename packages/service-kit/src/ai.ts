/**
 * Optional Claude layer shared by the smart campus services. Every caller has a deterministic
 * fallback, so the platform behaves the same (minus the written explanations) without a key.
 * Claude never decides anything here: it classifies, explains and calls read-only tools.
 */
import Anthropic from '@anthropic-ai/sdk';
import type { z } from 'zod';

const MODEL = () => process.env.ANTHROPIC_INSIGHTS_MODEL ?? 'claude-opus-5-5';
/** Server-side fallback: a policy decline is retried on a suitable model inside the same call. */
const BETAS: Anthropic.Beta.AnthropicBeta[] = ['server-side-fallback-2026-07-01'];

let client: Anthropic | null = null;
export function aiEnabled(): boolean {
  return !!process.env.ANTHROPIC_API_KEY && process.env.AI_DISABLED !== 'true';
}
function anthropic(): Anthropic {
  client ??= new Anthropic({ timeout: 60_000, maxRetries: 2 });
  return client;
}

const textOf = (content: Anthropic.Beta.BetaContentBlock[]) =>
  content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('\n')
    .trim();

/** One structured answer, validated against the zod schema. Returns null when AI is off or the answer is unusable. */
export async function aiJson<T>(opts: { system: string; prompt: string; jsonSchema: Record<string, unknown>; validate: z.ZodType<T>; maxTokens?: number }): Promise<T | null> {
  if (!aiEnabled()) return null;
  const res = await anthropic().beta.messages.create({
    model: MODEL(),
    max_tokens: opts.maxTokens ?? 4000,
    betas: BETAS,
    fallbacks: 'default',
    system: opts.system,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: opts.jsonSchema } },
    messages: [{ role: 'user', content: opts.prompt }],
  });
  if (res.stop_reason === 'refusal' || res.stop_reason === 'max_tokens') return null;
  try {
    const parsed = opts.validate.safeParse(JSON.parse(textOf(res.content)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export type AiTool = {
  name: string;
  description: string;
  input_schema: Anthropic.Beta.BetaTool['input_schema'];
  /** Runs with the caller's permissions; returns JSON-serialisable data. */
  run: (input: Record<string, unknown>) => Promise<unknown>;
};

/**
 * A short tool-use loop: Claude may only call the given read-only tools, and must answer from
 * their results. Returns the answer and every tool call it made, for the audit trail and the UI.
 */
export async function aiToolLoop(opts: { system: string; question: string; tools: AiTool[]; maxIterations?: number }) {
  const calls: { tool: string; input: Record<string, unknown>; ok: boolean }[] = [];
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: opts.question }];
  const defs: Anthropic.Beta.BetaTool[] = opts.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.input_schema }));
  for (let i = 0; i < (opts.maxIterations ?? 6); i++) {
    const res = await anthropic().beta.messages.create({
      model: MODEL(),
      max_tokens: 8000,
      betas: BETAS,
      fallbacks: 'default',
      system: opts.system,
      output_config: { effort: 'medium' },
      tools: defs,
      messages,
    });
    if (res.stop_reason === 'refusal') return { answer: null, calls, refused: true };
    if (res.stop_reason !== 'tool_use' && res.stop_reason !== 'pause_turn') return { answer: textOf(res.content), calls, refused: false };
    messages.push({ role: 'assistant', content: res.content });
    if (res.stop_reason === 'pause_turn') continue;
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const block of res.content) {
      if (block.type !== 'tool_use') continue;
      const tool = opts.tools.find((t) => t.name === block.name);
      const input = (block.input ?? {}) as Record<string, unknown>;
      try {
        if (!tool) throw new Error(`Unknown tool ${block.name}`);
        const data = await tool.run(input);
        calls.push({ tool: block.name, input, ok: true });
        results.push({ type: 'tool_result', tool_use_id: block.id, content: JSON.stringify(data).slice(0, 60_000) });
      } catch (err) {
        calls.push({ tool: block.name, input, ok: false });
        results.push({ type: 'tool_result', tool_use_id: block.id, content: (err as Error).message, is_error: true });
      }
    }
    messages.push({ role: 'user', content: results });
  }
  return { answer: null, calls, refused: false };
}
