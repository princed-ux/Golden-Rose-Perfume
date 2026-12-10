
'use client';

import {
  Suspense,
  useEffect,
  useRef,
} from 'react';

import Image from 'next/image';
import Link from 'next/link';

import {
  usePathname,
} from 'next/navigation';

import {
  ArrowRight,
  Menu,
  Search,
  ShoppingBag,
  UserRound,
} from 'lucide-react';

import {
  recheckShoppingBag,
  useShoppingBag,
} from '@/src/components/use-shopping-bag';

import './site-header.css';
import './account-access.css';

/* =====================================================
   GOLDEN ROSE PERFUME
   SHARED STOREFRONT HEADER

   Preserve:
   - Official Golden Rose logo
   - Announcement bar
   - Desktop navigation
   - Mobile navigation
   - Fragrance search
   - Customer account access
   - Staff login shortcut
   - Existing light/dark theme

   Add:
   - Synchronized shopping bag counter
   - Authentication-aware mobile navigation
===================================================== */

type NavItem = {
  href: string;
  label: string;
};

const NAV_ITEMS: readonly NavItem[] = [
  {
    href: '/',
    label: 'Discover',
  },
  {
    href: '/shop',
    label: 'Shop all',
  },
  {
    href: '/#categories',
    label: 'Categories',
  },
  {
    href: '/about',
    label: 'Our story',
  },
  {
    href: '/faq',
    label: 'Help & FAQ',
  },
  {
    href: '/contact',
    label: 'Contact',
  },
];

/* =====================================================
   PUBLIC NAVIGATION
===================================================== */

function PublicNavigation({
  mobile = false,
  pathname,
  bagCount = 0,
  signedIn = false,
  bagReady = false,
}: {
  mobile?: boolean;
  pathname: string | null;
  bagCount?: number;
  signedIn?: boolean;
  bagReady?: boolean;
}) {
  return (
    <nav
      aria-label={
        mobile
          ? 'Mobile customer navigation'
          : 'Customer site navigation'
      }
      className={
        mobile
          ? 'gr-site-mobile__links'
          : 'gr-site-nav'
      }
    >
      {NAV_ITEMS.map(({ href, label }) => {
        const active =
          pathname !== null &&
          (
            href === '/'

              ? pathname === '/'

              : href.startsWith('/#')

                ? false

                : pathname === href ||
                  (
                    href === '/shop' &&
                    pathname.startsWith('/shop/')
                  )
          );

        return (
          <Link
            key={href}
            href={href}
            aria-current={
              active
                ? 'page'
                : undefined
            }
          >
            {label}
          </Link>
        );
      })}

      {mobile && (
        <>
          <Link href="/account">
            My account
          </Link>

          <Link href="/cart">
            Shopping bag

            {bagCount > 0 && (
              <span
                style={{
                  marginInlineStart: 8,
                  color: 'var(--gr-theme-gold)',
                  fontWeight: 700,
                }}
              >
                ({bagCount})
              </span>
            )}
          </Link>

          {/* GUEST-ONLY AUTHENTICATION SHORTCUTS */}

          {bagReady && !signedIn && (
            <div className="gr-site-mobile__account-actions">
              <Link href="/account/login">
                Sign in
              </Link>

              <Link href="/account/register">
                Create account
              </Link>
            </div>
          )}

          {/* PRESERVE SEPARATE STAFF ACCESS */}

          <Link
            href="/staff/login"
            className="gr-site-mobile__staff-link"
          >
            Staff login
          </Link>
        </>
      )}
    </nav>
  );
}

/* =====================================================
   SHARED STOREFRONT SEARCH
===================================================== */

function FragranceSearch({
  menu = false,
}: {
  menu?: boolean;
}) {
  const inputId = menu

    ? 'gr-site-mobile-search'

    : 'gr-site-search';

  return (
    <form
      action="/shop"
      method="get"
      className={
        menu
          ? 'gr-site-mobile__search'
          : 'gr-site-search'
      }
      role="search"
      aria-label={
        menu
          ? 'Search from the navigation menu'
          : 'Search fragrances'
      }
    >
      <Search
        size={17}
        strokeWidth={1.7}
        aria-hidden="true"
      />

      <label
        htmlFor={inputId}
        className="gr-site-sr-only"
      >
        Search fragrances
      </label>

      <input
        id={inputId}
        type="search"
        name="q"
        maxLength={120}
        autoComplete="off"
        placeholder="Search fragrances"
      />

      <button
        type="submit"
        aria-label="Submit fragrance search"
      >
        <ArrowRight
          size={17}
          aria-hidden="true"
        />
      </button>
    </form>
  );
}

/* =====================================================
   LIVE SHOPPING BAG ACTION

   The quantity comes from the same shared
   store used by AddToBag and ShoppingBagScreen.

   There is no separate header-side bag copy.
===================================================== */

function ShoppingBagLink({
  count,
  pathname,
}: {
  count: number;
  pathname: string | null;
}) {
  const description =
    count === 0

      ? 'Shopping bag, empty'

      : `Shopping bag, ${count} ${
          count === 1
            ? 'item'
            : 'items'
        }`;

  return (
    <Link
      href="/cart"
      className="gr-site-header__icon gr-site-header__bag"
      aria-label={description}
      aria-current={
        pathname === '/cart' ||
        pathname === '/checkout'

          ? 'page'

          : undefined
      }
      title={description}
      style={{
        position: 'relative',
        flexShrink: 0,
      }}
    >
      <ShoppingBag
        size={20}
        strokeWidth={1.6}
        aria-hidden="true"
      />

      {count > 0 && (
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 3,
            insetInlineEnd: -3,

            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',

            minWidth: 18,
            height: 18,

            paddingInline: 4,

            borderRadius: 999,

            border:
              '1px solid var(--gr-site-bg)',

            background:
              'var(--gr-theme-strong)',

            color:
              'var(--gr-theme-on-strong)',

            fontSize: 10,
            fontWeight: 700,
            lineHeight: 1,
            fontVariantNumeric: 'tabular-nums',

            pointerEvents: 'none',
          }}
        >
          {count > 99 ? '99+' : count}
        </span>
      )}

      <span
        className="gr-site-sr-only"
        aria-live="polite"
        aria-atomic="true"
      >
        {description}
      </span>
    </Link>
  );
}

/* =====================================================
   HEADER PRESENTATION
===================================================== */

function SiteHeaderContent({
  pathname,
}: {
  pathname: string | null;
}) {
  const mobileMenuRef =
    useRef<HTMLDetailsElement>(null);

  const {
    ready,
    unavailable,
    signedIn,
    lines,
  } = useShoppingBag();

  const bagCount =
    ready && !unavailable

      ? lines.reduce(
          (total, item) =>
            total + item.quantity,
          0,
        )

      : 0;

  useEffect(() => {
    if (mobileMenuRef.current) {
      mobileMenuRef.current.open = false;
    }

    /*
     * Recheck session identity on navigation.
     * Quantity updates do not trigger this effect.
     */

    if (pathname !== null) {
      recheckShoppingBag(pathname);
    }

  }, [pathname]);

  return (
    <>
      {/* BRAND ANNOUNCEMENT */}

      <div className="gr-site-announcement">
        <span>
          GOLDEN ROSE PERFUME
        </span>

        <span
          className="gr-site-announcement__star"
          aria-hidden="true"
        >
          ✳
        </span>

        <span>
          THE BEAUTY OF FRAGRANCE
        </span>
      </div>

      {/* MAIN STOREFRONT HEADER */}

      <header className="gr-site-header">
        <div className="gr-site-header__inner">

          {/* EXISTING OFFICIAL BRAND IDENTITY */}

          <Link
            href="/"
            className="gr-site-brand"
            aria-label="Golden Rose Perfume homepage"
          >
            <span className="gr-site-brand__mark">
              <Image
                src="/assets/brand/golden-rose-logo.png"
                alt=""
                width={1188}
                height={1324}
                sizes="64px"
                className="gr-site-brand__image"
              />
            </span>

            <span className="gr-site-brand__name">
              <strong>
                Golden Rose
              </strong>

              <small>
                PERFUME
              </small>
            </span>
          </Link>

          {/* DESKTOP NAVIGATION */}

          <PublicNavigation
            pathname={pathname}
          />

          {/* SEARCH, ACCOUNT AND BAG */}

          <div className="gr-site-header__actions">

            <FragranceSearch />

            {/* CUSTOMER ACCOUNT */}

            <Link
              href="/account"
              className="gr-site-header__icon gr-site-header__account"
              aria-label={
                signedIn

                  ? 'Your Golden Rose account'

                  : 'Your account, sign in or register'
              }
              aria-current={
                pathname === '/account' ||
                pathname?.startsWith('/account/')

                  ? 'page'

                  : undefined
              }
            >
              <UserRound
                size={20}
                strokeWidth={1.6}
                aria-hidden="true"
              />

              <span>
                Account
              </span>
            </Link>

            {/* SYNCHRONIZED SHOPPING BAG */}

            <ShoppingBagLink
              count={bagCount}
              pathname={pathname}
            />

            {/* RESPONSIVE MOBILE MENU */}

            <details
              className="gr-site-mobile"
              ref={mobileMenuRef}
            >
              <summary
                aria-label="Open navigation menu"
              >
                <Menu
                  size={23}
                  aria-hidden="true"
                />
              </summary>

              <div className="gr-site-mobile__panel">

                <FragranceSearch menu />

                <PublicNavigation
                  mobile
                  pathname={pathname}
                  bagCount={bagCount}
                  signedIn={signedIn}
                  bagReady={
                    ready && !unavailable
                  }
                />

              </div>
            </details>
          </div>
        </div>
      </header>
    </>
  );
}

/* =====================================================
   RUNTIME-AWARE HEADER

   Preserve the existing Suspense boundary
   for Next.js Cache Components.
===================================================== */

function RouteAwareSiteHeader() {
  const pathname =
    usePathname();

  return (
    <SiteHeaderContent
      pathname={pathname}
    />
  );
}

/* =====================================================
   PUBLIC HEADER ENTRY
===================================================== */

export function SiteHeader() {
  return (
    <Suspense
      fallback={
        <SiteHeaderContent
          pathname={null}
        />
      }
    >
      <RouteAwareSiteHeader />
    </Suspense>
  );
}