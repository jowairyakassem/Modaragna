'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { THEME_COOKIE, type ThemeChoice } from '@/lib/theme';

type Ctx = { choice: ThemeChoice; resolved: 'light' | 'dark'; setChoice: (c: ThemeChoice) => void };
const ThemeCtx = createContext<Ctx | null>(null);

const systemDark = () => typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;

/** Holds the light, dark or system choice. The server already set data-theme from the cookie, so there is no flash. */
export function ThemeProvider({ initial, children }: { initial: ThemeChoice; children: ReactNode }) {
  const [choice, setState] = useState<ThemeChoice>(initial);
  const [sysDark, setSysDark] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    setSysDark(mq.matches);
    const on = (e: MediaQueryListEvent) => setSysDark(e.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  const setChoice = useCallback((c: ThemeChoice) => {
    setState(c);
    const root = document.documentElement;
    if (c === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', c);
    document.cookie = `${THEME_COOKIE}=${c}; path=/; max-age=31536000; samesite=lax`;
  }, []);

  const resolved = choice === 'system' ? (sysDark ? 'dark' : 'light') : choice;
  return <ThemeCtx.Provider value={{ choice, resolved, setChoice }}>{children}</ThemeCtx.Provider>;
}

export function useTheme(): Ctx {
  const v = useContext(ThemeCtx);
  if (v) return v;
  // Outside the provider (should not happen): behave as system.
  return { choice: 'system', resolved: systemDark() ? 'dark' : 'light', setChoice: () => undefined };
}
