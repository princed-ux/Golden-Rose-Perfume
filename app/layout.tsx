
import type { Metadata } from 'next';

import { Suspense } from 'react';

import ThemeProvider, {
  SyncAccountAppearance,
} from '@/src/components/theme-provider';

import {
  Amara,
} from '@/src/components/amara';

import {
  ActionNotificationHost,
} from '@/src/components/action-feedback';

import {
  PublicHeaderBridge,
} from '@/src/components/public-header-bridge';

import {
  getWhatsAppNumber,
} from '@/src/lib/customer/bag';

import {
  getCustomer,
} from '@/src/lib/customer/session';

import {
  resolveOrderSiteOrigin,
} from '@/src/lib/customer/order-link';

import './globals.css';
import './starter.css';

/* =========================================================
   GOLDEN ROSE PERFUME — OFFICIAL WEBSITE ORIGIN

   The production domain is configured through
   NEXT_PUBLIC_SITE_URL.

   The deployment fallback preserves accessibility
   while the permanent domain and DNS are configured.
========================================================= */

const websiteOrigin =
  resolveOrderSiteOrigin(
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
  );

/* =========================================================
   WEBSITE METADATA
========================================================= */

export const metadata: Metadata = {
  metadataBase:
    new URL(websiteOrigin),

  applicationName:
    'Golden Rose Perfume',

  title: {
    default:
      'Golden Rose Perfume — Beauty Of Fragrance',

    template:
      '%s | Golden Rose Perfume',
  },

  description:
    'An online destination for perfumes and fragrances.',

  /*
   * Preserve the current release indexing restriction.
   *
   * Public indexing should be enabled only after
   * the genuine catalogue and final commercial
   * website have been approved.
   */

  robots: {
    index: false,
    follow: false,
  },

  openGraph: {
    type: 'website',

    siteName:
      'Golden Rose Perfume',

    title:
      'Golden Rose Perfume — Beauty Of Fragrance',

    description:
      'An online destination for perfumes and fragrances.',
  },
};

/* =========================================================
   ROOT WEBSITE LAYOUT
========================================================= */

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const number =
    getWhatsAppNumber();

  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
    >
      <body>
        <ThemeProvider>
          {/* GLOBAL ACTION NOTIFICATIONS */}

          <ActionNotificationHost />

          {/* EXISTING PUBLIC HEADER BRIDGE */}

          <Suspense fallback={null}>
            <PublicHeaderBridge />
          </Suspense>

          {/* WEBSITE AND WORKSPACE CONTENT */}

          {children}

          {/* CUSTOMER APPEARANCE SYNCHRONIZATION */}

          <Suspense fallback={null}>
            <AccountAppearance />
          </Suspense>

          {/* EXISTING CUSTOMER AMARA ASSISTANT */}

          <Suspense fallback={null}>
            <Amara
              supportHref={
                number
                  ? `https://wa.me/${number}`
                  : null
              }
            />
          </Suspense>
        </ThemeProvider>
      </body>
    </html>
  );
}

/* =========================================================
   ACCOUNT-SPECIFIC CUSTOMER APPEARANCE

   Customer appearance is retrieved from the existing
   account service.

   Public visitors retain the default theme.
========================================================= */

async function AccountAppearance() {
  const customer =
    await getCustomer()
      .catch(() => null);

  return customer ? (
    <SyncAccountAppearance
      appearance={customer.appearance}
    />
  ) : null;
}
