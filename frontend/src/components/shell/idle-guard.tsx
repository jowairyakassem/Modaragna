'use client';

import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/i18n/client';
import { IDLE_LIMIT_MS, idleFor, markActivity, refreshSession } from '@/lib/api-client';
import { fill } from '@/lib/format';
import { Button } from '@/components/ui';
import { Dialog, DialogActions } from '@/components/ui/dialog';

const WARN_BEFORE_MS = 2 * 60_000;
const KEEPALIVE_MS = 5 * 60_000;

/**
 * Signs the person out after 30 minutes without activity (FR 1.4).
 * While they are active, the session is renewed every 5 minutes so the server-side
 * idle clock matches what they are actually doing.
 */
export function IdleGuard({ onSignOut }: { onSignOut: () => void }) {
  const { m } = useI18n();
  const [left, setLeft] = useState<number | null>(null);
  const lastRefresh = useRef(Date.now());
  const signOutRef = useRef(onSignOut);
  signOutRef.current = onSignOut;

  useEffect(() => {
    let last = 0;
    const onActivity = () => {
      const now = Date.now();
      if (now - last < 1000) return;
      last = now;
      if (idleFor() < IDLE_LIMIT_MS - WARN_BEFORE_MS) markActivity();
    };
    const events = ['pointerdown', 'keydown', 'scroll', 'touchstart', 'wheel'] as const;
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    const tick = setInterval(() => {
      const idle = idleFor();
      if (idle >= IDLE_LIMIT_MS) {
        clearInterval(tick);
        signOutRef.current();
        return;
      }
      setLeft(idle >= IDLE_LIMIT_MS - WARN_BEFORE_MS ? Math.ceil((IDLE_LIMIT_MS - idle) / 1000) : null);
      if (idle < KEEPALIVE_MS && Date.now() - lastRefresh.current > KEEPALIVE_MS) {
        lastRefresh.current = Date.now();
        void refreshSession();
      }
    }, 1000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, onActivity));
      clearInterval(tick);
    };
  }, []);

  const stay = () => {
    markActivity();
    lastRefresh.current = Date.now();
    void refreshSession();
    setLeft(null);
  };

  return (
    <Dialog open={left !== null} onOpenChange={(o) => (!o ? stay() : undefined)} title={m.idle.title} description={fill(m.idle.body, { seconds: left ?? 0 })}>
      <DialogActions>
        <Button variant="secondary" onClick={onSignOut}>
          {m.idle.leave}
        </Button>
        <Button variant="primary" onClick={stay}>
          {m.idle.stay}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
