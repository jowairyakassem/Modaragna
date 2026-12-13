'use client';

import { useCountUp } from '@/lib/motion';

/** A number that glides to its new value when it changes. Shows the fallback when the value is unknown. */
export function AnimatedNumber({ value, suffix = '', fallback = '—', format }: { value: number | null | undefined; suffix?: string; fallback?: string; format?: (n: number) => string }) {
  const v = useCountUp(value ?? 0);
  if (value === null || value === undefined) return <>{fallback}</>;
  const n = Math.round(v);
  return (
    <>
      {format ? format(n) : n}
      {suffix}
    </>
  );
}
