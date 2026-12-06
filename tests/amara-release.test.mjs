import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const userId = '00000000-0000-4000-8000-000000000001';
const conversationId = '00000000-0000-4000-8000-000000000002';
const url = 'https://supabase.fixture.test';
const user = { id: userId, email_confirmed_at: '2026-12-06', is_anonymous: false };
const response = data => ({ data, error: null });
const builder = data => {
  const request = Promise.resolve(response(data));
  request.abortSignal = () => request;
  return request;
};

function edge(filename, { client, fetch, env = {}, imports = {} }) {
  const path = new URL('../supabase/functions/' + filename, import.meta.url);
  const code = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  let handler;
  const values = { SUPABASE_URL: url, SUPABASE_ANON_KEY: 'fixture-publishable', SUPABASE_SERVICE_ROLE_KEY: 'fixture-server', ...env };
  runInNewContext(code, {
    Deno: { env: { get: name => values[name] }, serve: value => { handler = value; } },
    Request, Response, URL, AbortSignal, TextEncoder, console, fetch,
    exports: {},
    require(name) {
      if (name.startsWith('npm:@supabase/supabase-js')) return { createClient: () => client };
      assert.ok(Object.hasOwn(imports, name), name);
      return imports[name];
    },
  });
  return handler;
}

function ask(body, authorization = 'Bearer fixture-token') {
  return new Request(url, { method: 'POST', headers: { authorization }, body: JSON.stringify(body) });
}

test('business Amara rejects every non-owner, a password-reset-required owner, and a missing session before inference', async () => {
  for (const [role, passwordState, auth] of [
    ['customer', 'none', true], ['cashier', 'none', true], ['manager', 'none', true],
    ['inventory_staff', 'none', true], ['sales_staff', 'none', true], ['accountant', 'none', true],
    ['owner', 'required', true], ['owner', 'none', false],
  ]) {
    const handler = edge('amara/index.ts', {
      env: { AMARA_ENABLED: 'true', AMARA_OPENAI_API_KEY: 'fixture-secret', AMARA_OPENAI_MODEL: 'fixture-model' },
      client: {
        auth: { getUser: () => Promise.resolve(response({ user: auth ? user : null })) },
        rpc(name) {
          if (name === 'gr_employee_password_state') return builder(passwordState);
          assert.equal(name, 'gr_staff_permissions');
          return builder({ ok: true, userId, role, assistantAllowed: true });
        },
      },
      fetch() { assert.fail('Unauthorized requests must never reach the provider'); },
    });
    assert.equal((await handler(ask({ question: 'Show my report' }))).status, auth ? 403 : 401);
  }
});

test('customer preview forwards the owned conversation revision and falls back when generation is unavailable', async () => {
  const input = { question: 'Tell me more' };
  const scoped = { ...input, conversationId, revision: 4 };
  let allow = true;
  let providerStatus = 200;
  let forwards = 0;
  const handler = edge('amara-customer-preview/index.ts', {
    env: { AMARA_CUSTOMER_GENERATIVE_FOLLOWUPS: 'true' },
    client: {
      auth: { getUser: () => Promise.resolve(response({ user })) },
      rpc: () => builder(allow),
    },
    imports: {
      './conversation.js': { grounded: (_question, state) => ({ ok: true, answer: 'Grounded shopping guidance', route: 'clarification', state, recommendations: [] }) },
      './model-provider.js': {},
      '../_shared/amara-context.ts': {
        ownedAmaraContext: async (_url, _key, auth, body) => {
          assert.equal(auth, 'Bearer fixture-token');
          if (!body.conversationId) return null;
          assert.equal(body.conversationId, conversationId);
          assert.equal(body.revision, 4);
          return { state: {}, preferredStyle: 'woody', messages: [{ role: 'customer', text: 'I prefer woods' }] };
        },
      },
    },
    fetch: async (url, options) => {
      forwards++;
      assert.ok(url.endsWith('/amara-customer'));
      assert.equal(options.headers.Authorization, 'Bearer fixture-token');
      assert.deepEqual(JSON.parse(options.body), { ...scoped, conversationOnly: true });
      return Response.json({ ok: true, answer: 'Contextual fragrance guidance', recommendations: [] }, { status: providerStatus });
    },
  });
  const generated = await (await handler(ask(scoped))).json();
  assert.equal(generated.mode, 'generative');
  assert.equal(generated.state.style, 'woody');
  providerStatus = 503;
  assert.equal((await (await handler(ask(scoped))).json()).answer, 'Grounded shopping guidance');
  assert.equal((await (await handler(ask(input))).json()).answer, 'Grounded shopping guidance');
  allow = false;
  assert.equal((await handler(ask(scoped))).status, 429);
  assert.equal(forwards, 2);
});
