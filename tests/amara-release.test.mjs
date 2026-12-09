
import assert from 'node:assert/strict';

import {
  existsSync,
  readFileSync,
} from 'node:fs';

import test from 'node:test';

import {
  runInNewContext,
} from 'node:vm';

import ts from 'typescript';

/* =========================================================
   GOLDEN ROSE PERFUME
   AMARA RELEASE REGRESSION TESTS

   No real database connections.
   No real AI-provider requests.
   No production credentials.

   Tests cover:
   - Owner-only business assistant access
   - Customer assistant access restrictions
   - Saved conversation ownership
   - Generative follow-up fallback
   - Official website configuration
   - Legacy Vercel source normalization
   - Identical web and mobile controllers
   - Notification worker source integrity
========================================================= */

const userId =
  '00000000-0000-4000-8000-000000000001';

const conversationId =
  '00000000-0000-4000-8000-000000000002';

const url =
  'https://supabase.fixture.test';

const legacyWebsite =
  'https://golden-rose-perfume.vercel.app';

const officialWebsite =
  'https://golden-rose.example';

const user = {
  id: userId,

  email_confirmed_at:
    '2026-12-06',

  is_anonymous:
    false,
};

/* =========================================================
   TEST UTILITIES
========================================================= */

const response = data => ({
  data,

  error: null,
});

const builder = data => {
  const request =
    Promise.resolve(
      response(data),
    );

  request.abortSignal =
    () => request;

  return request;
};

function readSource(filename) {
  return readFileSync(
    new URL(
      '../' + filename,

      import.meta.url,
    ),

    'utf8',
  );
}

function loadModule(
  filename,

  imports = {},

  globals = {},
) {
  const code =
    ts.transpileModule(
      readSource(filename),

      {
        fileName: filename,

        compilerOptions: {
          module:
            ts.ModuleKind.CommonJS,

          target:
            ts.ScriptTarget.ES2022,
        },
      },
    ).outputText;

  const exports = {};

  const module = {
    exports,
  };

  runInNewContext(
    code,

    {
      exports,

      module,

      Request,

      Response,

      URL,

      AbortSignal,

      AbortController,

      TextEncoder,

      console,

      process: {
        env: {},
      },

      require(name) {
        assert.ok(
          Object.hasOwn(imports, name),

          'Unexpected import: ' + name,
        );

        return imports[name];
      },

      ...globals,
    },
  );

  return module.exports;
}

/* =========================================================
   SUPABASE EDGE FUNCTION TEST HARNESS
========================================================= */

function edge(
  filename,

  {
    client,

    fetch,

    env = {},

    imports = {},
  },
) {
  let handler;

  const values = {
    SUPABASE_URL:
      url,

    SUPABASE_ANON_KEY:
      'fixture-publishable',

    SUPABASE_SERVICE_ROLE_KEY:
      'fixture-server',

    ...env,
  };

  loadModule(
    'supabase/functions/' + filename,

    {
      'npm:@supabase/supabase-js@2.119.0': {
        createClient:
          () => client,
      },

      ...imports,
    },

    {
      Deno: {
        env: {
          get:
            name => values[name],
        },

        serve:
          value => {
            handler = value;
          },
      },

      fetch,
    },
  );

  assert.equal(
    typeof handler,

    'function',

    'The Edge Function did not register its handler.',
  );

  return handler;
}

function ask(
  body,

  authorization = 'Bearer fixture-token',
) {
  return new Request(
    url,

    {
      method: 'POST',

      headers: {
        authorization,
      },

      body:
        JSON.stringify(body),
    },
  );
}

/* =========================================================
   FIXTURE AUTHORIZATION ERROR

   Compatible with the deployed shared module.
========================================================= */

class FixtureAccessError extends Error {
  constructor(
    status,

    message,
  ) {
    super(message);

    this.status =
      status;
  }
}

/* =========================================================
   LOAD THE REAL WEBSITE ORIGIN RESOLVER
========================================================= */

const siteOrigin =
  loadModule(
    'supabase/functions/amara-customer-preview/site-origin.js',
  );

/* =========================================================
   ORIGINAL OWNER AUTHORIZATION REGRESSION TEST
========================================================= */

test(
  'business Amara rejects every non-owner, a password-reset-required owner, and a missing session before inference',

  async () => {
    for (
      const [
        role,
        passwordState,
        auth,
      ] of [
        ['customer', 'none', true],

        ['cashier', 'none', true],

        ['manager', 'none', true],

        ['inventory_staff', 'none', true],

        ['sales_staff', 'none', true],

        ['accountant', 'none', true],

        ['owner', 'required', true],

        ['owner', 'none', false],
      ]
    ) {
      const handler =
        edge(
          'amara/index.ts',

          {
            env: {
              AMARA_ENABLED:
                'true',

              AMARA_OPENAI_API_KEY:
                'fixture-secret',

              AMARA_OPENAI_MODEL:
                'fixture-model',
            },

            client: {
              auth: {
                getUser:
                  () =>
                    Promise.resolve(
                      response({
                        user:
                          auth
                            ? user
                            : null,
                      }),
                    ),
              },

              rpc(name) {
                if (
                  name ===
                    'gr_employee_password_state'
                ) {
                  return builder(
                    passwordState,
                  );
                }

                assert.equal(
                  name,

                  'gr_staff_permissions',
                );

                return builder({
                  ok: true,

                  userId,

                  role,

                  assistantAllowed: true,
                });
              },
            },

            fetch() {
              assert.fail(
                'Unauthorized requests must never reach the provider',
              );
            },
          },
        );

      const result =
        await handler(
          ask({
            question:
              'Show my report',
          }),
        );

      assert.equal(
        result.status,

        auth ? 403 : 401,
      );
    }
  },
);

/* =========================================================
   ORIGINAL CUSTOMER FOLLOW-UP REGRESSION TEST

   Preserve conversation revision forwarding and
   grounded fallback when generation is unavailable.
========================================================= */

test(
  'customer preview forwards the owned conversation revision and falls back when generation is unavailable',

  async () => {
    const input = {
      question:
        'Tell me more',
    };

    const scoped = {
      ...input,

      conversationId,

      revision: 4,
    };

    let allow = true;

    let providerStatus = 200;

    let forwards = 0;

    const handler =
      edge(
        'amara-customer-preview/index.ts',

        {
          env: {
            AMARA_CUSTOMER_GENERATIVE_FOLLOWUPS:
              'true',

            AMARA_PUBLIC_SITE_URL:
              officialWebsite,
          },

          client: {
            auth: {
              getUser:
                () =>
                  Promise.resolve(
                    response({ user }),
                  ),
            },

            rpc:
              () => builder(allow),
          },

          imports: {
            './site-origin.js':
              siteOrigin,

            './conversation.js': {
              grounded:
                (
                  _question,

                  state,

                  _catalogue,

                  website,
                ) => {
                  assert.equal(
                    website,

                    officialWebsite,
                  );

                  return {
                    ok: true,

                    answer:
                      'Grounded shopping guidance',

                    route:
                      'clarification',

                    state,

                    recommendations: [],
                  };
                },
            },

            './model-provider.js':
              {},

            '../_shared/amara-context.ts': {
              AmaraAccessError:
                FixtureAccessError,

              ownedAmaraContext:
                async (
                  _url,

                  _key,

                  auth,

                  body,
                ) => {
                  assert.equal(
                    auth,

                    'Bearer fixture-token',
                  );

                  if (
                    !body.conversationId
                  ) {
                    return null;
                  }

                  assert.equal(
                    body.conversationId,

                    conversationId,
                  );

                  assert.equal(
                    body.revision,

                    4,
                  );

                  return {
                    state: {},

                    preferredStyle:
                      'woody',

                    messages: [
                      {
                        role:
                          'customer',

                        text:
                          'I prefer woods',
                      },
                    ],
                  };
                },
            },
          },

          fetch:
            async (
              target,

              options,
            ) => {
              forwards++;

              assert.ok(
                target.endsWith(
                  '/amara-customer',
                ),
              );

              assert.equal(
                options.headers.Authorization,

                'Bearer fixture-token',
              );

              assert.deepEqual(
                JSON.parse(
                  options.body,
                ),

                {
                  ...scoped,

                  conversationOnly:
                    true,
                },
              );

              return Response.json(
                {
                  ok: true,

                  answer:
                    'Contextual fragrance guidance',

                  recommendations:
                    [],
                },

                {
                  status:
                    providerStatus,
                },
              );
            },
        },
      );

    const generated =
      await (
        await handler(
          ask(scoped),
        )
      ).json();

    assert.equal(
      generated.mode,

      'generative',
    );

    assert.equal(
      generated.state.style,

      'woody',
    );

    providerStatus = 503;

    assert.equal(
      (
        await (
          await handler(
            ask(scoped),
          )
        ).json()
      ).answer,

      'Grounded shopping guidance',
    );

    assert.equal(
      (
        await (
          await handler(
            ask(input),
          )
        ).json()
      ).answer,

      'Grounded shopping guidance',
    );

    allow = false;

    assert.equal(
      (
        await handler(
          ask(scoped),
        )
      ).status,

      429,
    );

    assert.equal(
      forwards,

      2,
    );
  },
);

/* =========================================================
   EXPLICIT CUSTOMER ASSISTANT DENIAL

   Access denial must occur before model admission,
   catalogue access or generative inference.
========================================================= */

test(
  'customer gateway preserves explicit authorization failures',

  async () => {
    for (
      const status of [
        401,
        403,
        503,
      ]
    ) {
      const handler =
        edge(
          'amara-customer-preview/index.ts',

          {
            client: {
              auth: {
                getUser:
                  () =>
                    Promise.resolve(
                      response({ user }),
                    ),
              },

              rpc() {
                assert.fail(
                  'Denied requests must not reach admission RPCs.',
                );
              },
            },

            imports: {
              './site-origin.js':
                siteOrigin,

              './conversation.js':
                {},

              './model-provider.js':
                {},

              '../_shared/amara-context.ts': {
                AmaraAccessError:
                  FixtureAccessError,

                ownedAmaraContext:
                  async () => {
                    throw new FixtureAccessError(
                      status,

                      'Fixture access denied.',
                    );
                  },
              },
            },

            fetch() {
              assert.fail(
                'Denied requests must not reach inference.',
              );
            },
          },
        );

      const result =
        await handler(
          ask({
            question:
              'Recommend a perfume.',
          }),
        );

      assert.equal(
        result.status,

        status,
      );

      assert.equal(
        (
          await result.json()
        ).ok,

        false,
      );
    }
  },
);

/* =========================================================
   OFFICIAL DOMAIN RESOLUTION
========================================================= */

test(
  'Amara selects the configured official website and retains the deployment fallback',

  () => {
    assert.equal(
      siteOrigin.resolveSiteOrigin(
        officialWebsite,
      ),

      officialWebsite,
    );

    assert.equal(
      siteOrigin.resolveSiteOrigin(
        'golden-rose.example',
      ),

      officialWebsite,
    );

    assert.equal(
      siteOrigin.resolveSiteOrigin(
        undefined,
      ),

      legacyWebsite,
    );

    assert.equal(
      siteOrigin.resolveSiteOrigin(
        '   ',
      ),

      legacyWebsite,
    );

    for (
      const invalid of [
        'http://golden-rose.example',

        officialWebsite + '/shop',

        officialWebsite + '?a=1',

        officialWebsite + '#about',

        'https://user:password@golden-rose.example',

        'https://golden-rose.example:8080',
      ]
    ) {
      assert.throws(
        () =>
          siteOrigin.resolveSiteOrigin(
            invalid,
          ),
      );
    }
  },
);

/* =========================================================
   TRUSTED WEBSITE SOURCES

   Load the actual platform-specific order-link
   helper and complete conversation controller.
========================================================= */

function customerController(
  directory,

  env,
) {
  const globals = {
    process: {
      env,
    },
  };

  const orderLink =
    loadModule(
      directory + '/order-link.ts',

      {},

      globals,
    );

  return loadModule(
    directory + '/amara-session.ts',

    {
      react: {},

      './order-link':
        orderLink,
    },

    globals,
  );
}

test(
  'web and mobile normalize legacy links to the configured official domain',

  () => {
    const platforms = [
      {
        directory:
          'src/lib/customer',

        env: {
          NEXT_PUBLIC_SITE_URL:
            officialWebsite,
        },
      },

      {
        directory:
          'apps/mobile/src/lib',

        env: {
          EXPO_PUBLIC_SITE_URL:
            officialWebsite,
        },
      },
    ];

    for (const platform of platforms) {
      const controller =
        customerController(
          platform.directory,

          platform.env,
        );

      const sources =
        controller.parseSources([
          legacyWebsite,

          legacyWebsite + '/shop',

          officialWebsite + '/shop',

          legacyWebsite + '/contact',

          officialWebsite + '/about',

          officialWebsite + '/faq',

          'https://untrusted.example/shop',

          officialWebsite + '/workspace',

          officialWebsite + '/shop?redirect=external',

          officialWebsite + '/shop#fragment',
        ]);

      assert.deepEqual(
        Array.from(sources),

        [
          officialWebsite,

          officialWebsite + '/shop',

          officialWebsite + '/contact',

          officialWebsite + '/about',

          officialWebsite + '/faq',
        ],
      );

      assert.deepEqual(
        Array.from(
          controller.parseSources([
            officialWebsite + '/',

            legacyWebsite + '/',
          ]),
        ),

        [
          officialWebsite,
        ],
      );

      assert.deepEqual(
        Array.from(
          controller.parseSources([
            'https://golden-rose.example.evil.test/shop',

            'http://golden-rose.example/shop',

            officialWebsite + '/admin',

            officialWebsite + '/workspace',

            null,

            123,
          ]),
        ),

        [],
      );

      assert.deepEqual(
        Array.from(
          controller.parseSources(
            null,
          ),
        ),

        [],
      );
    }
  },
);

/* =========================================================
   EXISTING DEPLOYMENT COMPATIBILITY
========================================================= */

test(
  'customer controllers retain the fallback when no permanent domain is configured',

  () => {
    for (
      const directory of [
        'src/lib/customer',

        'apps/mobile/src/lib',
      ]
    ) {
      const controller =
        customerController(
          directory,

          {},
        );

      assert.deepEqual(
        Array.from(
          controller.parseSources([
            legacyWebsite + '/shop',

            legacyWebsite + '/contact',
          ]),
        ),

        [
          legacyWebsite + '/shop',

          legacyWebsite + '/contact',
        ],
      );
    }
  },
);

/* =========================================================
   WEB AND MOBILE SOURCE PARITY
========================================================= */

test(
  'the complete web and mobile Amara controllers remain synchronized',

  () => {
    const web =
      readSource(
        'src/lib/customer/amara-session.ts',
      )
        .replace(/\r\n/g, '\n')
        .trim();

    const mobile =
      readSource(
        'apps/mobile/src/lib/amara-session.ts',
      )
        .replace(/\r\n/g, '\n')
        .trim();

    assert.equal(
      web,

      mobile,

      'Web and mobile Amara controllers have diverged.',
    );
  },
);

/* =========================================================
   FUNCTION DIRECTORY INTEGRITY

   Detect accidental replacement of the notification
   worker with the customer Amara gateway.
========================================================= */

test(
  'Amara and customer engagement remain separate Edge Functions',

  () => {
    const worker =
      readSource(
        'supabase/functions/customer-engagement-worker/index.ts',
      );

    const gateway =
      readSource(
        'supabase/functions/amara-customer-preview/index.ts',
      );

    assert.match(
      worker,

      /ENGAGEMENT_WORKER_SECRET/,
    );

    assert.doesNotMatch(
      worker,

      /ownedAmaraContext|AMARA_HF_READ_TOKEN/,
    );

    assert.match(
      gateway,

      /ownedAmaraContext/,
    );

    assert.match(
      gateway,

      /AMARA_PUBLIC_SITE_URL/,
    );

    assert.match(
      gateway,

      /AmaraAccessError/,
    );

    for (
      const filename of [
        'engine.js',

        'conversation.js',

        'site-origin.js',

        'model-provider.js',
      ]
    ) {
      assert.ok(
        existsSync(
          new URL(
            '../supabase/functions/amara-customer-preview/' +
            filename,

            import.meta.url,
          ),
        ),

        'Missing Amara module: ' + filename,
      );
    }

    for (
      const filename of [
        'engine.js',

        'conversation.js',

        'site-origin.js',
      ]
    ) {
      assert.equal(
        existsSync(
          new URL(
            '../supabase/functions/customer-engagement-worker/' +
            filename,

            import.meta.url,
          ),
        ),

        false,

        'Misplaced Amara module: ' + filename,
      );
    }
  },
);
