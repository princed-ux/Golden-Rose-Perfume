import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { PGlite } = require(process.env.GR_PGLITE_MODULE || '@electric-sql/pglite');
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const customer = '00000000-0000-4000-8000-000000000001';
const owner = '00000000-0000-4000-8000-000000000002';
const employee = '00000000-0000-4000-8000-000000000003';
const customerSession = '00000000-0000-4000-8000-000000000011';
const ownerSession = '00000000-0000-4000-8000-000000000012';
const employeeSession = '00000000-0000-4000-8000-000000000013';
const staleSession = '00000000-0000-4000-8000-000000000014';
const conversationId = '00000000-0000-4000-8000-000000000021';
const deletion = "select public.gr_customer_delete_account('DELETE MY ACCOUNT') as result";

test('the reviewed QA visibility SQL changes exactly the ten recorded templates and rolls back by default', async () => {
  const db = new PGlite();
  const manifest = JSON.parse(read('docs/qa-catalogue-manifest.json'));
  const job = manifest.importJobs.find(item => item.kind === 'template');
  const dryRun = read('supabase/sql/release-qa-catalogue-visibility.sql');
  try {
    await db.exec(`
      create schema golden_rose;
      create schema golden_rose_import;
      create table golden_rose.products (
        id uuid primary key, slug text, is_active boolean, is_published boolean, updated_at timestamptz
      );
      create table golden_rose_import.jobs (
        id uuid primary key, source text, kind text, status text, source_hash text, filename text
      );
      create table golden_rose_import.source_links (source text, kind text, target_id uuid, last_job uuid);
    `);
    await db.query("insert into golden_rose_import.jobs values ($1, $2, 'template', 'complete', $3, $4)",
      [job.id, manifest.source, manifest.sourceHash, manifest.file]);
    for (const item of manifest.publishedTemplates) {
      await db.query('insert into golden_rose.products values ($1, $2, true, true, $3)', [item.id, item.slug, item.updated_at]);
      await db.query("insert into golden_rose_import.source_links values ($1, 'template', $2, $3)", [manifest.source, item.id, job.id]);
    }
    await db.query("insert into golden_rose.products values ($1, 'unrelated', true, true, now())", [customer]);
    const results = await db.exec(dryRun);
    const journal = results.find(result => result.rows[0]?.before_published === true);
    assert.deepEqual(journal.rows.map(item => item.id).sort(), manifest.publishedTemplates.map(item => item.id).sort());
    assert.ok(journal.rows.every(item => item.after_published === false));
    assert.equal((await db.query('select count(*)::int count from golden_rose.products where is_published')).rows[0].count, 11);

    await db.query('update golden_rose.products set updated_at=now() where id=$1', [manifest.publishedTemplates[0].id]);
    await assert.rejects(db.exec(dryRun), /expected ten unchanged/i);
    await db.exec('rollback');
    assert.equal((await db.query('select count(*)::int count from golden_rose.products where is_published')).rows[0].count, 11);
  } finally {
    await db.close();
  }
});

test('customer deletion and Amara context use the actual isolated SQL functions', async () => {
  const db = new PGlite();
  async function authenticate(userId, sessionId) {
    await db.exec('reset role; set role authenticated');
    await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: userId, session_id: sessionId })]);
  }

  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create schema storage;
      create schema golden_rose;
      create schema golden_rose_employment;
      create function auth.jwt() returns jsonb language sql stable as
        $$ select current_setting('request.jwt.claims', true)::jsonb $$;
      create function auth.uid() returns uuid language sql stable as
        $$ select (auth.jwt()->>'sub')::uuid $$;
      grant usage on schema auth to authenticated;
      create table auth.users (id uuid primary key, email_confirmed_at timestamptz, is_anonymous boolean);
      create table auth.sessions (
        id uuid primary key, user_id uuid references auth.users on delete cascade, not_after timestamptz, created_at timestamptz
      );
      create table auth.mfa_amr_claims (
        session_id uuid references auth.sessions on delete cascade, authentication_method text, created_at timestamptz
      );
      create table golden_rose.staff_members (user_id uuid references auth.users, role text);
      create table golden_rose_employment.profiles (user_id uuid);
      create table golden_rose_employment.account_provisions (user_id uuid);
      create table golden_rose_employment.password_enrollment (user_id uuid);
      create table golden_rose_employment.staff_module_access (user_id uuid);
      create table storage.objects (owner uuid, owner_id text);
      create table golden_rose.customer_amara_usage (bucket text);
      create table golden_rose.customer_bag (user_id uuid references auth.users on delete cascade);
      create table golden_rose.delivery (user_id uuid references auth.users on delete cascade);
      create table golden_rose.push (user_id uuid references auth.users on delete cascade);
      create table golden_rose.financial_record (customer_id uuid references auth.users on delete set null);
    `);
    await db.exec(read('supabase/sql/customer_amara_history.sql'));
    await db.exec(read('supabase/migrations/20261205195000_customer_account_self_service_deletion.sql'));
    await db.exec(read('supabase/migrations/20261206120000_amara_conversation_context.sql'));
    await db.query('insert into auth.users values ($1, now(), false), ($2, now(), false), ($3, now(), false)', [customer, owner, employee]);
    await db.query("insert into golden_rose.staff_members values ($1,'owner'),($2,'cashier')", [owner, employee]);
    await db.query(`insert into auth.sessions values
      ($1,$2,null,now()),($3,$4,null,now()),($5,$6,null,now()),
      ($7,$2,now()-interval '1 minute',now()-interval '1 hour')`,
    [customerSession, customer, ownerSession, owner, employeeSession, employee, staleSession]);
    await db.exec("insert into auth.mfa_amr_claims select id,'password',created_at from auth.sessions");
    for (const table of ['customer_bag', 'delivery', 'push', 'financial_record']) {
      await db.query('insert into golden_rose.' + table + ' values ($1)', [customer]);
    }
    await db.query("insert into golden_rose.customer_amara_usage values ('user:' || $1), ('store')", [customer]);
    const messages = Array.from({ length: 13 }, (_, index) => ({
      role: 'customer', text: index === 12 ? 'Current message' : 'x'.repeat(700),
    }));
    await db.query("insert into public.gr_amara_conversations (id,user_id,title,messages) values ($1,$2,'Fixture',$3)", [conversationId, customer, JSON.stringify(messages)]);
    await db.query("insert into public.gr_amara_customer_preferences (user_id,preferred_style) values ($1,'woody')", [customer]);
    const contextQuery = 'select public.gr_amara_conversation_context($1, $2) as result';

    await db.exec('set role anon');
    await assert.rejects(db.query(deletion), /permission denied/i);
    await assert.rejects(db.query(contextQuery, [conversationId, 1]), /permission denied/i);
    await authenticate(owner, ownerSession);
    assert.equal((await db.query(contextQuery, [conversationId, 1])).rows[0].result, null);
    await assert.rejects(db.query(deletion), /staff accounts/i);
    await authenticate(employee, employeeSession);
    await assert.rejects(db.query(deletion), /staff accounts/i);
    await authenticate(customer, staleSession);
    await assert.rejects(db.query(deletion), /confirm your password/i);
    await authenticate(customer, customerSession);
    await assert.rejects(db.query("select public.gr_customer_delete_account('DELETE')"), /explicit/i);
    assert.equal((await db.query(contextQuery, [conversationId, 2])).rows[0].result, null);
    const context = (await db.query(contextQuery, [conversationId, 1])).rows[0].result;
    assert.equal(context.messages.length, 10);
    assert.equal(context.messages[0].text.length, 600);
    assert.equal(context.messages.at(-1).text, 'Current message');
    assert.equal(context.preferredStyle, 'woody');
    assert.deepEqual((await db.query(deletion)).rows[0].result, { deleted: true });
    await assert.rejects(db.query(deletion), /verified customer sign-in/i);
    await db.exec('reset role');

    assert.equal((await db.query('select count(*)::int as count from auth.users')).rows[0].count, 2);
    assert.equal((await db.query('select count(*)::int as count from auth.sessions where user_id=$1', [customer])).rows[0].count, 0);
    for (const table of ['public.gr_amara_conversations', 'public.gr_amara_customer_preferences', 'golden_rose.customer_bag', 'golden_rose.delivery', 'golden_rose.push']) {
      assert.equal((await db.query('select count(*)::int as count from ' + table)).rows[0].count, 0);
    }
    assert.deepEqual((await db.query('select customer_id from golden_rose.financial_record')).rows, [{ customer_id: null }]);
    assert.deepEqual((await db.query('select bucket from golden_rose.customer_amara_usage')).rows, [{ bucket: 'store' }]);
  } finally {
    await db.close();
  }
});
