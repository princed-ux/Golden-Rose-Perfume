const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createHmac, randomBytes, randomUUID } = require('node:crypto');
const { resolve } = require('node:path');

const EMAIL = 'release-browser@example.test';
const PASSWORD = 'fixture-password-original';
const REPLACEMENT = 'fixture-password-rotated';
const CODE = '619482';
const PROJECT = 'https://eixbmsethgrtezhdmgsh.supabase.co';
const USER_ID = '00000000-0000-4000-8000-000000000091';

if (process.env.GR_TEST_AUTH_STUB === '1') {
  const originalFetch = globalThis.fetch;
  let user = null;
  let password = null;
  let recoveryPending = false;
  let verifiedSession = null;
  const key = randomBytes(32);
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unauthorized = () => Response.json({ code: 'invalid_credentials', message: 'Invalid fixture credentials' }, { status: 400 });
  const session = () => {
    const claims = encode({
      sub: USER_ID, role: 'authenticated', aud: 'authenticated', session_id: randomUUID(),
      exp: Math.floor(Date.now() / 1000) + 3600, email: EMAIL, is_anonymous: false,
    });
    const input = encode({ alg: 'HS256', typ: 'JWT' }) + '.' + claims;
    return {
      access_token: input + '.' + createHmac('sha256', key).update(input).digest('base64url'),
      refresh_token: randomUUID(), expires_in: 3600, token_type: 'bearer', user,
    };
  };
  globalThis.fetch = async (input, options) => {
    const address = new URL(typeof input === 'object' && 'url' in input ? input.url : input);
    if (address.origin !== PROJECT) return originalFetch(input, options);
    const method = options?.method ?? input?.method ?? 'GET';
    const path = address.pathname;
    const data = options?.body ? JSON.parse(options.body) : {};
    if (method === 'POST' && path === '/auth/v1/signup') {
      if (data.email !== EMAIL || user) return unauthorized();
      password = data.password;
      user = { id: USER_ID, email: EMAIL, aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'email' },
        user_metadata: data.data ?? {}, email_confirmed_at: '2026-12-06T18:10:00Z', updated_at: '2026-12-06T18:10:00Z' };
      return Response.json(session());
    }
    if (method === 'POST' && path === '/auth/v1/token') return user && data.email === EMAIL && data.password === password
      ? Response.json(session()) : unauthorized();
    if (method === 'POST' && path === '/auth/v1/recover') {
      if (data.email === EMAIL && user) recoveryPending = true;
      return Response.json({});
    }
    if (method === 'POST' && path === '/auth/v1/verify') {
      if (!recoveryPending || data.email !== EMAIL || data.type !== 'recovery' || data.token !== CODE) {
        return Response.json({ code: 'otp_expired', message: 'Expired fixture code' }, { status: 403 });
      }
      recoveryPending = false;
      const result = session();
      verifiedSession = result.access_token;
      return Response.json(result);
    }
    if (method === 'GET' && path === '/auth/v1/user') return user ? Response.json(user) : unauthorized();
    if (method === 'PUT' && path === '/auth/v1/user') {
      if (new Headers(options.headers).get('authorization') !== 'Bearer ' + verifiedSession || data.password !== REPLACEMENT) return unauthorized();
      password = data.password;
      user = { ...user, updated_at: '2026-12-06T18:10:01Z' };
      verifiedSession = null;
      return Response.json(user);
    }
    if (path === '/auth/v1/logout') return new Response(null, { status: 204 });
    if (path.endsWith('/gr_customer_delete_account')) return Response.json({ deleted: true });
    return Response.json({ ok: false, unavailable: true }, { status: 404 });
  };
} else {
  const { chromium } = require('../apps/desktop/node_modules/playwright');
  const port = '3112';
  const origin = 'http://127.0.0.1:' + port;
  const server = spawn(process.execPath, ['--require', __filename, resolve('node_modules/next/dist/bin/next'), 'start', '--hostname', '127.0.0.1', '--port', port], {
    env: { ...process.env, GR_TEST_AUTH_STUB: '1', NEXT_PUBLIC_SITE_URL: origin, GOLDEN_ROSE_RECOVERY_SIGNING_KEY: randomBytes(32).toString('hex') },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  let browser;
  let output = '';
  server.stdout.on('data', chunk => { output += chunk.toString(); });
  server.stderr.on('data', chunk => { output += chunk.toString(); });
  (async () => {
    try {
      const deadline = Date.now() + 30_000;
      while (Date.now() < deadline) {
        if (server.exitCode !== null) throw new Error('Local production server exited: ' + output.slice(-1200));
        const ready = await fetch(origin + '/api/status', { signal: AbortSignal.timeout(1000) }).catch(() => null);
        if (ready?.ok) break;
        await new Promise(resolve => setTimeout(resolve, 300));
      }
      browser = await chromium.launch({ channel: 'chrome', headless: true });
      const context = await browser.newContext();
      const page = await context.newPage();
      await context.route(PROJECT + '/**', route => route.abort());
      const pendingPath = path => page.waitForURL(url => url.pathname === path, { timeout: 15000 });
      const credentials = async (path, password, button) => {
        await page.goto(origin + path);
        await page.getByLabel('Email address', { exact: true }).fill(EMAIL);
        await page.getByLabel('Password', { exact: true }).fill(password);
        if (path.endsWith('register')) await page.getByLabel('Confirm password', { exact: true }).fill(password);
        await page.getByRole('button', { name: button, exact: true }).click();
      };
      await credentials('/account/register', PASSWORD, 'Create an account');
      await pendingPath('/account/dashboard');
      await context.clearCookies();
      await credentials('/account/login', PASSWORD, 'Sign in');
      await pendingPath('/account/dashboard');
      await page.goto(origin + '/account/reset-password');
      await page.getByText('enter your recovery code', { exact: true }).waitFor();
      console.log('PASS registration, login, and reset page denies an ordinary signed-in session');
      await page.goto(origin + '/account/forgot-password');
      await page.getByLabel('Email address', { exact: true }).fill(EMAIL);
      await page.getByRole('button', { name: 'Send recovery email', exact: true }).click();
      await page.getByText(/check your inbox for a recovery code/).first().waitFor();
      const tryCode = async code => {
        await page.goto(origin + '/account/verify-recovery');
        await page.getByLabel('Email address', { exact: true }).fill(EMAIL);
        await page.getByLabel('Recovery code', { exact: true }).fill(code);
        await page.getByRole('button', { name: 'Verify code', exact: true }).click();
      };
      await tryCode('000000');
      await page.getByText(/code is invalid or expired/).first().waitFor();
      await tryCode(CODE);
      await pendingPath('/account/reset-password');
      const originalProof = (await context.cookies()).find(cookie => cookie.name === 'gr-password-recovery');
      assert.ok(originalProof?.httpOnly);
      await page.getByLabel('New password', { exact: true }).fill(REPLACEMENT);
      await page.getByLabel('Confirm password', { exact: true }).fill(REPLACEMENT);
      await page.getByRole('button', { name: 'Save new password', exact: true }).click();
      await pendingPath('/account/dashboard');
      await context.addCookies([originalProof]);
      await page.goto(origin + '/account/reset-password');
      await page.getByText('enter your recovery code', { exact: true }).waitFor();
      await tryCode(CODE);
      await page.getByText(/code is invalid or expired/).first().waitFor();
      await context.clearCookies();
      await credentials('/account/login', REPLACEMENT, 'Sign in');
      await pendingPath('/account/dashboard');
      console.log('PASS invalid code, successful recovery, replayed cookie/code denial, and new-password login');
    } finally {
      await browser?.close();
      if (server.exitCode === null) server.kill();
    }
  })().catch(error => { console.error(error.message); process.exitCode = 1; });
}
