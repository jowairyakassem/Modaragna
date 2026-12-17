'use client';

import { useState, type ReactNode } from 'react';
import { useI18n } from '@/i18n/client';
import { Button, Notice } from './index';
import { Dialog, DialogActions } from './dialog';
import { useSubmit } from './use-submit';

/** A button that asks before doing something that cannot be undone. */
export function ConfirmButton({
  label,
  title,
  body,
  confirmLabel,
  onConfirm,
  variant = 'danger',
  size,
}: {
  label: ReactNode;
  title: ReactNode;
  body: ReactNode;
  confirmLabel?: ReactNode;
  onConfirm: () => Promise<unknown>;
  variant?: 'danger' | 'secondary' | 'ghost';
  size?: 'md' | 'small';
}) {
  const { m } = useI18n();
  const [open, setOpen] = useState(false);
  const { busy, flash, setFlash, run } = useSubmit();
  return (
    <>
      <Button variant={variant} size={size} onClick={() => { setFlash(null); setOpen(true); }}>
        {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title={title} description={body}>
        {flash ? <Notice tone={flash.tone} live>{flash.text}</Notice> : null}
        <DialogActions>
          <Button onClick={() => setOpen(false)}>{m.common.cancel}</Button>
          <Button
            variant={variant === 'danger' ? 'danger' : 'primary'}
            busy={busy}
            onClick={async () => {
              const ok = await run(async () => { await onConfirm(); return true; });
              if (ok) setOpen(false);
            }}
          >
            {confirmLabel ?? label}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
