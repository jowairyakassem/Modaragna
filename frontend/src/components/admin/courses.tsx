'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { fill } from '@/lib/format';
import { Button, Notice, ui } from '@/components/ui';
import { Dialog, DialogActions } from '@/components/ui/dialog';
import { useSubmit } from '@/components/ui/use-submit';

type Person = { id: string; fullName: string };

export function AssignInstructors({ course, current, instructors }: { course: { id: string; code: string }; current: Person[]; instructors: Person[] }) {
  const { m } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set(current.map((c) => c.id)));
  const { busy, flash, setFlash, run } = useSubmit();
  return (
    <>
      <Button
        size="small"
        onClick={() => {
          setPicked(new Set(current.map((c) => c.id)));
          setFlash(null);
          setOpen(true);
        }}
      >
        {m.courses.assign}
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title={fill(m.courses.assignTitle, { course: course.code })} description={m.courses.assignLead}>
        <form
          className={ui.formGrid}
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await run(() => api(`/users/courses/${course.id}/instructors`, { method: 'PUT', body: { instructorIds: [...picked] } }));
            if (ok) {
              setOpen(false);
              router.refresh();
            }
          }}
        >
          {flash ? <Notice tone={flash.tone} live>{flash.text}</Notice> : null}
          <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: '0.5rem', maxBlockSize: '18rem', overflowY: 'auto' }}>
            <legend className="visually-hidden">{m.courses.instructors}</legend>
            {instructors.map((p) => (
              <label key={p.id} className={ui.checkbox}>
                <input
                  type="checkbox"
                  checked={picked.has(p.id)}
                  onChange={(e) => {
                    const next = new Set(picked);
                    if (e.target.checked) next.add(p.id);
                    else next.delete(p.id);
                    setPicked(next);
                  }}
                />
                {p.fullName}
              </label>
            ))}
          </fieldset>
          <DialogActions>
            <Button onClick={() => setOpen(false)}>{m.common.cancel}</Button>
            <Button type="submit" variant="primary" busy={busy}>{m.common.save}</Button>
          </DialogActions>
        </form>
      </Dialog>
    </>
  );
}

export function SisSync() {
  const { m } = useI18n();
  const router = useRouter();
  const { busy, flash, run } = useSubmit();
  return (
    <div className={ui.formGrid}>
      {flash ? <Notice tone={flash.tone} live>{flash.text}</Notice> : null}
      <div>
        <Button
          busy={busy}
          onClick={async () => {
            const r = await run(() => api<{ courses: number; enrollments: number }>('/users/sis/sync', { method: 'POST' }));
            if (r) router.refresh();
          }}
        >
          <RefreshCw size={16} aria-hidden />
          {m.courses.sync}
        </Button>
      </div>
    </div>
  );
}
