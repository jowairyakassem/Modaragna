import { readFile, stat } from 'node:fs/promises';
import { minutesContent, type MinutesContent } from '@modaragna/contracts';
import { generateBuiltin } from './builtin.js';
import { hasArabic } from './text.js';

/** IASR — speech recognition. Whisper when configured; otherwise the transcript is supplied or simulated. */
export type Transcript = { text: string; language: string; source: 'whisper' | 'provided' | 'simulated' };

const WHISPER_API_LIMIT = 25 * 1024 * 1024;

export async function transcribe(opts: {
  filePath: string;
  fileName: string;
  provided: string | null;
  simulatedText: () => string;
  env?: Record<string, string | undefined>;
}): Promise<Transcript> {
  const env = opts.env ?? process.env;
  if (opts.provided && opts.provided.trim().length > 40) return { text: opts.provided.trim(), language: detect(opts.provided), source: 'provided' };
  const url = env.ASR_URL ?? (env.OPENAI_API_KEY ? 'https://api.openai.com/v1/audio/transcriptions' : null);
  if (url) {
    const { size } = await stat(opts.filePath);
    if (!env.ASR_URL && size > WHISPER_API_LIMIT)
      throw new Error('The hosted Whisper API accepts files up to 25 MB. Configure ASR_URL with a self-hosted Whisper server for longer recordings, or attach a transcript.');
    const form = new FormData();
    form.set('file', new Blob([await readFile(opts.filePath)]), opts.fileName);
    form.set('model', env.ASR_MODEL ?? 'whisper-1');
    form.set('response_format', 'json');
    const res = await fetch(url, {
      method: 'POST',
      headers: env.OPENAI_API_KEY ? { authorization: `Bearer ${env.OPENAI_API_KEY}` } : {},
      body: form,
      signal: AbortSignal.timeout(14 * 60_000), // NFR3: minutes within 15 minutes
    });
    if (!res.ok) throw new Error(`Transcription service answered ${res.status}`);
    const { text } = (await res.json()) as { text: string };
    return { text, language: detect(text), source: 'whisper' };
  }
  const text = opts.simulatedText();
  return { text, language: detect(text), source: 'simulated' };
}

function detect(text: string): string {
  const ar = (text.match(/[؀-ۿ]/g) ?? []).length;
  const latin = (text.match(/[A-Za-z]/g) ?? []).length;
  if (ar && latin) return ar > latin * 0.15 && latin > ar * 0.15 ? 'mixed' : ar > latin ? 'ar' : 'en';
  return ar ? 'ar' : 'en';
}

/** ILLM — minutes generation. Claude when ANTHROPIC_API_KEY is set; otherwise the built-in extractive generator. */
export async function generateMinutes(
  transcript: string,
  meta: { title: string; course: string },
  env: Record<string, string | undefined> = process.env,
): Promise<{ content: MinutesContent; generator: 'claude' | 'builtin' }> {
  if (env.ANTHROPIC_API_KEY) {
    try {
      return { content: await withClaude(transcript, meta, env), generator: 'claude' };
    } catch {
      // Fall back rather than leave the instructor with nothing; the generator is shown in the app.
    }
  }
  return { content: generateBuiltin(transcript), generator: 'builtin' };
}

async function withClaude(transcript: string, meta: { title: string; course: string }, env: Record<string, string | undefined>): Promise<MinutesContent> {
  const lang = hasArabic(transcript) ? 'the language mix used in the lecture (Arabic and English)' : 'English';
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': env.ANTHROPIC_API_KEY!, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: env.ANTHROPIC_MODEL ?? 'claude-sonnet-5-5',
      max_tokens: 4000,
      system:
        'You write lecture minutes for university students. Use only facts stated in the transcript. Never add outside knowledge. ' +
        'Reply with one JSON object and nothing else: {"summary": string, "keyConcepts": string[], "actionItems": string[], ' +
        '"quiz": [{"question": string, "options": string[4], "answerIndex": number}]}. Give 5 to 8 quiz questions.',
      messages: [{ role: 'user', content: `Course: ${meta.course}\nLecture: ${meta.title}\nWrite in ${lang}.\n\nTranscript:\n${transcript.slice(0, 150_000)}` }],
    }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`LLM answered ${res.status}`);
  const body = (await res.json()) as { content: { type: string; text?: string }[] };
  const text = body.content.find((c) => c.type === 'text')?.text ?? '';
  const json = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  return minutesContent.parse(JSON.parse(json));
}
