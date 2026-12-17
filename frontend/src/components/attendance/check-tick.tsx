import s from './check-tick.module.css';

/** A circle that draws itself, then a tick. Shown once when a check-in is accepted. With reduced motion it appears already drawn. */
export function CheckTick({ size = 72 }: { size?: number }) {
  return (
    <svg className={s.tick} width={size} height={size} viewBox="0 0 52 52" aria-hidden>
      <circle className={s.circle} cx="26" cy="26" r="24" pathLength={1} />
      <path className={s.check} d="M15 27 l7.5 7.5 L37.5 19" pathLength={1} />
    </svg>
  );
}
