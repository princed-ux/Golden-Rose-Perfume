const DEFAULT_SITE_URL = 'https://golden-rose-perfume.vercel.app';
const REFERENCE = /^GR-WA-[0-9]{7,18}$/;

export function resolveOrderSiteOrigin(configured?: string): string {
  const raw = configured?.trim() || DEFAULT_SITE_URL;
  const url = new URL(raw.includes('://') ? raw : 'https://' + raw);
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      url.pathname !== '/' || url.search || url.hash) {
    throw new Error('The Golden Rose order-link address is invalid.');
  }
  return url.origin;
}

export function buildOrderReviewUrl(reference: string, configured?: string): string {
  if (!REFERENCE.test(reference)) throw new Error('Invalid order reference.');
  return resolveOrderSiteOrigin(configured) + '/workspace/customer-orders/' + encodeURIComponent(reference);
}

export function buildOrderRequestMessage(reference: string, configured?: string): string {
  return [
    'Hello Golden Rose Perfume.',
    'I have submitted an order request.',
    'Order reference: ' + reference,
    'Review and confirm my order:',
    buildOrderReviewUrl(reference, configured),
    'Please confirm product availability, delivery and the final amount payable before I make a bank transfer.',
  ].join('\n\n');
}