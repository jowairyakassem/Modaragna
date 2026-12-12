'use client';

import { useState } from 'react';
import { useErrorText } from './use-error';

export type Flash = { tone: 'ok' | 'bad'; text: string } | null;

/** Runs an action with a busy flag and turns the outcome into a message in the reader's language. */
export function useSubmit() {
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<Flash>(null);
  async function run<T>(fn: () => Promise<T>, okText?: string): Promise<T | undefined> {
    setBusy(true);
    setFlash(null);
    try {
      const r = await fn();
      if (okText) setFlash({ tone: 'ok', text: okText });
      return r;
    } catch (err) {
      setFlash({ tone: 'bad', text: errorText(err) });
      return undefined;
    } finally {
      setBusy(false);
    }
  }
  return { busy, flash, setFlash, run };
}
