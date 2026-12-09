
import { Suspense, type ReactNode } from 'react';

import Image from 'next/image';
import Link from 'next/link';
import { redirect } from 'next/navigation';

import {
  ArrowUpRight,
  BriefcaseBusiness,
} from 'lucide-react';

import {
  CustomerAuthForm,
} from '@/src/components/customer-auth-form';

import {
  getCustomer,
} from '@/src/lib/customer/session';

import './page.css';
import './login/scent.css';
import '@/src/components/account-access.css';

/* =====================================================
   GOLDEN ROSE — CUSTOMER LOGIN AND REGISTRATION

   Restore the original editorial split-screen layout.
   Password recovery continues to use its own centered
   authentication form.

   The public SiteHeader is supplied by the root
   PublicHeaderBridge.
===================================================== */

const copy = {
  login: {
    image: '/assets/hero/hero-01.png',
    imageAlt:
      'A red fragrance bottle with a sculpted gold cap beside a crimson rose',
    eyebrow: 'Customer sign in',
    heading: 'Welcome',
    accent: 'back.',
    description:
      'Sign in to continue your Golden Rose fragrance journey.',
  },

  register: {
    image: '/assets/hero/hero-03.png',
    imageAlt:
      'A ruby glass perfume bottle with a gold cap surrounded by red roses',
    eyebrow: 'Customer registration',
    heading: 'Make it',
    accent: 'yours.',
    description:
      'Create your Golden Rose account and discover your next signature scent.',
  },
};

type AuthMode = keyof typeof copy;

interface CustomerAuthLayoutProps {
  mode: AuthMode;
  notice?: ReactNode;
}

/*
 * Preserve the existing animated fragrance visual.
 */

const trails = [
  'M-45 754 C142 735 308 655 262 548 S109 439 166 322 S329 175 403 30',
  'M-38 720 C123 735 297 615 220 507 S109 420 182 309 S341 211 450 -25',
  'M-36 784 C167 762 340 678 300 565 S146 459 214 339 S410 208 485 2',
];

const particles = [
  { left: '13%', top: '57%', animationDelay: '-1s' },
  { left: '23%', top: '47%', animationDelay: '-6s' },
  { left: '31%', top: '29%', animationDelay: '-3s' },
  { left: '37%', top: '55%', animationDelay: '-8s' },
  { left: '42%', top: '21%', animationDelay: '-4s' },
  { left: '58%', top: '35%', animationDelay: '-9s' },
  { left: '72%', top: '16%', animationDelay: '-2s' },
];

function FragranceMotion({ mode }: { mode: AuthMode }) {
  const gradient = `gr-boutique-scent-${mode}`;

  return (
    <div
      className="gr-boutique__motion"
      aria-hidden="true"
    >
      <svg
        className="gr-boutique__scent"
        viewBox="0 0 800 900"
        preserveAspectRatio="none"
        focusable="false"
      >
        <defs>
          <linearGradient
            id={gradient}
            x1="0%"
            y1="100%"
            x2="85%"
            y2="0%"
          >
            <stop
              offset="0%"
              stopColor="#c08b48"
              stopOpacity="0"
            />

            <stop
              offset="28%"
              stopColor="#f1ca83"
              stopOpacity=".52"
            />

            <stop
              offset="64%"
              stopColor="#fff0cd"
              stopOpacity=".9"
            />

            <stop
              offset="100%"
              stopColor="#dfb777"
              stopOpacity="0"
            />
          </linearGradient>
        </defs>

        {trails.map(trail => (
          <path
            key={trail}
            d={trail}
            pathLength={100}
            stroke={`url(#${gradient})`}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>

      {particles.map(particle => (
        <span
          key={particle.left}
          className="gr-boutique__particle"
          style={particle}
        />
      ))}
    </div>
  );
}

/*
 * Scope the restored split-screen styles separately
 * from the centered recovery page styling.
 */

const splitLayoutStyles = `
  body:has(.gr-public-auth-header)
    .gr-auth.gr-boutique[data-auth-mode] {
    display: block;
    padding: 0;
    min-height: calc(100svh - 140px);
    --boutique-header-height: 140px;
  }

  body:has(.gr-public-auth-header)
    .gr-boutique[data-auth-mode]
    .gr-boutique__intro h1 {
    font-family: Georgia, 'Times New Roman', serif;
    font-weight: 400;
    font-size: clamp(34px, 4vw, 54px);
    letter-spacing: -.045em;
    line-height: 1.1;
  }

  body:has(.gr-public-auth-header)
    .gr-boutique[data-auth-mode]
    .gr-boutique__intro h1 em {
    color: var(--gr-theme-gold);
    font-weight: 400;
  }

  .gr-boutique[data-auth-mode]
    .gr-boutique__links {
    margin-top: 24px;
  }

  .gr-boutique[data-auth-mode]
    .gr-access-staff {
    margin-top: 24px;
  }

  @media (max-width: 1059px) {
    body:has(.gr-public-auth-header)
      .gr-auth.gr-boutique[data-auth-mode] {
      --boutique-header-height: 110px;
    }
  }
`;

/* =====================================================
   AUTHENTICATION MODE SWITCHER
===================================================== */

function AuthenticationNavigation({
  mode,
}: {
  mode: AuthMode;
}) {
  return (
    <nav
      className="gr-access-tabs"
      aria-label="Choose customer account access"
    >
      <Link
        href="/account/login"
        aria-current={
          mode === 'login' ? 'page' : undefined
        }
      >
        Sign in
      </Link>

      <Link
        href="/account/register"
        aria-current={
          mode === 'register' ? 'page' : undefined
        }
      >
        Create account
      </Link>
    </nav>
  );
}

/*
 * Keep staff access separate from customer account
 * authentication. One shortcut is sufficient.
 */
function StaffAccessLink() {
  return (
    <div className="gr-access-staff">
      <BriefcaseBusiness
        size={19}
        strokeWidth={1.6}
        aria-hidden="true"
      />

      <div>
        <p>Are you a staff member?</p>

        <Link href="/staff/login">
          Staff login here

          <ArrowUpRight
            size={15}
            aria-hidden="true"
          />
        </Link>
      </div>
    </div>
  );
}

/* =====================================================
   ORIGINAL SPLIT-SCREEN PRESENTATION
===================================================== */

function AuthenticationContent({
  mode,
  notice,
}: CustomerAuthLayoutProps) {
  const content = copy[mode];

  return (
    <>
      <style>{splitLayoutStyles}</style>

      <main
        className={`gr-auth gr-boutique gr-boutique--${mode}`}
        data-auth-mode={mode}
      >
        <div className="gr-boutique__split">

          {/* EDITORIAL PRODUCT IMAGE */}

          <div className="gr-boutique__visual">
            <figure className="gr-boutique__stage">

              <div className="gr-boutique__image">
                <Image
                  src={content.image}
                  alt={content.imageAlt}
                  fill
                  preload
                  sizes="(max-width: 1059px) 100vw, 54vw"
                  className="gr-boutique__photo"
                />
              </div>

              <FragranceMotion mode={mode} />

              <figcaption className="gr-boutique__caption">
                <span>THE ART OF FRAGRANCE</span>

                <p>
                  Every scent
                  <br />
                  <em>tells a story.</em>
                </p>
              </figcaption>

            </figure>
          </div>

          {/* CUSTOMER AUTHENTICATION FORM */}

          <section
            className="gr-boutique__form-zone"
            aria-labelledby="boutique-title"
          >
            <div className="gr-boutique__glass">

              <AuthenticationNavigation mode={mode} />

              <div className="gr-boutique__intro">
                <p>{content.eyebrow}</p>

                <h1 id="boutique-title">
                  {content.heading}{' '}
                  <em>{content.accent}</em>
                </h1>

                <p>{content.description}</p>
              </div>

              {notice}

              <CustomerAuthForm
                key={mode}
                mode={mode}
              />

              <nav
                className="gr-boutique__links"
                aria-label="Customer authentication"
              >
                {mode === 'login' ? (
                  <>
                    <Link href="/account/forgot-password">
                      Forgot your password?
                    </Link>

                    <p>
                      New to Golden Rose?{' '}

                      <Link href="/account/register">
                        Create an account

                        <ArrowUpRight
                          size={13}
                          aria-hidden="true"
                        />
                      </Link>
                    </p>
                  </>
                ) : (
                  <p>
                    Already have an account?{' '}

                    <Link href="/account/login">
                      Sign in

                      <ArrowUpRight
                        size={13}
                        aria-hidden="true"
                      />
                    </Link>
                  </p>
                )}
              </nav>

              <StaffAccessLink />

            </div>
          </section>
        </div>
      </main>
    </>
  );
}

/* =====================================================
   SERVER-SIDE GUEST-ONLY GUARD

   An authenticated customer must never be presented
   with another login or registration form.

   getCustomer uses Supabase auth.getUser(), rather
   than trusting browser storage or user metadata.

   Do not restrict password recovery routes using
   this guard: those routes require their own signed
   recovery-session authorization.
===================================================== */

async function GuestOnlyAuthentication(
  props: CustomerAuthLayoutProps,
) {
  let customer: Awaited<ReturnType<typeof getCustomer>>;

  try {
    customer = await getCustomer();
  } catch {
    return (
      <main className="gr-auth">
        <section
          className="gr-auth-panel"
          role="alert"
        >
          <h1>Account service unavailable</h1>

          <p className="gr-auth-intro">
            Your account session could not be checked.
            Please try again shortly.
          </p>

          <a
            className="gr-auth-submit"
            href={
              props.mode === 'login'
                ? '/account/login'
                : '/account/register'
            }
          >
            Try again
          </a>
        </section>
      </main>
    );
  }

  /*
   * Keep redirect outside the catch block.
   * Next.js uses a navigation exception internally.
   */
  if (customer) {
    redirect('/account/dashboard');
  }

  return <AuthenticationContent {...props} />;
}

export function CustomerAuthLayout(
  props: CustomerAuthLayoutProps,
) {
  return (
    <Suspense
      fallback={
        <main className="gr-auth">
          <section
            className="gr-auth-panel"
            role="status"
            aria-live="polite"
          >
            Checking your account…
          </section>
        </main>
      }
    >
      <GuestOnlyAuthentication {...props} />
    </Suspense>
  );
}
