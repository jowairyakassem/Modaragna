import { Shell } from '@/components/shell/shell';
import { getMe } from '@/lib/session';
import { tryServerFetch } from '@/lib/api-server';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  const count = await tryServerFetch<{ unread: number }>('notification', '/unread-count');
  return (
    <Shell user={{ fullName: me.fullName, fullNameAr: me.fullNameAr, role: me.role, email: me.email }} unread={count?.unread ?? 0}>
      {children}
    </Shell>
  );
}
