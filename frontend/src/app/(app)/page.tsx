import { redirect } from 'next/navigation';
import { getMe, HOME_BY_ROLE } from '@/lib/session';

export default async function Home() {
  const me = await getMe();
  redirect(HOME_BY_ROLE[me.role]);
}
