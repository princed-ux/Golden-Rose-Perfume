
/* =========================================================
   GOLDEN ROSE PERFUME — MOBILE ORDER LINKS

   Android, iPhone and iPad use the same order-review
   routes as the Golden Rose website.

   Configure EXPO_PUBLIC_SITE_URL with the official
   website address before producing release builds.
========================================================= */

const DEFAULT_SITE_URL =
  'https://golden-rose-perfume.vercel.app';

const REFERENCE =
  /^GR-WA-[0-9]{7,18}$/;

const TOKEN =
  /^[a-f0-9]{64}$/;

/* =========================================================
   VALIDATED WEBSITE ORIGIN
========================================================= */

export function resolveOrderSiteOrigin(
  configured?: string,
): string {
  const raw =
    configured?.trim() ||
    process.env.EXPO_PUBLIC_SITE_URL?.trim() ||
    DEFAULT_SITE_URL;

  const url = new URL(
    raw.includes('://')
      ? raw
      : `https://${raw}`,
  );

  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      'The Golden Rose order-link address is invalid.',
    );
  }

  return url.origin;
}

/* =========================================================
   OWNER ORDER MANAGEMENT URL
========================================================= */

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
    `${resolveOrderSiteOrigin(configured)}` +
    `/workspace/customer-orders/` +
    encodeURIComponent(reference)
  );
}

/* =========================================================
   CUSTOMER ORDER SUMMARY URL
========================================================= */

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
    `${resolveOrderSiteOrigin(configured)}` +
    `/order-review/` +
    encodeURIComponent(token)
  );
}

/* =========================================================
   WHATSAPP ORDER REQUEST MESSAGE

   Saving the order takes place before WhatsApp opens.

   Opening WhatsApp does not establish that the message
   has been sent, payment has been received or the
   customer order has been fulfilled.
========================================================= */

export function buildOrderRequestMessage(
  reference: string,
  configured?: string,
): string {
  return [
    'Hello Golden Rose Perfume.',

    'I have submitted an order request.',

    `Order reference: ${reference}`,

    'Review and confirm my order:',

    buildOrderReviewUrl(
      reference,
      configured,
    ),

    'Please confirm product availability, delivery and the final amount payable before I make a bank transfer.',
  ].join('\n\n');
}
