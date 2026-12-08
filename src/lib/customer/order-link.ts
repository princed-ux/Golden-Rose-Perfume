
/* =========================================================
   GOLDEN ROSE PERFUME — WEBSITE ORDER LINKS

   NEXT_PUBLIC_SITE_URL controls the permanent public
   website address.

   The existing deployment address remains a fallback
   until the permanent domain has been configured.

   Management links require owner authentication.
   Customer summary links use private access tokens.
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
   AUTHENTICATED OWNER ORDER MANAGEMENT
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
   PRIVATE CUSTOMER ORDER SUMMARY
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
   WHATSAPP CHECKOUT MESSAGE

   Customer details and product selections are already
   stored securely in the Golden Rose database.

   The message contains the management link rather
   than exposing the entire customer order.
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
