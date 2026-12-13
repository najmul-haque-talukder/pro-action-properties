import { NextResponse } from 'next/server';

const PROTECTED_PATHS = [
  '/dashboard',
  '/contacts',
  '/pipeline',
  '/templates',
  '/signatures',
  '/accountability',
  '/audit',
  '/ghl',
  '/settings',
  '/website.html'
];

export function proxy(request) {
  const { pathname } = request.nextUrl;

  if (PROTECTED_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    const sessionToken = request.cookies.get('proaction_session')?.value;
    if (!sessionToken) {
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('next', pathname);
      return NextResponse.redirect(loginUrl);
    }
    return NextResponse.redirect(new URL('/', request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/dashboard/:path*',
    '/contacts/:path*',
    '/pipeline/:path*',
    '/templates/:path*',
    '/signatures/:path*',
    '/accountability/:path*',
    '/audit/:path*',
    '/ghl/:path*',
    '/settings/:path*',
    '/website.html'
  ]
};
