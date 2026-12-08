
import { createServerClient } from '@supabase/ssr';

import {
  NextResponse,
  type NextRequest,
} from 'next/server';

import {
  getSupabaseConfig,
} from '@/src/lib/supabase/config';

const ORDER_PATH =
  /^\/workspace\/customer-orders\/(GR-WA-[0-9]{7,18})\/?$/;

const ORDER_RETURN_COOKIE =
  'gr-order-return';

export async function proxy(
  request: NextRequest,
) {
  let response = NextResponse.next({
    request,
  });

  const responseHeaders = new Headers({
    'Cache-Control': 'private, no-store',
  });

  let hasIdentity: boolean | null = null;

  try {
    const {
      url,
      publishableKey,
    } = getSupabaseConfig();

    const supabase = createServerClient(
      url,
      publishableKey,
      {
        cookies: {
          getAll: () =>
            request.cookies.getAll(),

          setAll(cookies, headers) {
            for (const { name, value } of cookies) {
              request.cookies.set(name, value);
            }

            const previousCookies =
              response.cookies.getAll();

            response = NextResponse.next({
              request,
            });

            for (const cookie of previousCookies) {
              response.cookies.set(cookie);
            }

            for (
              const {
                name,
                value,
                options,
              } of cookies
            ) {
              response.cookies.set(
                name,
                value,
                options,
              );
            }

            for (
              const [name, value] of
              Object.entries(headers)
            ) {
              responseHeaders.set(name, value);
            }
          },
        },
      },
    );

    const {
      data,
      error,
    } = await supabase.auth.getClaims();

    hasIdentity =
      !error &&
      typeof data?.claims?.sub === 'string' &&
      Boolean(data.claims.sub);

  } catch {
    /*
     * The workspace and its server actions remain
     * responsible for authoritative authorization.
     *
     * An unavailable authentication service must
     * never grant access to business information.
     */
  }

  const requestedOrder =
    ORDER_PATH.exec(
      request.nextUrl.pathname,
    );

  /*
   * Preserve the exact WhatsApp order reference
   * when a signed-out owner opens the link.
   *
   * This cookie stores navigation information only.
   * It does not grant access to the order.
   */

  if (
    request.method === 'GET' &&
    requestedOrder &&
    hasIdentity === false
  ) {
    const reference = requestedOrder[1];

    const loginUrl = new URL(
      '/staff/login',
      request.url,
    );

    loginUrl.searchParams.set(
      'reason',
      'session',
    );

    const redirectResponse =
      NextResponse.redirect(loginUrl);

    for (
      const cookie of
      response.cookies.getAll()
    ) {
      redirectResponse.cookies.set(cookie);
    }

    redirectResponse.cookies.set(
      ORDER_RETURN_COOKIE,
      reference,
      {
        httpOnly: true,

        secure:
          request.nextUrl.protocol === 'https:',

        sameSite: 'lax',

        path: '/staff/login',

        maxAge: 15 * 60,
      },
    );

    redirectResponse.headers.set(
      'Cache-Control',
      'private, no-store',
    );

    redirectResponse.headers.set(
      'Referrer-Policy',
      'no-referrer',
    );

    return redirectResponse;
  }

  if (
    requestedOrder ||
    request.nextUrl.pathname.startsWith(
      '/order-review/',
    )
  ) {
    responseHeaders.set(
      'Referrer-Policy',
      'no-referrer',
    );
  }

  for (
    const [name, value] of responseHeaders
  ) {
    response.headers.set(name, value);
  }

  return response;
}

export const config = {
  matcher: [
    '/workspace/:path*',
    '/staff/login',
    '/account/:path*',
    '/shop/:slug',
    '/cart',
    '/checkout',
    '/order-review/:path*',
  ],
};
