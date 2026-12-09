
import type { ReactNode } from 'react';

import Link from 'next/link';

import {
  ArrowLeft,
  ArrowUpRight,
  BriefcaseBusiness,
  ShieldCheck,
} from 'lucide-react';

import {
  CustomerAuthForm,
} from '@/src/components/customer-auth-form';

import './page.css';

/* =====================================================
   GOLDEN ROSE PERFUME
   CUSTOMER ACCOUNT ACCESS

   The public header is supplied by PublicHeaderBridge
   using the same SiteHeader as the storefront.

   Login and registration use a centered form rather
   than a large editorial image or split-screen layout.
===================================================== */

const copy = {
  login: {
    eyebrow: 'YOUR GOLDEN ROSE ACCOUNT',

    heading: 'Welcome back',

    description:
      'Sign in to access your account, saved fragrances and order history.',
  },

  register: {
    eyebrow: 'JOIN GOLDEN ROSE',

    heading: 'Create your account',

    description:
      'Discover fragrances, save your favourites and manage your orders.',
  },
};

type AuthMode =
  keyof typeof copy;

/* =====================================================
   SIGN IN / REGISTRATION NAVIGATION
===================================================== */

function AuthenticationNavigation({
  mode,
}: {
  mode: AuthMode;
}) {
  return (
    <nav
      className="gr-simple-auth-tabs"
      aria-label="Customer account access"
    >
      <Link
        href="/account/login"
        aria-current={
          mode === 'login'
            ? 'page'
            : undefined
        }
      >
        Sign in
      </Link>

      <Link
        href="/account/register"
        aria-current={
          mode === 'register'
            ? 'page'
            : undefined
        }
      >
        Create account
      </Link>
    </nav>
  );
}

/* =====================================================
   SEPARATE STAFF AUTHENTICATION

   Customer authentication must not be confused
   with access to the business workspace.
===================================================== */

function StaffAccessLink() {
  return (
    <div className="gr-simple-auth-staff">
      <BriefcaseBusiness
        size={21}
        strokeWidth={1.6}
        aria-hidden="true"
      />

      <div>
        <p>Golden Rose employee?</p>

        <Link href="/staff/login">
          Sign in to the staff workspace

          <ArrowUpRight
            size={14}
            aria-hidden="true"
          />
        </Link>
      </div>
    </div>
  );
}

/* =====================================================
   FORM-ONLY CUSTOMER AUTHENTICATION PAGE
===================================================== */

export function CustomerAuthLayout({
  mode,
  notice,
}: {
  mode: AuthMode;
  notice?: ReactNode;
}) {
  const content =
    copy[mode];

  return (
    <main className="gr-auth gr-simple-auth">
      <div className="gr-simple-auth-container">

        <Link
          href="/"
          className="gr-simple-auth-return"
        >
          <ArrowLeft
            size={16}
            aria-hidden="true"
          />

          Back to the store
        </Link>

        <section
          className="gr-auth-panel gr-simple-auth-panel"
          aria-labelledby="customer-auth-title"
        >

          <AuthenticationNavigation
            mode={mode}
          />

          <header className="gr-simple-auth-intro">
            <p className="gr-auth-kicker">
              {content.eyebrow}
            </p>

            <h1 id="customer-auth-title">
              {content.heading}
            </h1>

            <p className="gr-auth-intro">
              {content.description}
            </p>
          </header>

          {notice}

          <CustomerAuthForm
            key={mode}
            mode={mode}
          />

          <nav
            className="gr-auth-links gr-simple-auth-links"
            aria-label="Customer authentication options"
          >
            {mode === 'login' ? (
              <>
                <Link href="/account/forgot-password">
                  Forgot your password?
                </Link>

                <p>
                  Don't have an account?
                  {' '}

                  <Link href="/account/register">
                    Create an account
                  </Link>
                </p>
              </>
            ) : (
              <p>
                Already have an account?
                {' '}

                <Link href="/account/login">
                  Sign in
                </Link>
              </p>
            )}
          </nav>

          <StaffAccessLink />

          <div className="gr-simple-auth-security">
            <ShieldCheck
              size={16}
              aria-hidden="true"
            />

            <span>
              Secure customer account access
            </span>
          </div>

        </section>

        <footer className="gr-simple-auth-footer">
          <span>
            Golden Rose Perfume
          </span>

          <div>
            <Link href="/faq">
              Help & FAQ
            </Link>

            <Link href="/contact">
              Contact
            </Link>
          </div>
        </footer>

      </div>
    </main>
  );
}