import { getI18n } from '@/i18n/server';
import s from './loading.module.css';

/** Shown while a screen's data loads: grey shapes in the page's layout, announced once to screen readers. */
export default async function Loading() {
  const { m } = await getI18n();
  return (
    <div className={s.wrap} aria-busy="true">
      <span className="visually-hidden">{m.loading.page}</span>
      <div aria-hidden className={s.header}>
        <span className="skeleton" style={{ width: '38%', height: '1.75rem' }} />
        <span className="skeleton" style={{ width: '62%', height: '0.875rem' }} />
      </div>
      <div aria-hidden className={s.stats}>
        {[0, 1, 2, 3].map((i) => (
          <div className={s.card} key={i}>
            <span className="skeleton" style={{ width: '45%', height: '0.75rem' }} />
            <span className="skeleton" style={{ width: '30%', height: '1.5rem' }} />
          </div>
        ))}
      </div>
      <div aria-hidden className={s.panel}>
        <span className="skeleton" style={{ width: '24%', height: '1rem' }} />
        {[92, 84, 88, 70, 80].map((w, i) => (
          <span key={i} className="skeleton" style={{ width: `${w}%`, height: '0.875rem' }} />
        ))}
      </div>
    </div>
  );
}
