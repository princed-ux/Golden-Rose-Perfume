
const assert = require('node:assert/strict');

const {
  spawn,
} = require('node:child_process');

const {
  createHmac,
  randomBytes,
  randomUUID,
} = require('node:crypto');

const {
  resolve,
} = require('node:path');

/* =====================================================
   GOLDEN ROSE PERFUME

   CUSTOMER AUTHENTICATION REGRESSION TEST

   Covers:
   - Customer registration
   - Customer login
   - Invalid credentials
   - Stale error suppression
   - Authenticated route redirects
   - Six-digit automatic OTP submission
   - Complete recovery-code paste
   - Password recovery authorization
   - Recovery proof replay protection
   - Password replacement
   - Light/dark appearance persistence

   All authentication operations use local fixtures.
===================================================== */

const EMAIL =
  'release-browser@example.test';

const PASSWORD =
  'fixture-password-original';

const REPLACEMENT =
  'fixture-password-rotated';

const CODE =
  '619482';

const PROJECT =
  'https://eixbmsethgrtezhdmgsh.supabase.co';

const USER_ID =
  '00000000-0000-4000-8000-000000000091';

const PORT =
  process.env.GR_TEST_PORT || '3112';

const ORIGIN =
  `http://127.0.0.1:${PORT}`;

const sleep =
  milliseconds =>
    new Promise(resolve =>
      setTimeout(resolve, milliseconds),
    );

/* =====================================================
   LOCAL AUTHENTICATION FIXTURE
===================================================== */

if (process.env.GR_TEST_AUTH_STUB === '1') {
  const originalFetch =
    globalThis.fetch;

  let user = null;
  let password = null;
  let recoveryPending = false;
  let verifiedSession = null;

  const sessions =
    new Set();

  const key =
    randomBytes(32);

  const encode =
    value =>
      Buffer.from(
        JSON.stringify(value),
      ).toString('base64url');

  const unauthorized = () =>
    Response.json(
      {
        code: 'invalid_credentials',
        message: 'Invalid fixture credentials',
      },
      {
        status: 400,
      },
    );

  function session() {
    const claims = encode({
      sub: USER_ID,
      role: 'authenticated',
      aud: 'authenticated',
      session_id: randomUUID(),
      exp:
        Math.floor(Date.now() / 1000) + 3600,
      email: EMAIL,
      is_anonymous: false,
    });

    const input =
      encode({
        alg: 'HS256',
        typ: 'JWT',
      }) +
      '.' +
      claims;

    const accessToken =
      input +
      '.' +
      createHmac('sha256', key)
        .update(input)
        .digest('base64url');

    sessions.add(accessToken);

    return {
      access_token: accessToken,
      refresh_token: randomUUID(),
      expires_in: 3600,
      token_type: 'bearer',
      user,
    };
  }

  globalThis.fetch = async (
    input,
    options,
  ) => {
    const address = new URL(
      typeof input === 'object' &&
      'url' in input

        ? input.url

        : input,
    );

    /*
     * Never send external requests from this fixture.
     * Local Next.js requests remain available.
     */

    if (address.origin !== PROJECT) {
      if (
        address.hostname === '127.0.0.1' ||
        address.hostname === 'localhost' ||
        address.hostname === '[::1]'
      ) {
        return originalFetch(input, options);
      }

      return Response.json(
        {
          unavailable: true,
          fixture: true,
        },
        {
          status: 503,
        },
      );
    }

    const method =
      options?.method ??
      input?.method ??
      'GET';

    const path =
      address.pathname;

    const headers =
      new Headers(
        options?.headers ??
        input?.headers,
      );

    const bearer =
      (
        headers.get('authorization') || ''
      ).replace(/^Bearer\s+/i, '');

    let data = {};

    if (options?.body) {
      try {
        data = JSON.parse(options.body);
      } catch {
        data = {};
      }
    }

    /* REGISTRATION */

    if (
      method === 'POST' &&
      path === '/auth/v1/signup'
    ) {
      if (
        data.email !== EMAIL ||
        user
      ) {
        return unauthorized();
      }

      password =
        data.password;

      user = {
        id: USER_ID,
        email: EMAIL,
        aud: 'authenticated',
        role: 'authenticated',

        app_metadata: {
          provider: 'email',
        },

        user_metadata: {
          ...(data.data ?? {}),
          golden_rose_theme: 'dark',
        },

        email_confirmed_at:
          '2026-12-06T18:10:00Z',

        updated_at:
          '2026-12-06T18:10:00Z',
      };

      return Response.json(
        session(),
      );
    }

    /* LOGIN */

    if (
      method === 'POST' &&
      path === '/auth/v1/token'
    ) {
      /*
       * A deliberate delay permits verification that
       * the previous error is hidden while the new
       * authentication attempt is processing.
       */

      await sleep(1500);

      return (
        user &&
        data.email === EMAIL &&
        data.password === password
      )

        ? Response.json(session())

        : unauthorized();
    }

    /* REQUEST RECOVERY */

    if (
      method === 'POST' &&
      path === '/auth/v1/recover'
    ) {
      if (
        data.email === EMAIL &&
        user
      ) {
        recoveryPending = true;
      }

      return Response.json({});
    }

    /* VERIFY EXACT SIX-DIGIT CODE */

    if (
      method === 'POST' &&
      path === '/auth/v1/verify'
    ) {
      if (
        !recoveryPending ||
        data.email !== EMAIL ||
        data.type !== 'recovery' ||
        data.token !== CODE
      ) {
        return Response.json(
          {
            code: 'otp_expired',
            message: 'Expired fixture code',
          },
          {
            status: 403,
          },
        );
      }

      recoveryPending = false;

      const result =
        session();

      verifiedSession =
        result.access_token;

      return Response.json(result);
    }

    /* VERIFY AUTHENTICATED USER */

    if (
      method === 'GET' &&
      path === '/auth/v1/user'
    ) {
      return (
        user &&
        sessions.has(bearer)
      )

        ? Response.json(user)

        : unauthorized();
    }

    /* UPDATE RECOVERED PASSWORD */

    if (
      method === 'PUT' &&
      path === '/auth/v1/user'
    ) {
      if (
        bearer !== verifiedSession ||
        !sessions.has(bearer) ||
        data.password !== REPLACEMENT
      ) {
        return unauthorized();
      }

      password =
        data.password;

      user = {
        ...user,

        updated_at:
          '2026-12-06T18:10:01Z',
      };

      verifiedSession = null;

      return Response.json(user);
    }

    /* AUTH SIGN-OUT */

    if (
      path === '/auth/v1/logout'
    ) {
      sessions.delete(bearer);

      return new Response(
        null,
        {
          status: 204,
        },
      );
    }

    /* HS256 FIXTURE USES SERVER USER VALIDATION */

    if (
      path === '/auth/v1/.well-known/jwks.json'
    ) {
      return Response.json({
        keys: [],
      });
    }

    /*
     * Prevent unsupported operations from reaching
     * the actual production database.
     */

    return Response.json(
      {
        ok: false,
        unavailable: true,
        fixture: true,
      },
      {
        status: 404,
      },
    );
  };

/* =====================================================
   BROWSER ACCEPTANCE TEST RUNNER
===================================================== */

} else {
  const {
    chromium,
  } = require(
    '../apps/desktop/node_modules/playwright'
  );

  const server = spawn(
    process.execPath,
    [
      '--require',
      __filename,

      resolve(
        'node_modules/next/dist/bin/next',
      ),

      'start',

      '--hostname',
      '127.0.0.1',

      '--port',
      PORT,
    ],
    {
      env: {
        ...process.env,

        GR_TEST_AUTH_STUB:
          '1',

        NEXT_PUBLIC_SITE_URL:
          ORIGIN,

        NEXT_PUBLIC_SUPABASE_URL:
          PROJECT,

        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
          'sb_publishable_release_fixture',

        GOLDEN_ROSE_RECOVERY_SIGNING_KEY:
          randomBytes(32).toString('hex'),
      },

      stdio: [
        'ignore',
        'pipe',
        'pipe',
      ],

      windowsHide: true,
    },
  );

  let browser;
  let output = '';

  function capture(chunk) {
    output =
      (
        output +
        chunk.toString()
      ).slice(-12000);
  }

  server.stdout.on(
    'data',
    capture,
  );

  server.stderr.on(
    'data',
    capture,
  );

  async function waitForServer() {
    const deadline =
      Date.now() + 45000;

    while (
      Date.now() < deadline
    ) {
      if (
        server.exitCode !== null
      ) {
        throw new Error(
          'Local production server exited: ' +
          output.slice(-2000),
        );
      }

      const ready = await fetch(
        ORIGIN + '/api/status',
        {
          signal:
            AbortSignal.timeout(1500),
        },
      ).catch(() => null);

      if (ready?.ok) {
        return;
      }

      await sleep(300);
    }

    throw new Error(
      'Local production server did not become ready.',
    );
  }

  async function run() {
    try {
      await waitForServer();

      browser =
        await chromium.launch({
          channel: 'chrome',
          headless: true,
        });

      const context =
        await browser.newContext();

      /*
       * Browser requests may only access
       * the local application.
       */

      await context.route(
        '**/*',
        route => {
          const url = new URL(
            route.request().url(),
          );

          return url.origin === ORIGIN

            ? route.continue()

            : route.abort();
        },
      );

      /*
       * Start with light mode even though
       * the fixture account prefers dark.
       */

      await context.addInitScript(() => {
        if (
          !localStorage.getItem(
            'golden-rose-theme',
          )
        ) {
          localStorage.setItem(
            'golden-rose-theme',
            'light',
          );
        }
      });

      const page =
        await context.newPage();

      page.setDefaultTimeout(
        20000,
      );

      const waitForPath =
        pathname =>
          page.waitForURL(
            url =>
              url.pathname === pathname,
          );

      async function assertTheme(
        theme,
      ) {
        await page.locator(
          `.gr-theme-root[data-theme="${theme}"]`,
        ).first().waitFor({
          state: 'attached',
        });

        assert.equal(
          await page.evaluate(
            () =>
              localStorage.getItem(
                'golden-rose-theme',
              ),
          ),
          theme,
        );
      }

      async function credentials(
        path,
        password,
        button,
      ) {
        await page.goto(
          ORIGIN + path,
        );

        await page.getByLabel(
          'Email address',
          {
            exact: true,
          },
        ).fill(EMAIL);

        await page.getByLabel(
          'Password',
          {
            exact: true,
          },
        ).fill(password);

        if (
          path.endsWith('/register')
        ) {
          await page.getByLabel(
            'Confirm password',
            {
              exact: true,
            },
          ).fill(password);
        }

        await page.getByRole(
          'button',
          {
            name: button,
            exact: true,
          },
        ).click();
      }

      /* ===============================================
         1. CUSTOMER REGISTRATION
      =============================================== */

      await credentials(
        '/account/register',
        PASSWORD,
        'Create account',
      );

      await waitForPath(
        '/account/dashboard',
      );

      await assertTheme(
        'light',
      );

      console.log(
        'PASS: Customer registration and appearance preservation',
      );

      /* ===============================================
         2. AUTHENTICATED ROUTE REDIRECTION
      =============================================== */

      for (
        const path of [
          '/account/login',
          '/account/register',
        ]
      ) {
        await page.goto(
          ORIGIN + path,
        );

        await waitForPath(
          '/account/dashboard',
        );
      }

      console.log(
        'PASS: Signed-in customers cannot reopen login or registration',
      );

      /* ===============================================
         3. INVALID CREDENTIALS AND RETRY
      =============================================== */

      await context.clearCookies();

      await credentials(
        '/account/login',
        'incorrect-fixture-password',
        'Sign in',
      );

      const inlineError =
        page.locator(
          '.gr-auth-error',
        ).filter({
          hasText:
            'Invalid email or password.',
        });

      await inlineError.waitFor({
        state: 'visible',
      });

      await page.locator(
        '.gr-auth-toast--error',
      ).first().waitFor({
        state: 'visible',
      });

      await page.getByLabel(
        'Password',
        {
          exact: true,
        },
      ).fill(PASSWORD);

      await inlineError.waitFor({
        state: 'hidden',
      });

      await page.getByRole(
        'button',
        {
          name: 'Sign in',
          exact: true,
        },
      ).click();

      await page.getByRole(
        'button',
        {
          name: 'Signing in…',
          exact: true,
        },
      ).waitFor({
        state: 'visible',
      });

      assert.equal(
        await inlineError.count(),
        0,
        'Previous error reappeared during a new login attempt',
      );

      await waitForPath(
        '/account/dashboard',
      );

      await page.locator(
        '.gr-auth-toast--success',
      ).first().waitFor({
        state: 'visible',
      });

      console.log(
        'PASS: Invalid credentials, stale error suppression and successful retry',
      );

      /* ===============================================
         4. NORMAL SESSION CANNOT RESET PASSWORD
      =============================================== */

      await page.goto(
        ORIGIN + '/account/reset-password',
      );

      await page.getByText(
        'enter your recovery code',
        {
          exact: true,
        },
      ).waitFor();

      console.log(
        'PASS: Ordinary login does not authorize password recovery',
      );

      /* ===============================================
         5. REQUEST PASSWORD RECOVERY
      =============================================== */

      await context.clearCookies();

      await page.goto(
        ORIGIN + '/account/forgot-password',
      );

      await page.getByLabel(
        'Email address',
        {
          exact: true,
        },
      ).fill(EMAIL);

      await page.getByRole(
        'button',
        {
          name: 'Send recovery code',
          exact: true,
        },
      ).click();

      await waitForPath(
        '/account/verify-recovery',
      );

      await assertTheme(
        'light',
      );

      const verificationEmail =
        page.getByLabel(
          'Email address',
          {
            exact: true,
          },
        );

      assert.equal(
        await verificationEmail.inputValue(),
        EMAIL,
      );

      console.log(
        'PASS: Recovery redirects automatically and retains the email',
      );

      /* ===============================================
         6. AUTOMATIC INVALID OTP SUBMISSION
      =============================================== */

      const codeInput =
        page.getByLabel(
          'Verification code',
          {
            exact: true,
          },
        );

      /*
       * No Continue button click.
       * Completing six digits must submit.
       */

      await codeInput.fill(
        '000000',
      );

      await page.getByText(
        /code is invalid or expired/i,
      ).first().waitFor();

      console.log(
        'PASS: Six-digit invalid OTP automatically submitted and rejected',
      );

      /* ===============================================
         7. COMPLETE OTP CLIPBOARD PASTE
      =============================================== */

      await codeInput.fill('');

      await codeInput.evaluate(
        (element, code) => {
          element.focus();

          const clipboard =
            new DataTransfer();

          clipboard.setData(
            'text/plain',
            code,
          );

          element.dispatchEvent(
            new ClipboardEvent(
              'paste',
              {
                clipboardData:
                  clipboard,

                bubbles: true,
                cancelable: true,
              },
            ),
          );
        },
        CODE,
      );

      await waitForPath(
        '/account/reset-password',
      );

      await assertTheme(
        'light',
      );

      const originalProof =
        (
          await context.cookies()
        ).find(
          cookie =>
            cookie.name ===
            'gr-password-recovery',
        );

      assert.ok(
        originalProof?.httpOnly,
        'Recovery proof must be HttpOnly',
      );

      console.log(
        'PASS: Complete OTP paste, automatic verification and recovery authorization',
      );

      /* ===============================================
         8. UPDATE PASSWORD
      =============================================== */

      await page.getByLabel(
        'New password',
        {
          exact: true,
        },
      ).fill(REPLACEMENT);

      await page.getByLabel(
        'Confirm password',
        {
          exact: true,
        },
      ).fill(REPLACEMENT);

      await page.getByRole(
        'button',
        {
          name: 'Save new password',
          exact: true,
        },
      ).click();

      await waitForPath(
        '/account/dashboard',
      );

      await assertTheme(
        'light',
      );

      assert.equal(
        (
          await context.cookies()
        ).some(
          cookie =>
            cookie.name ===
            'gr-password-recovery',
        ),
        false,
      );

      console.log(
        'PASS: Password updated and recovery proof removed',
      );

      /* ===============================================
         9. RECOVERY PROOF REPLAY
      =============================================== */

      await context.addCookies([
        originalProof,
      ]);

      await page.goto(
        ORIGIN + '/account/reset-password',
      );

      await page.getByText(
        'enter your recovery code',
        {
          exact: true,
        },
      ).waitFor();

      console.log(
        'PASS: Replayed recovery proof rejected',
      );

      /* ===============================================
         10. USED OTP REPLAY
      =============================================== */

      await page.goto(
        ORIGIN + '/account/verify-recovery',
      );

      await page.getByLabel(
        'Email address',
        {
          exact: true,
        },
      ).fill(EMAIL);

      await page.getByLabel(
        'Verification code',
        {
          exact: true,
        },
      ).fill(CODE);

      await page.getByText(
        /code is invalid or expired/i,
      ).first().waitFor();

      console.log(
        'PASS: Used recovery code rejected',
      );

      /* ===============================================
         11. NEW PASSWORD AND DARK MODE
      =============================================== */

      await context.clearCookies();

      await page.evaluate(() => {
        localStorage.setItem(
          'golden-rose-theme',
          'dark',
        );
      });

      await credentials(
        '/account/login',
        REPLACEMENT,
        'Sign in',
      );

      await waitForPath(
        '/account/dashboard',
      );

      await assertTheme(
        'dark',
      );

      console.log(
        'PASS: New-password login and dark-mode preservation',
      );

      console.log(
        '\nGOLDEN ROSE AUTHENTICATION ACCEPTANCE PASSED',
      );

    } finally {
      await browser?.close();

      if (
        server.exitCode === null
      ) {
        server.kill();
      }
    }
  }

  run().catch(error => {
    console.error(
      '\nAUTHENTICATION ACCEPTANCE FAILED',
    );

    console.error(
      error.message,
    );

    process.exitCode = 1;
  });
}
