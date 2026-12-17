import Link from 'next/link';
import type { ComponentProps, ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, Loader2, OctagonAlert } from 'lucide-react';
import s from './ui.module.css';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type BtnProps = ComponentProps<'button'> & { variant?: Variant; size?: 'md' | 'small' | 'icon'; busy?: boolean };

export function Button({ variant = 'secondary', size = 'md', busy, className, children, disabled, ...rest }: BtnProps) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cx(s.btn, s[variant], size === 'small' && s.small, size === 'icon' && s.icon, className)}
    >
      {busy ? <Loader2 size={16} className={s.spin} aria-hidden /> : null}
      {children}
    </button>
  );
}

export function ButtonLink({
  variant = 'secondary',
  size = 'md',
  className,
  ...rest
}: ComponentProps<typeof Link> & { variant?: Variant; size?: 'md' | 'small' }) {
  return <Link {...rest} className={cx(s.btn, s[variant], size === 'small' && s.small, className)} />;
}

export function Field({
  label,
  hint,
  error,
  optional,
  htmlFor,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  optional?: string;
  htmlFor: string;
  children: ReactNode;
}) {
  return (
    <div className={s.field}>
      <label className={s.label} htmlFor={htmlFor}>
        {label}
        {optional ? <small>({optional})</small> : null}
      </label>
      {children}
      {hint && !error ? (
        <p className={s.hint} id={`${htmlFor}-hint`}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p className={s.fieldError} id={`${htmlFor}-error`} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function Input({ className, ...rest }: ComponentProps<'input'>) {
  return <input {...rest} className={cx(s.input, className)} />;
}
export function Select({ className, ...rest }: ComponentProps<'select'>) {
  return <select {...rest} className={cx(s.input, className)} />;
}
export function Textarea({ className, ...rest }: ComponentProps<'textarea'>) {
  return <textarea {...rest} className={cx(s.input, className)} />;
}

export function Panel({
  title,
  description,
  actions,
  flush,
  children,
  className,
  id,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  flush?: boolean;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section className={cx(s.panel, className)} aria-labelledby={title && id ? `${id}-title` : undefined} id={id}>
      {title ? (
        <header className={s.panelHead}>
          <div>
            <h2 id={id ? `${id}-title` : undefined}>{title}</h2>
            {description ? <p>{description}</p> : null}
          </div>
          {actions ? <div className={s.pageActions}>{actions}</div> : null}
        </header>
      ) : null}
      <div className={flush ? s.panelFlush : s.panelBody}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, lead, actions }: { title: ReactNode; lead?: ReactNode; actions?: ReactNode }) {
  return (
    <div className={s.pageHead}>
      <div>
        <h1>{title}</h1>
        {lead ? <p>{lead}</p> : null}
      </div>
      {actions ? <div className={s.pageActions}>{actions}</div> : null}
    </div>
  );
}

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'neutral';
export function Tag({ tone = 'neutral', icon, children }: { tone?: Tone; icon?: ReactNode; children: ReactNode }) {
  return (
    <span className={cx(s.tag, tone !== 'neutral' && s[`tag_${tone}`])}>
      {icon}
      {children}
    </span>
  );
}

const NOTICE_ICON = { ok: CheckCircle2, warn: AlertTriangle, bad: OctagonAlert, info: Info } as const;
export function Notice({ tone = 'info', children, live }: { tone?: keyof typeof NOTICE_ICON; children: ReactNode; live?: boolean }) {
  const Icon = NOTICE_ICON[tone];
  return (
    <div className={cx(s.notice, s[`notice_${tone}`])} role={live ? (tone === 'bad' ? 'alert' : 'status') : undefined}>
      <Icon size={16} aria-hidden />
      <div>{children}</div>
    </div>
  );
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={s.empty}>
      {icon}
      <h3>{title}</h3>
      {children ? <p>{children}</p> : null}
      {action}
    </div>
  );
}

/** A headline number. Tone colours the icon only, and the value when it is bad; the label always says what it is. */
export function Stat({ label, value, note, icon, tone, href }: { label: ReactNode; value: ReactNode; note?: ReactNode; icon?: ReactNode; tone?: 'ok' | 'warn' | 'bad'; href?: string }) {
  const body = (
    <>
      <span className={s.statHead}>
        <span className={s.statLabel}>{label}</span>
        {icon ? <span className={s.statIcon} aria-hidden>{icon}</span> : null}
      </span>
      <span className={s.statValue}>{value}</span>
      {note ? <span className={s.statNote}>{note}</span> : null}
    </>
  );
  const cls = cx(s.stat, tone && s[`stat_${tone}`]);
  return href ? <Link href={href} className={cx(cls, s.statLink)}>{body}</Link> : <div className={cls}>{body}</div>;
}

export const ui = s;
export { cx };
