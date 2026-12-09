
import type { Metadata } from 'next';

import { Suspense } from 'react';

import Link from 'next/link';

import { cookies } from 'next/headers';

import {
  ArrowLeft,
  MailCheck,
} from 'lucide-react';

import {
  CustomerAuthForm,
} from '@/src/components/customer-auth-form';

import {
  validEmail,
} from '@/src/lib/customer/auth-policy';

import '../page.css';

/* =====================================================
   GOLDEN ROSE — PASSWORD RECOVERY VERIFICATION
===================================================== */

export const metadata: Metadata = {
  title: 'Verify recovery code',

  description:
    'Verify your six-digit Golden Rose account recovery code.',

  robots: {
    index: false,
    follow: false,
  },

  referrer: 'no-referrer',
};

const RECOVERY_EMAIL_COOKIE =
  'gr-recovery-email';

/* =====================================================
   READ THE PREVIOUS RECOVERY REQUEST

   The email is stored in a short-lived HttpOnly
   cookie instead of being exposed in the URL.

   The cookie never authorizes a password reset.
===================================================== */

async function RecoveryVerificationForm() {
  const store =
    await cookies();

  const saved =
    store.get(
      RECOVERY_EMAIL_COOKIE,
    )?.value ?? '';

  const email =
    validEmail(saved)
      ? saved
      : '';

  return (
    <>
      <p className="gr-auth-intro">
        {email
          ? 'If an account exists for the email address below, a recovery code has been requested. Enter the six-digit code from your latest email.'
          : 'Enter the email address associated with your account and the six-digit code from your recovery email.'}
      </p>

      <CustomerAuthForm
        mode="verify-recovery"
        initialEmail={email}
      />
    </>
  );
}

/* =====================================================
   VERIFICATION SCREEN
===================================================== */

export default function VerifyRecoveryPage() {
  return (
    <main className="gr-auth gr-simple-auth">
      <div className="gr-simple-auth-container">

        <Link
          href="/account/forgot-password"
          className="gr-simple-auth-return"
        >
          <ArrowLeft
            size={16}
            aria-hidden="true"
          />

          Back to password recovery
        </Link>

        <section
          className="gr-auth-panel gr-simple-auth-panel"
          aria-labelledby="recovery-title"
        >

          <div className="gr-recovery-icon">
            <MailCheck
              size={30}
              strokeWidth={1.7}
              aria-hidden="true"
            />
          </div>

          <p className="gr-auth-kicker">
            ACCOUNT RECOVERY
          </p>

          <h1 id="recovery-title">
            Check your email
          </h1>

          <Suspense
            fallback={
              <p
                role="status"
                className="gr-auth-intro"
              >
                Loading your recovery request…
              </p>
            }
          >
            <RecoveryVerificationForm />
          </Suspense>

          <nav
            className="gr-auth-links gr-simple-auth-links"
            aria-label="Account recovery options"
          >
            <p>
              Didn't receive a code?
              {' '}

              <Link href="/account/forgot-password">
                Request a new code
              </Link>
            </p>

            <p>
              Check your inbox and spam folder.
              Use the most recent recovery email.
            </p>

            <Link href="/account/login">
              Return to sign in
            </Link>
          </nav>

        </section>

        <footer className="gr-simple-auth-footer">
          <span>
            Golden Rose Perfume
          </span>

          <Link href="/contact">
            Need help?
          </Link>
        </footer>

      </div>
    </main>
  );
}