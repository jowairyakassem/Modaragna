import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch, ServiceError, tryServerFetch } from '@/lib/api-server';
import { pick } from '@/lib/pick';
import { Notice, PageHeader, Panel, Tag } from '@/components/ui';
import { can } from '@modaragna/contracts';
import { UserEdit, type EditableUser, type DepartmentOption } from '@/components/admin/user-edit';
import { UserCapabilities, type UserCapability } from '@/components/admin/user-capabilities';
import { fill } from '@/lib/format';
import s from '../../pages.module.css';

export const metadata: Metadata = { title: 'User' };

export default async function UserPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> }) {
  const me = await requireRole('administrator', 'it_administrator');
  const { id } = await params;
  const sp = await searchParams;
  const { m, locale } = await getI18n();
  let data: { user: EditableUser & { createdAt: string }; courses: { id: string; code: string; title: string; relation: 'instructor' | 'student' }[]; capabilities: UserCapability[] };
  try {
    data = await serverFetch('user', `/users/${encodeURIComponent(id)}`);
  } catch (e) {
    if (e instanceof ServiceError && [400, 404].includes(e.status)) notFound();
    throw e;
  }
  const u = data.user;
  const canManage = can(me.role, 'users.manage');
  const depts = await tryServerFetch<{ items: DepartmentOption[] }>('campus', '/departments');
  const departments = depts?.items ?? [];
  return (
    <>
      <Link href="/users" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', marginBlockEnd: '0.75rem', fontSize: 'var(--step--1)' }}>
        <ArrowLeft size={14} aria-hidden className="flip-rtl" />
        {m.users.back}
      </Link>
      <PageHeader title={pick(locale, u.fullName, u.fullNameAr)} lead={`${m.roles[u.role]} · ${u.email}`} />
      {sp.created ? (
        <div style={{ marginBlockEnd: '1rem' }}>
          <Notice tone="ok" live>{fill(m.users.created, { email: u.email })}</Notice>
        </div>
      ) : null}
      <div className={s.cols}>
        <Panel title={m.users.details} actions={!u.active ? <Tag>{m.users.inactive}</Tag> : undefined}>
          <UserEdit user={u} isSelf={u.id === me.id} canManage={canManage} departments={departments} />
        </Panel>
        {u.role === 'instructor' || u.role === 'teaching_assistant' ? (
          <Panel title={m.userOps.capabilities}>
            <UserCapabilities userId={u.id} items={data.capabilities ?? []} canManage={canManage} />
          </Panel>
        ) : null}
        <Panel title={m.users.courses} flush>
          {data.courses.length === 0 ? (
            <p className={s.muted} style={{ padding: '1rem 1.25rem' }}>{m.users.noCourses}</p>
          ) : (
            <ul className={s.list}>
              {data.courses.map((c) => (
                <li key={`${c.id}-${c.relation}`} className={s.spread}>
                  <span>
                    <span className={s.itemTitle}>{c.code}</span>
                    <span className={s.itemMeta}>{c.title}</span>
                  </span>
                  <Tag>{m.users[`relation_${c.relation}`]}</Tag>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
