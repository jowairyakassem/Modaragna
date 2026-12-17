'use client';

import * as D from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';
import s from './ui.module.css';

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className={s.overlay} />
        <D.Content className={s.dialog} aria-describedby={description ? undefined : undefined}>
          <D.Title>{title}</D.Title>
          {description ? <D.Description className={s.dialogDesc}>{description}</D.Description> : <D.Description className="visually-hidden">{title}</D.Description>}
          {children}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

export function DialogActions({ children }: { children: ReactNode }) {
  return <div className={s.dialogActions}>{children}</div>;
}
