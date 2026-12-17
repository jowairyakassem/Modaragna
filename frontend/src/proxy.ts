import { NextResponse, type NextRequest } from 'next/server';
import { serviceUrl } from '@modaragna/contracts';

const PUBLIC = ['/login', '/reset-password'];

/**
 * Runs before every page. A missing access cookie with a valid refresh cookie is
 * renewed here (navigating counts as activity); otherwise the person signs in.
 */
export async function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const isPublic = PUBLIC.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const access = req.cookies.get('mod_at')?.value;
  const refresh = req.cookies.get('mod_rt')?.value;

  if (access) {
    if (pathname === '/login') return NextResponse.redirect(new URL('/', req.url));
    return NextResponse.next();
  }

  if (refresh) {
    const res = await fetch(`${serviceUrl('user')}/auth/refresh`, {
      method: 'POST',
      headers: { cookie: `mod_rt=${refresh}`, 'user-agent': req.headers.get('user-agent') ?? '' },
    }).catch(() => null);
    if (res?.ok) {
      const { accessToken } = (await res.json()) as { accessToken: string };
      const headers = new Headers(req.headers);
      headers.set('cookie', `${req.headers.get('cookie') ?? ''}; mod_at=${accessToken}`);
      const next = pathname === '/login' ? NextResponse.redirect(new URL('/', req.url)) : NextResponse.next({ request: { headers } });
      for (const c of res.headers.getSetCookie()) next.headers.append('set-cookie', c);
      return next;
    }
    if (isPublic) {
      const out = NextResponse.next();
      out.cookies.delete('mod_rt');
      return out;
    }
    const out = NextResponse.redirect(new URL(`/login?expired=1&next=${encodeURIComponent(pathname + search)}`, req.url));
    out.cookies.delete('mod_rt');
    return out;
  }

  if (isPublic) return NextResponse.next();
  const target = pathname === '/' ? '/login' : `/login?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(new URL(target, req.url));
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|logo.png|mark.png|robots.txt).*)'],
};
