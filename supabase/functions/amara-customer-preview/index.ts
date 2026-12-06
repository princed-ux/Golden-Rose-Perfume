import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { grounded, getTerms } from './conversation.js';
import { callHosted, buildModelRequest, mergeHosted } from './model-provider.js';
import { ownedAmaraContext } from '../_shared/amara-context.ts';

const modelCache = new Map<string, {result: unknown; expires: number}>();

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
};
const reply = (body: object, status = 200) => Response.json(body, { status, headers });
const fail = (error: string, status = 400) => reply({ ok: false, error }, status);
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
function key(name: string) {
  try {
    const v = JSON.parse(Deno.env.get(name) ?? '{}').default;
    return typeof v === 'string' ? v : undefined;
  } catch { return undefined; }
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return fail('Method not allowed.', 405);
  const auth = req.headers.get('authorization') ?? '';
  if (!auth.startsWith('Bearer ') || auth.length > 8192) return fail('Sign in to use Amara.', 401);
  if (Number(req.headers.get('content-length') ?? '0') > 4096) return fail('Request too large.', 413);
  try {
    const raw = await req.text();
    if (new TextEncoder().encode(raw).length > 4096) return fail('Request too large.', 413);
    let body: unknown;
    try { body = JSON.parse(raw); } catch { return fail('Invalid request.'); }
    if (!object(body) || typeof body.question !== 'string' || body.question.trim().length < 1 || body.question.trim().length > 500) return fail('Enter a question between 1 and 500 characters.');
    const url = Deno.env.get('SUPABASE_URL');
    const publicKey = key('SUPABASE_PUBLISHABLE_KEYS') || Deno.env.get('SUPABASE_ANON_KEY');
    const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || key('SUPABASE_SECRET_KEYS');
    if (!url || !publicKey || !secret) return fail('Assistant configuration unavailable.', 503);
    const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
    const client = createClient(url, publicKey, options);
    const identity = await client.auth.getUser(auth.slice(7));
    const user = identity.data.user;
    if (identity.error || !user?.email_confirmed_at || user.is_anonymous) return fail('Sign in with a verified account.', 401);
    if (Deno.env.get('AMARA_CUSTOMER_PREVIEW_ENABLED') === 'false') return fail('Assistant preview disabled.', 503);
    const admin = createClient(url, secret, options);
    // Separate abuse protection from model compute. No daily chat allowance.
    const allowance = await admin.rpc('gr_amara_preview_admit', { p_user_id: user.id }).abortSignal(AbortSignal.timeout(3000));
    if (allowance.error) return fail('Unable to verify assistant access.', 503);
    if (allowance.data !== true) return Response.json({ok:false,error:'Too many requests. Please retry in one minute.'},{status:429,headers:{...headers,'Retry-After':'60'}});
    const question = body.question.trim();
    const context = await ownedAmaraContext(url, publicKey, auth, body, question);
    const state = context
      ? { ...context.state, style: context.state.style ?? context.preferredStyle }
      : body.state;
    const hfToken = Deno.env.get('AMARA_HF_READ_TOKEN')?.trim();
    if (question.toLowerCase() === 'check amara connection') {
      const base = grounded('Who are you?', state);
      if (!hfToken) return reply({...base, answer:'The shopping assistant is available. The trained model connection has not been configured yet.',route:'model_health',mode:'grounded-pilot'});
      try {
        const health = await callHosted(hfToken, 'health', []);
        if(health.model_loaded !== true || health.version !== '3.1.0-pilot' || health.verified_adapter_files !== 10) throw new Error('Unexpected model health');
        return reply({...base, answer:'The trained Amara model is reachable through Supabase. The saved model is loaded; live product inference is tested separately.',route:'model_health',mode:'hosted-health'});
      } catch {
        return reply({...base, answer:'The trained model is temporarily unreachable. The grounded shopping assistant remains available.',route:'model_health',mode:'grounded-pilot'});
      }
    }
    const first = grounded(question, state);
    if (first.route !== 'catalogue_required') {
      if (context?.messages.length && ['clarification', 'clarify_style'].includes(first.route) &&
          Deno.env.get('AMARA_CUSTOMER_GENERATIVE_FOLLOWUPS') === 'true') {
        try {
          const generated = await fetch(url + '/functions/v1/amara-customer', {
            method: 'POST',
            headers: { Authorization: auth, apikey: publicKey, 'Content-Type': 'application/json' },
            body: JSON.stringify({ question, conversationId: body.conversationId, revision: body.revision, conversationOnly: true }),
            signal: AbortSignal.timeout(20000),
            redirect: 'error',
          });
          if (generated.ok) {
            const value: unknown = await generated.json();
            if (object(value) && value.ok === true && typeof value.answer === 'string' &&
                value.answer.trim() && Array.isArray(value.recommendations) && value.recommendations.length === 0) {
              return reply({ ...first, answer: value.answer.slice(0, 2500), mode: 'generative' });
            }
          }
        } catch {
          // Continue with the grounded assistant if the configured provider is unavailable.
        }
      }
      return reply(first);
    }
    const result = await admin.rpc('gr_amara_catalog_candidates', {p_terms:getTerms(first.state),p_min:first.state.budgetMinMinor,p_max:first.state.budgetMinor,p_limit:40}).abortSignal(AbortSignal.timeout(9000));
    const success = !result.error && object(result.data) && Array.isArray(result.data.items);
    const products: unknown[] = success ? result.data.items.filter((item: unknown) =>
      object(item) && Array.isArray(item.images) && item.images.length > 0 &&
      Array.isArray(item.variants) && item.variants.some(variant => object(variant) && variant.available === true),
    ) : [];
    if (!success) {
      console.warn('amara_catalogue_unavailable');
      return reply({...first, answer:'I have saved your fragrance preferences, but cannot check the collection right now. You can retry or continue browsing the shop.', route:'catalogue_unavailable', recommendations:[], sources:['https://golden-rose-perfume.vercel.app/shop']});
    }
    const local = grounded(question, state, products.slice(0, 60));
    // Attach only public catalogue media and eligible variant prices.
    local.recommendations = local.recommendations.map((rec: {id:string;name:string;reason:string}) => {
      const item = products.find(p => object(p) && p.id === rec.id);
      if (!object(item)) return rec;
      const variants = Array.isArray(item.variants) ? item.variants.filter(v => object(v) && v.currency === 'NGN' && v.available === true && typeof v.priceMinor === 'number' && Number.isSafeInteger(v.priceMinor) && v.priceMinor >= 0 && (local.state.budgetMinor === null || v.priceMinor <= local.state.budgetMinor) && (local.state.budgetMinMinor === null || v.priceMinor >= local.state.budgetMinMinor)) : [];
      const prices = variants.map(v => Number(v.priceMinor));
      const image = Array.isArray(item.images) ? item.images.find(i => object(i) && typeof i.storagePath === 'string' && i.storagePath.length <= 500 && i.storagePath.split('/').every((part:string) => part && part !== '.' && part !== '..' && !/[\\\\\x00-\x1f]/.test(part))) : undefined;
      const imageUrl = object(image) && typeof image.storagePath === 'string' ? url + '/storage/v1/object/public/golden-rose-products/' + image.storagePath.split('/').map(encodeURIComponent).join('/') : null;
      return {...rec, slug:typeof item.slug === 'string' ? item.slug : item.id, imageUrl, priceMinor: prices.length ? Math.min(...prices) : null, currency:'NGN'};
    });
    if (hfToken && local.route === 'recommendations') {
      const input = buildModelRequest(local, products.slice(0, 60));
      if (input) {
        try {
          // Reuse validated model selections for equivalent public catalogue requests.
          // A bounded, per-worker cache is an optimization, not a shared correctness dependency.
          const cacheKey = JSON.stringify(input);
          const cached = modelCache.get(cacheKey);
          if (cached && cached.expires > Date.now()) {
            const validated = mergeHosted(local, cached.result, input);
            if (validated) return reply(validated);
          }
          if (cached) modelCache.delete(cacheKey);
          // Global admission gate protects the single-slot pilot. Never block normal shopping.
          const slot = await admin.rpc('gr_amara_preview_model_slot').abortSignal(AbortSignal.timeout(2000));
          if (slot.error || slot.data !== true) return reply(local);
          const remote = await callHosted(hfToken, 'customer', [JSON.stringify(input)]);
          const validated = mergeHosted(local, remote, input);
          if (validated) {
            if (modelCache.size >= 128) {
              const oldest = modelCache.keys().next().value;
              if (oldest !== undefined) modelCache.delete(oldest);
            }
            modelCache.set(cacheKey, {result:remote,expires:Date.now()+300000});
            return reply(validated);
          }
        } catch { /* Keep safe local recommendations on provider failure. */ }
      }
    }
    return reply(local);
  } catch { return fail('Amara is temporarily unavailable.', 503); }
});
