
/* =========================================================
   GOLDEN ROSE PERFUME
   AMARA — PUBLIC WEBSITE CONFIGURATION

   Primary:
     AMARA_PUBLIC_SITE_URL

   Secondary:
     Existing Vercel deployment

   The configured public website address must be a
   valid HTTPS origin.

   Never use an address supplied by the customer,
   conversation history or an AI model as the official
   Golden Rose website.
========================================================= */

export const FALLBACK_SITE_ORIGIN =
  'https://golden-rose-perfume.vercel.app';

/* =========================================================
   VALIDATE AND RESOLVE PUBLIC WEBSITE ORIGIN

   This function deliberately does not access Deno.env.

   It remains compatible with:
   - Supabase Edge Functions
   - Deno
   - Node.js automated tests
   - Existing Amara engine tests
========================================================= */

/**
 * @param {string | null | undefined} configured
 * @returns {string}
 */
export function resolveSiteOrigin(configured) {
  if (
    configured !== undefined &&
    configured !== null &&
    typeof configured !== 'string'
  ) {
    throw new Error(
      'Invalid Amara website configuration',
    );
  }

  const raw =
    configured?.trim() ||
    FALLBACK_SITE_ORIGIN;

  const url = new URL(
    raw.includes('://')
      ? raw
      : `https://${raw}`,
  );

  /*
   * Accept only a secure website origin.
   *
   * Reject embedded credentials, custom ports,
   * paths, query parameters and fragments.
   */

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
      'Invalid Amara website configuration',
    );
  }

  return url.origin;
}
