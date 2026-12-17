import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import type { Role } from '@modaragna/contracts';
import { serverFetch } from './api-server';

export type Me = {
  id: string; email: string; fullName: string; fullNameAr: string | null; role: Role; locale: 'en' | 'ar';
  departmentId?: string | null; capabilities?: { capability: string; expiresAt: string | null }[];
};

/** The signed-in person, read once per request from the user service. */
export const getMe = cache(async (): Promise<Me> => {
  const { user } = await serverFetch<{ user: Me }>('user', '/me');
  return user;
});

export async function requireRole(...roles: Role[]): Promise<Me> {
  const me = await getMe();
  if (!roles.includes(me.role)) redirect('/');
  return me;
}

/** The page each role lands on after signing in. */
export const HOME_BY_ROLE: Record<Role, string> = {
  student: '/today',
  instructor: '/teaching',
  teaching_assistant: '/dashboard',
  administrator: '/dashboard',
  facility_manager: '/twin',
  it_administrator: '/dashboard',
};
