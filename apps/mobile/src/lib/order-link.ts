
/* =====================================================
   GOLDEN ROSE PERFUME — MOBILE ORDER LINKS

   Official website:
   https://goldenroseperfume.com.ng

   The legacy Vercel deployment remains available
   as secondary infrastructure, but newly generated
   customer order links use the official domain.
===================================================== */

export const GOLDEN_ROSE_SITE_URL =
  'https://goldenroseperfume.com.ng';

const APPROVED_HOSTS = new Set([
  'goldenroseperfume.com.ng',
  'www.goldenroseperfume.com.ng',
  'golden-rose-perfume.vercel.app',
]);

const REFERENCE =
  /^GR-WA-[0-9]{7,18}$/;

const TOKEN =
  /^[a-f0-9]{64}$/;

/* =====================================================
   VALIDATED OFFICIAL WEBSITE ORIGIN

   Accept existing Golden Rose configurations.
   Reject unrelated domains and malformed URLs.

   Always return the permanent official origin.
===================================================== */

export function resolveOrderSiteOrigin(
  configured?: string,
): string {
  const raw =
    configured?.trim() ||
    process.env.EXPO_PUBLIC_SITE_URL?.trim() ||
    GOLDEN_ROSE_SITE_URL;

  let url: URL;

  try {
    url = new URL(
      raw.includes('://')
        ? raw
        : `https://${raw}`,
    );
  } catch {
    throw new Error(
      'The Golden Rose order-link address is invalid.',
    );
  }

  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    !APPROVED_HOSTS.has(url.hostname)
  ) {
    throw new Error(
      'The Golden Rose order-link address is invalid.',
    );
  }

  return GOLDEN_ROSE_SITE_URL;
}

/* =====================================================
   AUTHENTICATED OWNER ORDER MANAGEMENT URL

   The order reference does not grant authorization.
   The website independently verifies the owner.
===================================================== */

export function buildOrderReviewUrl(
  reference: string,
  configured?: string,
): string {
  if (!REFERENCE.test(reference)) {
    throw new Error(
      'Invalid order reference.',
    );
  }

  return (
    resolveOrderSiteOrigin(configured) +
    '/workspace/customer-orders/' +
    encodeURIComponent(reference)
  );
}

/* =====================================================
   PRIVATE CUSTOMER ORDER SUMMARY URL

   Preserve the existing token-based customer review
   route and never expose the token unnecessarily.
===================================================== */

export function buildCustomerOrderReviewUrl(
  token: string,
  configured?: string,
): string {
  if (!TOKEN.test(token)) {
    throw new Error(
      'Invalid customer order link.',
    );
  }

  return (
    resolveOrderSiteOrigin(configured) +
    '/order-review/' +
    encodeURIComponent(token)
  );
}

/* =====================================================
   WHATSAPP ORDER REQUEST MESSAGE

   The order must already exist in the database.

   Do not include customer email addresses, private
   delivery information or full product selections
   in the WhatsApp message.

   The owner retrieves those details through the
   authenticated order-management page.
===================================================== */

export function buildOrderRequestMessage(
  reference: string,
  configured?: string,
): string {
  const reviewUrl = buildOrderReviewUrl(
    reference,
    configured,
  );

  return [
    'Hello Golden Rose Perfume.',

    'I have submitted an order request.',

    `Order reference: ${reference}`,

    'Review and confirm my order:',

    reviewUrl,

    'Please confirm product availability, delivery and the final amount payable before I make a bank transfer.',
  ].join('\n\n');
}
