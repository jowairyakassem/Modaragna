import { Shell } from '@/components/shell/shell';
import { getMe } from '@/lib/session';
import { tryServerFetch } from '@/lib/api-server';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  const [count, sim] = await Promise.all([
    tryServerFetch<{ unread: number }>('notification', '/unread-count'),
    tryServerFetch<{ simulated: boolean }>('externals', '/sim/status'),
  ]);
  return (
    <Shell user={{ fullName: me.fullName, fullNameAr: me.fullNameAr, role: me.role, email: me.email }} unread={count?.unread ?? 0} simulated={sim?.simulated ?? false}>
      {children}
    </Shell>
  );
}
