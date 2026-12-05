import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const ts = createRequire(import.meta.url)('typescript');
function loadSource(relative, dependencies, injected = {}) {
  const code = ts.transpileModule(readFileSync(new URL(relative, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  new Function('require', 'exports', ...Object.keys(injected), code)(
    name => dependencies[name],
    exports,
    ...Object.values(injected),
  );
  return exports;
}

test('only typed internal destinations can be opened from a notification', () => {
  const { notificationDestination } = loadSource('../apps/mobile/src/lib/engagement.ts', {
    '@tanstack/react-query': {}, './customer-auth': {},
  });
  const id = 'f0000000-0000-4000-8000-000000000001';
  assert.deepEqual(notificationDestination({ destination: 'product', destination_id: id }), { kind: 'product', id });
  assert.equal(notificationDestination({ destination: 'article', destination_id: 'https://external.invalid' }), null);
  assert.equal(notificationDestination({ destination: 'javascript:alert(1)', destination_id: id }), null);
  assert.equal(notificationDestination({ destination: 'category', destination_id: id }), null);
});

test('worker denies unauthorized callers and records provider outcomes without private text', async () => {
  const events = [];
  let handle;
  let network = 'tickets';
  const key = 'synthetic-worker-key-for-tests-only';
  const jobs = ['a', 'b', 'c'].map(id => ({ id, token: 'synthetic-' + id }));
  loadSource('../supabase/functions/customer-engagement-worker/index.ts', {
    'npm:@supabase/supabase-js@2.119.0': { createClient: () => ({
      rpc: async (_name, { action, input }) => {
        events.push([action, input]);
        return { data: action === 'claim' ? jobs : action === 'receipts' ? [] : null };
      },
    }) },
  }, {
    Deno: {
      serve: fn => { handle = fn; },
      env: { get: name => ({ ENGAGEMENT_WORKER_SECRET: key, ENGAGEMENT_PUSH_ENABLED: 'true',
        SUPABASE_URL: 'https://fixture.invalid', SUPABASE_SERVICE_ROLE_KEY: 'fixture' })[name] },
    },
    fetch: async (_endpoint, request) => {
      const outbound = JSON.parse(request.body);
      assert.ok(outbound.every(item => item.body === 'Open Golden Rose for your latest updates.' &&
        item.data.target === 'customer-inbox'));
      if (network === 'timeout') throw new Error('Fixture network timeout');
      return Response.json({ data: [
        { status: 'ok', id: 'fixture-ticket' },
        { status: 'error', details: { error: 'MessageRateExceeded' } },
        { status: 'error', details: { error: 'DeviceNotRegistered' } },
      ] });
    },
  });
  assert.equal((await handle(new Request('https://fixture.invalid', { method: 'POST' }))).status, 401);
  assert.deepEqual(events, []);
  const request = () => new Request('https://fixture.invalid', {
    method: 'POST', headers: { 'x-engagement-worker-secret': key },
  });
  assert.equal((await handle(request())).status, 200);
  assert.deepEqual(events.filter(([action]) => action === 'result').map(([, result]) => [result.id,result.state]), [
    ['a','accepted'],['b','queued'],['c','rejected'],
  ]);
  events.length = 0;
  network = 'timeout';
  assert.equal((await handle(request())).status, 200);
  assert.ok(events.filter(([action]) => action === 'result').every(([, result]) => result.state === 'uncertain'));
});
