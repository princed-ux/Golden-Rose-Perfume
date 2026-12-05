import { ActionButton } from '@/src/components/action-feedback';

import Link from 'next/link';

import {
  redirect,
} from 'next/navigation';

import {
  revalidatePath,
} from 'next/cache';

import {
  Check,
  Flower2,
  Snowflake,
  Sparkles,
  Smartphone,
} from 'lucide-react';

import {
  requireStaff,
} from '@/src/lib/golden-rose/staff';

import {
  createClient,
} from '@/src/lib/supabase/server';

/* =====================================================
   MOBILE APPEARANCE OPTIONS
===================================================== */

const PAGE =
  '/workspace/mobile-appearance';

const THEMES = [
  {
    id: 'classic',

    name: 'Classic',

    description:
      'The signature Golden Rose luxury appearance.',

    background: '#FAF8F4',
    primary: '#2D251E',
    accent: '#A78248',

    icon: Sparkles,
  },

  {
    id: 'christmas',

    name: 'Christmas',

    description:
      'Elegant festive styling with forest green and champagne accents.',

    background: '#F8F6F0',
    primary: '#173F32',
    accent: '#CEB477',

    icon: Snowflake,
  },

  {
    id: 'easter',

    name: 'Easter',

    description:
      'A soft lavender seasonal appearance inspired by spring.',

    background: '#F8F5FB',
    primary: '#584477',
    accent: '#9275B4',

    icon: Flower2,
  },
] as const;

type Theme =
  typeof THEMES[number]['id'];

function isTheme(
  value: unknown,
): value is Theme {
  return (
    value === 'classic' ||
    value === 'christmas' ||
    value === 'easter'
  );
}

/* =====================================================
   OWNER AUTHORIZATION
===================================================== */

async function requireOwner() {
  const staff =
    await requireStaff();

  if (staff.role !== 'owner') {
    redirect('/workspace');
  }

  return staff;
}

/* =====================================================
   SAVE APPEARANCE
===================================================== */

async function saveAppearance(
  formData: FormData,
) {
  'use server';

  await requireOwner();

  const theme = formData.get('theme');

  if (!isTheme(theme)) {
    redirect(
      `${PAGE}?status=invalid`,
    );
  }

  const supabase =
    await createClient();

  const { data, error } =
    await supabase
      .from(
        'gr_customer_app_appearance',
      )
      .update({ theme })
      .eq('id', 1)
      .select('theme')
      .maybeSingle();

  /*
   * Row Level Security independently verifies
   * the owner's permissions at database level.
   */
  if (
    error ||
    !data ||
    data.theme !== theme
  ) {
    redirect(
      `${PAGE}?status=error`,
    );
  }

  revalidatePath(PAGE);

  redirect(
    `${PAGE}?status=saved`,
  );
}

/* =====================================================
   OWNER CONTROL PAGE
===================================================== */

export default async function MobileAppearancePage({
  searchParams,
}: {
  searchParams: Promise<{
    status?: string;
  }>;
}) {
  await requireOwner();

  const params =
    await searchParams;

  const supabase =
    await createClient();

  const { data, error } =
    await supabase
      .from(
        'gr_customer_app_appearance',
      )
      .select(
        'theme, updated_at',
      )
      .eq('id', 1)
      .maybeSingle();

  const activeTheme =
    isTheme(data?.theme)
      ? data.theme
      : null;

  return (
    <main
      style={{
        padding: '24px',
        maxWidth: 1200,
        margin: '0 auto',
        display: 'grid',
        gap: 24,
      }}
    >
      <Link
        href="/workspace/settings"

        style={{
          color: 'inherit',
          fontSize: 13,
          textDecoration: 'none',
        }}
      >
        ← Business Settings
      </Link>

      <header
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 18,
        }}
      >
        <div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              color: 'var(--gr-theme-gold)',
              fontSize: 12,
              fontWeight: 600,
              letterSpacing: 1,
            }}
          >
            <Smartphone size={19} />

            CUSTOMER APPLICATION
          </div>

          <h1
            style={{
              margin: '12px 0 8px',
              fontSize: 30,
              fontWeight: 600,
            }}
          >
            Mobile appearance
          </h1>

          <p
            style={{
              margin: 0,
              fontSize: 14,
              lineHeight: 1.7,
              maxWidth: 650,
              opacity: 0.8,
            }}
          >
            Change the seasonal appearance of
            the Golden Rose customer application.
            Connected customers receive the new
            design automatically without installing
            another app update.
          </p>
        </div>
      </header>

      {params.status === 'saved' ? (
        <p
          role="status"
          className="rounded-xl border border-gr-success-border bg-gr-success-bg p-4 text-gr-success"
        >
          Mobile appearance updated successfully.
        </p>
      ) : null}

      {params.status === 'error' ||
      params.status === 'invalid' ? (
        <p
          role="alert"
          className="rounded-xl border border-gr-danger-border bg-gr-danger-bg p-4 text-gr-danger"
        >
          The appearance could not be saved.
          Please try again.
        </p>
      ) : null}

      {error || !activeTheme ? (
        <div
          role="alert"

          style={{
            border: '1px solid var(--gr-theme-border)',
            borderRadius: 12,
            padding: 24,
          }}
        >
          Mobile appearance settings are
          temporarily unavailable.

          <div style={{ marginTop: 14 }}>
            <Link href={PAGE}>
              Reload settings
            </Link>
          </div>
        </div>
      ) : (
        <>
          <div
            style={{
              display: 'grid',

              gridTemplateColumns:
                'repeat(auto-fit, minmax(min(100%, 240px), 1fr))',

              gap: 18,
            }}
          >
            {THEMES.map(theme => {
              const Icon = theme.icon;

              const active =
                theme.id === activeTheme;

              return (
                <article
                  key={theme.id}

                  style={{
                    padding: 16,
                    borderRadius: 16,

                    border: active
                      ? '2px solid var(--gr-theme-gold)'
                      : '1px solid var(--gr-theme-border)',

                    display: 'grid',
                    gap: 15,
                    background: 'var(--gr-theme-surface)',
                    color: 'var(--gr-theme-text)',
                  }}
                >
                  <div
                    style={{
                      background:
                        theme.background,

                      borderRadius: 12,
                      padding: 18,
                      display: 'grid',
                      gap: 14,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent:
                          'space-between',
                        gap: 10,
                      }}
                    >
                      <Icon
                        color={theme.primary}
                        size={26}
                      />

                      {active ? (
                        <span
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 5,
                            color: theme.primary,
                            fontSize: 11,
                            fontWeight: 700,
                          }}
                        >
                          <Check size={15} />

                          ACTIVE
                        </span>
                      ) : null}
                    </div>

                    <div
                      style={{
                        color: theme.primary,
                        fontFamily: 'Georgia, serif',
                        fontSize: 21,
                      }}
                    >
                      Golden Rose
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        gap: 8,
                      }}
                    >
                      {[
                        theme.background,
                        theme.primary,
                        theme.accent,
                      ].map((color, index) => (
                        <span
                          key={index}

                          style={{
                            width: 28,
                            height: 28,
                            borderRadius: '50%',
                            background: color,
                            border:
                              '1px solid #00000012',
                          }}
                        />
                      ))}
                    </div>

                    <div
                      style={{
                        minHeight: 40,
                        padding: 10,
                        display: 'grid',
                        placeItems: 'center',

                        borderRadius: 7,

                        background:
                          theme.primary,

                        color: '#FFFFFF',
                        fontSize: 12,
                        fontWeight: 600,
                      }}
                    >
                      Shop collection
                    </div>
                  </div>

                  <div>
                    <h2
                      style={{
                        margin: '0 0 7px',
                        fontSize: 19,
                      }}
                    >
                      {theme.name}
                    </h2>

                    <p
                      style={{
                        margin: 0,
                        fontSize: 13,
                        lineHeight: 1.7,
                        color: 'var(--gr-theme-muted)',
                      }}
                    >
                      {theme.description}
                    </p>
                  </div>

                  <form
                    action={saveAppearance}
                  >
                    <input
                      type="hidden"
                      name="theme"
                      value={theme.id}
                    />

                    <ActionButton
                      type="submit"
                      pendingLabel="Saving appearance…"
                      disabled={active}

                      style={{
                        width: '100%',
                        minHeight: 48,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 8,

                        background:
                          active
                            ? 'var(--gr-theme-surface-alt)'
                            : theme.primary,

                        color:
                          active
                            ? 'var(--gr-theme-text)'
                            : '#FFFFFF',

                        fontWeight: 600,
                        fontSize: 13,
                        border: 'none',
                        borderRadius: 9,

                        cursor:
                          active
                            ? 'default'
                            : 'pointer',
                      }}
                    >
                      {active
                        ? 'Currently active'
                        : `Activate ${theme.name}`}
                    </ActionButton>
                  </form>
                </article>
              );
            })}
          </div>

          <section
            style={{
              border: '1px solid var(--gr-theme-border)',
              padding: 20,
              borderRadius: 12,
              display: 'grid',
              gap: 10,
            }}
          >
            <h2
              style={{
                margin: 0,
                fontSize: 17,
                fontWeight: 600,
              }}
            >
              Appearance information
            </h2>

            <p
              style={{
                margin: 0,
                fontSize: 13,
                lineHeight: 1.8,
              }}
            >
              Changes apply to the public customer
              application only. They do not modify
              the staff application, inventory,
              product prices, photographs or
              customer shopping bags.
            </p>

            {data?.updated_at ? (
              <p
                style={{
                  margin: 0,
                  fontSize: 12,
                  opacity: 0.75,
                }}
              >
                Last updated:{' '}

                {new Date(
                  data.updated_at,
                ).toLocaleString(
                  'en-NG',

                  {
                    timeZone:
                      'Africa/Lagos',
                  },
                )}
              </p>
            ) : null}
          </section>
        </>
      )}
    </main>
  );
}
