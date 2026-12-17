'use client';

import * as D from '@radix-ui/react-dialog';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { BookOpen, DoorOpen, FileText, Search, User } from 'lucide-react';
import type { Role } from '@modaragna/contracts';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { fill } from '@/lib/format';
import { pick } from '@/lib/pick';
import { navFor } from './nav-items';
import s from './palette.module.css';

type Kind = 'pages' | 'rooms' | 'courses' | 'people';
type Hit = { id: string; kind: Kind; label: string; sub?: string; href: string; terms: string };

type Space = { id: string; name: string; nameAr: string | null; floor: number; buildingId: string; buildingCode: string; buildingName: string; buildingNameAr: string | null };
type Course = { id: string; code: string; title: string; titleAr: string | null };
type Person = { id: string; fullName: string; fullNameAr: string | null; email: string; studentNumber: string | null };

const ICON = { pages: FileText, rooms: DoorOpen, courses: BookOpen, people: User } as const;
const norm = (v: string) => v.toLocaleLowerCase().normalize('NFKD').replace(/[ً-ٰٟ]/g, '');

/** Where a room or course opens for each role; null means the role has no page for it. */
function roomHref(role: Role, sp: Space) {
  if (role === 'administrator' || role === 'facility_manager') return `/twin/${sp.buildingId}`;
  if (role === 'it_administrator') return `/campus?building=${sp.buildingId}`;
  return null;
}
function courseHref(role: Role, c: Course) {
  if (role === 'student') return `/lectures?course=${c.id}`;
  if (role === 'instructor') return '/teaching';
  if (role === 'it_administrator') return '/courses';
  return null;
}

/** Ctrl+K (⌘K on a Mac) opens a search over pages, rooms, courses and, for IT, people. */
export function CommandPalette({ role, open, onOpenChange }: { role: Role; open: boolean; onOpenChange: (v: boolean) => void }) {
  const { m, locale } = useI18n();
  const router = useRouter();
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [data, setData] = useState<{ spaces: Space[]; courses: Course[] } | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenChange(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onOpenChange]);

  // Rooms and courses load once, the first time the palette opens.
  useEffect(() => {
    if (!open || data) return;
    const wantsRooms = role === 'administrator' || role === 'facility_manager' || role === 'it_administrator';
    const wantsCourses = role !== 'administrator' && role !== 'facility_manager';
    Promise.all([
      wantsRooms ? api<{ items: Space[] }>('/campus/spaces').then((r) => r.items).catch(() => []) : Promise.resolve([]),
      wantsCourses ? api<{ items: Course[] }>('/users/courses').then((r) => r.items).catch(() => []) : Promise.resolve([]),
    ]).then(([spaces, courses]) => setData({ spaces, courses }));
  }, [open, data, role]);

  // People are searched on the server, for IT administrators only.
  useEffect(() => {
    if (role !== 'it_administrator' || query.trim().length < 2) {
      setPeople([]);
      return;
    }
    setSearching(true);
    const t = setTimeout(() => {
      api<{ items: Person[] }>(`/users/users?q=${encodeURIComponent(query.trim())}&pageSize=8`)
        .then((r) => setPeople(r.items))
        .catch(() => setPeople([]))
        .finally(() => setSearching(false));
    }, 200);
    return () => clearTimeout(t);
  }, [query, role]);

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  const all = useMemo<Hit[]>(() => {
    const pages: Hit[] = navFor(role).flatMap((g) =>
      g.items.map((i) => ({ id: `p${i.href}`, kind: 'pages' as const, label: m.nav[i.label], sub: m.nav[g.label], href: i.href, terms: `${m.nav[i.label]} ${i.href}` })),
    );
    const rooms: Hit[] = (data?.spaces ?? []).flatMap((sp) => {
      const href = roomHref(role, sp);
      if (!href) return [];
      const label = pick(locale, sp.name, sp.nameAr);
      const building = pick(locale, sp.buildingName, sp.buildingNameAr);
      return [{ id: `r${sp.id}`, kind: 'rooms' as const, label, sub: fill(m.palette.roomIn, { building, floor: sp.floor }), href, terms: `${sp.name} ${sp.nameAr ?? ''} ${sp.buildingCode} ${sp.buildingName}` }];
    });
    const courses: Hit[] = (data?.courses ?? []).flatMap((c) => {
      const href = courseHref(role, c);
      if (!href) return [];
      return [{ id: `c${c.id}`, kind: 'courses' as const, label: pick(locale, c.title, c.titleAr), sub: c.code, href, terms: `${c.code} ${c.title} ${c.titleAr ?? ''}` }];
    });
    return [...pages, ...rooms, ...courses];
  }, [data, role, locale, m]);

  const hits = useMemo(() => {
    const q = norm(query.trim());
    const local = q ? all.filter((h) => norm(`${h.label} ${h.terms}`).includes(q)) : all.filter((h) => h.kind === 'pages');
    const groups: Record<Kind, Hit[]> = { pages: [], rooms: [], courses: [], people: [] };
    for (const h of local) if (groups[h.kind].length < 8) groups[h.kind].push(h);
    groups.people = people.map((p) => ({
      id: `u${p.id}`,
      kind: 'people' as const,
      label: pick(locale, p.fullName, p.fullNameAr),
      sub: p.studentNumber ?? p.email,
      href: `/users/${p.id}`,
      terms: '',
    }));
    return (['pages', 'rooms', 'courses', 'people'] as const).map((k) => ({ kind: k, items: groups[k] })).filter((g) => g.items.length > 0);
  }, [all, query, people, locale]);

  const flat = hits.flatMap((g) => g.items);
  useEffect(() => setActive(0), [query]);
  const current = flat[Math.min(active, flat.length - 1)];

  const go = (h: Hit) => {
    onOpenChange(false);
    router.push(h.href);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!flat.length) return;
      const next = (active + (e.key === 'ArrowDown' ? 1 : -1) + flat.length) % flat.length;
      setActive(next);
      document.getElementById(`${listId}-${flat[next]?.id}`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && current) {
      e.preventDefault();
      go(current);
    }
  };

  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className={s.overlay} />
        <D.Content
          className={s.panel}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            inputRef.current?.focus();
          }}
        >
          <D.Title className="visually-hidden">{m.palette.title}</D.Title>
          <D.Description className="visually-hidden">{m.palette.hint}</D.Description>
          <div className={s.searchRow}>
            <Search size={18} aria-hidden />
            <input
              ref={inputRef}
              className={s.input}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={m.palette.placeholder}
              aria-label={m.palette.placeholder}
              role="combobox"
              aria-expanded
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={current ? `${listId}-${current.id}` : undefined}
              autoComplete="off"
              spellCheck={false}
            />
            <kbd className={s.kbd}>Esc</kbd>
          </div>
          <div className={s.results} id={listId} role="listbox" aria-label={m.palette.title}>
            {hits.map((g) => (
              <div role="group" key={g.kind} aria-labelledby={`${listId}-g-${g.kind}`}>
                <div className={s.groupLabel} id={`${listId}-g-${g.kind}`} role="presentation">
                  {m.palette[g.kind]}
                </div>
                {g.items.map((h) => {
                  const Icon = ICON[h.kind];
                  const selected = current?.id === h.id;
                  return (
                    <div
                      key={h.id}
                      id={`${listId}-${h.id}`}
                      role="option"
                      aria-selected={selected}
                      className={s.option}
                      onMouseMove={() => setActive(flat.indexOf(h))}
                      onClick={() => go(h)}
                    >
                      <Icon size={16} aria-hidden />
                      <span className={s.optLabel}>{h.label}</span>
                      {h.sub ? <span className={s.optSub}>{h.sub}</span> : null}
                    </div>
                  );
                })}
              </div>
            ))}
            {flat.length === 0 ? (
              <p className={s.empty} role="status">
                {searching ? m.palette.loading : fill(m.palette.empty, { query: query.trim() })}
              </p>
            ) : null}
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
