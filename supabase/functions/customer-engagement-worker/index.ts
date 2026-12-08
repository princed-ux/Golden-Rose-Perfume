
import {
  createClient,
} from 'npm:@supabase/supabase-js@2.119.0';

import {
  grounded,
  getTerms,
} from './conversation.js';

import {
  callHosted,
  buildModelRequest,
  mergeHosted,
} from './model-provider.js';

import {
  ownedAmaraContext,
  AmaraAccessError,
} from '../_shared/amara-context.ts';

import {
  resolveSiteOrigin,
} from './site-origin.js';

/* =========================================================
   GOLDEN ROSE PERFUME
   AMARA — CUSTOMER AI GATEWAY

   Responsibilities:
   - Authenticate customer identities
   - Enforce customer and owner access policy
   - Load owned conversation context
   - Protect against excessive requests
   - Retrieve verified catalogue information
   - Connect to the trained Amara model
   - Return safe grounded responses
   - Use the official configured website domain
========================================================= */

/* =========================================================
   BOUNDED MODEL RESPONSE CACHE
========================================================= */

const modelCache =
  new Map<
    string,
    {
      result: unknown;

      expires: number;
    }
  >();

/* =========================================================
   RESPONSE HEADERS
========================================================= */

const headers = {
  'Access-Control-Allow-Origin':
    '*',

  'Access-Control-Allow-Headers':
    'authorization, apikey, content-type, x-client-info',

  'Access-Control-Allow-Methods':
    'POST, OPTIONS',

  'Cache-Control':
    'private, no-store',

  'X-Content-Type-Options':
    'nosniff',
};

/* =========================================================
   RESPONSE UTILITIES
========================================================= */

const reply = (
  body: object,
  status = 200,
) =>
  Response.json(
    body,
    {
      status,
      headers,
    },
  );

const fail = (
  error: string,
  status = 400,
) =>
  reply(
    {
      ok: false,
      error,
    },
    status,
  );

const object = (
  value: unknown,
): value is Record<string, unknown> =>
  Boolean(
    value &&

    typeof value === 'object' &&

    !Array.isArray(value),
  );

/* =========================================================
   SUPABASE KEY COMPATIBILITY

   Supports existing legacy keys and newer
   publishable/secret key configurations.

   Secret credentials remain server-side.
========================================================= */

function key(name: string) {
  try {
    const value =
      JSON.parse(
        Deno.env.get(name) ?? '{}',
      ).default;

    return typeof value === 'string'
      ? value
      : undefined;

  } catch {
    return undefined;
  }
}

/* =========================================================
   CUSTOMER AMARA REQUEST HANDLER
========================================================= */

Deno.serve(async request => {
  /* =====================================================
     CORS PREFLIGHT
  ===================================================== */

  if (request.method === 'OPTIONS') {
    return new Response(
      null,
      {
        status: 204,
        headers,
      },
    );
  }

  /* =====================================================
     REQUEST METHOD RESTRICTION
  ===================================================== */

  if (request.method !== 'POST') {
    return fail(
      'Method not allowed.',
      405,
    );
  }

  /* =====================================================
     AUTHORIZATION HEADER VALIDATION
  ===================================================== */

  const auth =
    request.headers.get(
      'authorization',
    ) ?? '';

  if (
    !auth.startsWith('Bearer ') ||

    auth.length > 8192
  ) {
    return fail(
      'Sign in to use Amara.',
      401,
    );
  }

  /* =====================================================
     REQUEST SIZE PROTECTION
  ===================================================== */

  if (
    Number(
      request.headers.get(
        'content-length',
      ) ?? '0',
    ) > 4096
  ) {
    return fail(
      'Request too large.',
      413,
    );
  }

  try {
    /* ===================================================
       READ AND VALIDATE REQUEST BODY
    =================================================== */

    const raw =
      await request.text();

    if (
      new TextEncoder()
        .encode(raw)
        .length > 4096
    ) {
      return fail(
        'Request too large.',
        413,
      );
    }

    let body: unknown;

    try {
      body =
        JSON.parse(raw);

    } catch {
      return fail(
        'Invalid request.',
      );
    }

    if (
      !object(body) ||

      typeof body.question !== 'string' ||

      body.question.trim().length < 1 ||

      body.question.trim().length > 500
    ) {
      return fail(
        'Enter a question between 1 and 500 characters.',
      );
    }

    /* ===================================================
       SUPABASE SERVER CONFIGURATION
    =================================================== */

    const url =
      Deno.env.get(
        'SUPABASE_URL',
      );

    const publicKey =
      key(
        'SUPABASE_PUBLISHABLE_KEYS',
      ) ||

      Deno.env.get(
        'SUPABASE_ANON_KEY',
      );

    const secret =
      Deno.env.get(
        'SUPABASE_SERVICE_ROLE_KEY',
      ) ||

      key(
        'SUPABASE_SECRET_KEYS',
      );

    if (
      !url ||
      !publicKey ||
      !secret
    ) {
      return fail(
        'Assistant configuration unavailable.',
        503,
      );
    }

    /* ===================================================
       OFFICIAL GOLDEN ROSE WEBSITE

       AMARA_PUBLIC_SITE_URL is the primary domain.

       The previous Vercel address is used only if
       no permanent website address is configured.

       Invalid explicitly configured URLs are rejected.
    =================================================== */

    let website: string;

    try {
      website =
        resolveSiteOrigin(
          Deno.env.get(
            'AMARA_PUBLIC_SITE_URL',
          ),
        );

    } catch {
      console.warn(
        'amara_public_site_configuration_invalid',
      );

      return fail(
        'Assistant website configuration unavailable.',
        503,
      );
    }

    /* ===================================================
       SUPABASE AUTHENTICATION CLIENT
    =================================================== */

    const options = {
      auth: {
        persistSession:
          false,

        autoRefreshToken:
          false,

        detectSessionInUrl:
          false,
      },
    };

    const client =
      createClient(
        url,
        publicKey,
        options,
      );

    /* ===================================================
       VERIFY AUTHENTICATED CUSTOMER IDENTITY
    =================================================== */

    const identity =
      await client.auth.getUser(
        auth.slice(7),
      );

    const user =
      identity.data.user;

    if (
      identity.error ||

      !user?.email_confirmed_at ||

      user.is_anonymous
    ) {
      return fail(
        'Sign in with a verified account.',
        401,
      );
    }

    /* ===================================================
       CUSTOMER AMARA FEATURE SWITCH
    =================================================== */

    if (
      Deno.env.get(
        'AMARA_CUSTOMER_PREVIEW_ENABLED',
      ) === 'false'
    ) {
      return fail(
        'Assistant preview disabled.',
        503,
      );
    }

    /* ===================================================
       PRIVILEGED SERVER CLIENT

       Used exclusively for the controlled RPCs
       required by this assistant gateway.
    =================================================== */

    const admin =
      createClient(
        url,
        secret,
        options,
      );

    const question =
      body.question.trim();

    /* ===================================================
       VERIFY CUSTOMER ACCESS AND OWNED CONVERSATION

       Preserve the deployed version 7 authorization
       guard.

       Ordinary staff accounts cannot use this
       endpoint to bypass operational AI restrictions.

       Conversation references are verified against
       the authenticated user's ownership.
    =================================================== */

    const context =
      await ownedAmaraContext(
        url,
        publicKey,
        auth,
        body,
        question,
      );

    /* ===================================================
       REQUEST ABUSE PROTECTION

       Separate ordinary assistant requests from
       trained-model compute admission.

       There is no daily chat allowance imposed by
       this grounded preview gateway.
    =================================================== */

    const allowance =
      await admin.rpc(
        'gr_amara_preview_admit',

        {
          p_user_id: user.id,
        },
      )
      .abortSignal(
        AbortSignal.timeout(3000),
      );

    if (allowance.error) {
      return fail(
        'Unable to verify assistant access.',
        503,
      );
    }

    if (allowance.data !== true) {
      return Response.json(
        {
          ok: false,

          error:
            'Too many requests. Please retry in one minute.',
        },

        {
          status: 429,

          headers: {
            ...headers,

            'Retry-After': '60',
          },
        },
      );
    }

    /* ===================================================
       AUTHORITATIVE CONVERSATION STATE

       Prefer server-verified saved context whenever
       a conversation reference has been supplied.
    =================================================== */

    const state =
      context

        ? {
            ...context.state,

            style:
              context.state.style ??
              context.preferredStyle,
          }

        : body.state;

    /* ===================================================
       TRAINED HUGGING FACE MODEL CONFIGURATION
    =================================================== */

    const hfToken =
      Deno.env.get(
        'AMARA_HF_READ_TOKEN',
      )?.trim();

    /* ===================================================
       TRAINED MODEL HEALTH CHECK
    =================================================== */

    if (
      question.toLowerCase() ===
        'check amara connection'
    ) {
      const base =
        grounded(
          'Who are you?',
          state,
          null,
          website,
        );

      if (!hfToken) {
        return reply({
          ...base,

          answer:
            'The shopping assistant is available. The trained model connection has not been configured yet.',

          route:
            'model_health',

          mode:
            'grounded-pilot',
        });
      }

      try {
        const health =
          await callHosted(
            hfToken,
            'health',
            [],
          );

        if (
          health.model_loaded !== true ||

          health.version !==
            '3.1.0-pilot' ||

          health.verified_adapter_files !== 10
        ) {
          throw new Error(
            'Unexpected model health',
          );
        }

        return reply({
          ...base,

          answer:
            'The trained Amara model is reachable through Supabase. The saved model is loaded; live product inference is tested separately.',

          route:
            'model_health',

          mode:
            'hosted-health',
        });

      } catch {
        return reply({
          ...base,

          answer:
            'The trained model is temporarily unreachable. The grounded shopping assistant remains available.',

          route:
            'model_health',

          mode:
            'grounded-pilot',
        });
      }
    }

    /* ===================================================
       INITIAL GROUNDED RESPONSE

       Both knowledge engines receive the same
       validated official website origin.
    =================================================== */

    const first =
      grounded(
        question,
        state,
        null,
        website,
      );

    /* ===================================================
       CONVERSATION-ONLY RESPONSE
    =================================================== */

    if (
      first.route !==
        'catalogue_required'
    ) {
      /*
       * Preserve optional generative follow-ups.
       *
       * This path is used only when conversation
       * context exists and the owner has enabled
       * the configured generative service.
       */

      if (
        context?.messages.length &&

        [
          'clarification',
          'clarify_style',
        ].includes(first.route) &&

        Deno.env.get(
          'AMARA_CUSTOMER_GENERATIVE_FOLLOWUPS',
        ) === 'true'
      ) {
        try {
          const generated =
            await fetch(
              url +
              '/functions/v1/amara-customer',

              {
                method: 'POST',

                headers: {
                  Authorization:
                    auth,

                  apikey:
                    publicKey,

                  'Content-Type':
                    'application/json',
                },

                body:
                  JSON.stringify({
                    question,

                    conversationId:
                      body.conversationId,

                    revision:
                      body.revision,

                    conversationOnly:
                      true,
                  }),

                signal:
                  AbortSignal.timeout(
                    20000,
                  ),

                redirect:
                  'error',
              },
            );

          if (generated.ok) {
            const value: unknown =
              await generated.json();

            if (
              object(value) &&

              value.ok === true &&

              typeof value.answer === 'string' &&

              value.answer.trim() &&

              Array.isArray(
                value.recommendations,
              ) &&

              value.recommendations.length === 0
            ) {
              return reply({
                ...first,

                answer:
                  value.answer.slice(
                    0,
                    2500,
                  ),

                mode:
                  'generative',
              });
            }
          }

        } catch {
          /*
           * Continue with the grounded assistant
           * if the configured provider is unavailable.
           */
        }
      }

      return reply(first);
    }

    /* ===================================================
       RETRIEVE VERIFIED COMMERCIAL CATALOGUE

       Database filtering excludes synthetic QA
       products and returns eligible public catalogue
       products matching the customer's preferences.
    =================================================== */

    const result =
      await admin.rpc(
        'gr_amara_catalog_candidates',

        {
          p_terms:
            getTerms(
              first.state,
            ),

          p_min:
            first.state.budgetMinMinor,

          p_max:
            first.state.budgetMinor,

          p_limit:
            40,
        },
      )
      .abortSignal(
        AbortSignal.timeout(9000),
      );

    const success =
      !result.error &&

      object(result.data) &&

      Array.isArray(
        result.data.items,
      );

    const products: unknown[] =
      success

        ? result.data.items.filter(
            (item: unknown) =>
              object(item) &&

              Array.isArray(item.images) &&

              item.images.length > 0 &&

              Array.isArray(item.variants) &&

              item.variants.some(
                variant =>
                  object(variant) &&

                  variant.available === true,
              ),
          )

        : [];

    /* ===================================================
       CATALOGUE SERVICE FAILURE
    =================================================== */

    if (!success) {
      console.warn(
        'amara_catalogue_unavailable',
      );

      return reply({
        ...first,

        answer:
          'I have saved your fragrance preferences, but cannot check the collection right now. You can retry or continue browsing the shop.',

        route:
          'catalogue_unavailable',

        recommendations:
          [],

        sources: [
          website + '/shop',
        ],
      });
    }

    /* ===================================================
       MATCH CUSTOMER PREFERENCES TO LIVE PRODUCTS
    =================================================== */

    const local =
      grounded(
        question,
        state,
        products.slice(0, 60),
        website,
      );

    /* ===================================================
       ATTACH VERIFIED PRODUCT MEDIA AND PRICE DATA

       Only eligible variants and controlled Supabase
       storage paths are returned to the application.
    =================================================== */

    local.recommendations =
      local.recommendations.map(
        (
          recommendation: {
            id: string;

            name: string;

            reason: string;
          },
        ) => {
          const item =
            products.find(
              product =>
                object(product) &&

                product.id ===
                  recommendation.id,
            );

          if (!object(item)) {
            return recommendation;
          }

          /* ELIGIBLE VARIANTS */

          const variants =
            Array.isArray(item.variants)

              ? item.variants.filter(
                  variant =>
                    object(variant) &&

                    variant.currency ===
                      'NGN' &&

                    variant.available ===
                      true &&

                    typeof variant.priceMinor ===
                      'number' &&

                    Number.isSafeInteger(
                      variant.priceMinor,
                    ) &&

                    variant.priceMinor >= 0 &&

                    (
                      local.state.budgetMinor ===
                        null ||

                      variant.priceMinor <=
                        local.state.budgetMinor
                    ) &&

                    (
                      local.state.budgetMinMinor ===
                        null ||

                      variant.priceMinor >=
                        local.state.budgetMinMinor
                    ),
                )

              : [];

          const prices =
            variants.map(
              variant =>
                Number(
                  variant.priceMinor,
                ),
            );

          /* VALIDATED PRODUCT IMAGE */

          const image =
            Array.isArray(item.images)

              ? item.images.find(
                  value =>
                    object(value) &&

                    typeof value.storagePath ===
                      'string' &&

                    value.storagePath.length <=
                      500 &&

                    value.storagePath
                      .split('/')
                      .every(
                        (part: string) =>
                          part &&

                          part !== '.' &&

                          part !== '..' &&

                          !/[\\\x00-\x1f]/
                            .test(part),
                      ),
                )

              : undefined;

          const imageUrl =
            object(image) &&

            typeof image.storagePath ===
              'string'

              ? url +

                '/storage/v1/object/public/golden-rose-products/' +

                image.storagePath
                  .split('/')
                  .map(encodeURIComponent)
                  .join('/')

              : null;

          /* VERIFIED RECOMMENDATION RESPONSE */

          return {
            ...recommendation,

            slug:
              typeof item.slug === 'string'

                ? item.slug

                : item.id,

            imageUrl,

            priceMinor:
              prices.length

                ? Math.min(...prices)

                : null,

            currency:
              'NGN',
          };
        },
      );

    /* ===================================================
       OPTIONAL TRAINED MODEL RECOMMENDATION

       Preserve the existing Hugging Face integration.

       Only products already validated by the local
       catalogue engine are eligible for model ranking.
    =================================================== */

    if (
      hfToken &&

      local.route ===
        'recommendations'
    ) {
      const input =
        buildModelRequest(
          local,

          products.slice(0, 60),
        );

      if (input) {
        try {
          /* =============================================
             REUSE VALIDATED EQUIVALENT MODEL REQUESTS
          ============================================= */

          const cacheKey =
            JSON.stringify(input);

          const cached =
            modelCache.get(
              cacheKey,
            );

          if (
            cached &&

            cached.expires >
              Date.now()
          ) {
            const validated =
              mergeHosted(
                local,

                cached.result,

                input,
              );

            if (validated) {
              return reply(
                validated,
              );
            }
          }

          if (cached) {
            modelCache.delete(
              cacheKey,
            );
          }

          /* =============================================
             GLOBAL TRAINED MODEL ADMISSION

             Protect the single-slot hosted pilot.

             Ordinary shopping requests continue
             through the grounded assistant whenever
             the trained model slot is unavailable.
          ============================================= */

          const slot =
            await admin.rpc(
              'gr_amara_preview_model_slot',
            )
            .abortSignal(
              AbortSignal.timeout(
                2000,
              ),
            );

          if (
            slot.error ||

            slot.data !== true
          ) {
            return reply(local);
          }

          /* =============================================
             EXECUTE TRAINED MODEL REQUEST
          ============================================= */

          const remote =
            await callHosted(
              hfToken,

              'customer',

              [
                JSON.stringify(input),
              ],
            );

          /* =============================================
             VALIDATE MODEL OUTPUT

             The model cannot introduce arbitrary
             product identifiers, prices or media.
          ============================================= */

          const validated =
            mergeHosted(
              local,

              remote,

              input,
            );

          if (validated) {
            /* MAINTAIN BOUNDED CACHE SIZE */

            if (modelCache.size >= 128) {
              const oldest =
                modelCache.keys()
                  .next()
                  .value;

              if (
                oldest !== undefined
              ) {
                modelCache.delete(
                  oldest,
                );
              }
            }

            modelCache.set(
              cacheKey,

              {
                result:
                  remote,

                expires:
                  Date.now() +
                  300000,
              },
            );

            return reply(
              validated,
            );
          }

        } catch {
          /*
           * Keep safe local recommendations
           * whenever the hosted model fails.
           *
           * Never fabricate a successful
           * trained-model response.
           */
        }
      }
    }

    /* ===================================================
       RETURN VERIFIED LOCAL RESPONSE
    =================================================== */

    return reply(local);

  } catch (error) {
    /* ===================================================
       PRESERVE EXPLICIT AUTHORIZATION FAILURE STATUS
    =================================================== */

    if (
      error instanceof AmaraAccessError
    ) {
      return fail(
        error.message,

        error.status,
      );
    }

    /* ===================================================
       SAFE GENERAL FAILURE

       Do not expose internal database details,
       credentials or provider response contents.
    =================================================== */

    return fail(
      'Amara is temporarily unavailable.',

      503,
    );
  }
});
