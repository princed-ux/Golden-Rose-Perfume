import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { BellRing, BookOpen, Users } from 'lucide-react';
import { ActionButton, ActionForm } from '@/src/components/action-feedback';
import { requireStaff } from '@/src/lib/golden-rose/staff';
import { createClient } from '@/src/lib/supabase/server';
import { manageEngagement } from './actions';

const card = 'grid min-w-0 gap-4 rounded-2xl border border-gr-border bg-gr-surface p-4 sm:p-6';
const field = 'w-full min-h-11 rounded-lg border border-gr-border bg-gr-surface-alt px-3 py-2 text-gr-text';
const button = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-gr-border bg-gr-button px-4 py-2 font-semibold text-gr-text disabled:opacity-60';
const time = new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Lagos' });
const kinds = { general: 'General', offers: 'Offers', arrivals: 'New arrivals', education: 'Education', amara: 'Amara' };
const audiences = { public: 'Guests and all registered customers', registered: 'All eligible registered customers',
  new: 'New accounts (under 30 days)', established: 'Established accounts (30+ days)', selected: 'Selected customer accounts' };
type Choice = { id: string; title: string; type: 'product' | 'category' | 'article' };
type Campaign = { id: string; title: string; body: string; state: string; kind: keyof typeof kinds;
  audience: keyof typeof audiences; push: boolean; image: string | null; selected: string[];
  destination: string | null; destination_id: string | null; publish_at: string | null; published_at: string | null;
  eligible: number; reads: number; deliveries: Record<string, number> };
type Article = { id: string; title: string; body: string; topic: string; state: string; publish_at: string | null;
  cover: string | null; product_id: string | null };
type Overview = { campaigns: Campaign[]; articles: Article[]; choices: Choice[];
  eligible_accounts: number; push_installations: number; promotional_opt_ins: number };

function ContentFields({ title, body, article }: { title?: string; body?: string; article?: boolean }) {
  return <>
    <label className="grid gap-1">Title<input className={field} name="title" defaultValue={title}
      required maxLength={article ? 120 : 100} /></label>
    <label className="grid gap-1">{article ? 'Article text' : 'Message'}<textarea className={field}
      name="body" required defaultValue={body} maxLength={article ? 12000 : 2000} rows={article ? 7 : 4} /></label>
  </>;
}

function Destination({ choices, selected }: { choices: Choice[]; selected?: string }) {
  return <label className="grid gap-1">Published destination
    <select name="link" defaultValue={selected ?? ''} className={field}>
      <option value="">No link</option>
      {choices.map(choice => <option key={choice.type + choice.id} value={choice.type + ':' + choice.id}>
        {choice.type} · {choice.title}
      </option>)}
    </select>
  </label>;
}

function CampaignDraft({ item, choices, id, selected }: { item?: Campaign; choices: Choice[]; id: string; selected?: string }) {
  return <ActionForm action={manageEngagement} className="grid gap-3">
    <input type="hidden" name="id" value={id} />
    <input type="hidden" name="command" value="campaign.save" />
    <input type="hidden" name="existing_image" value={item?.image ?? ''} />
    <ContentFields title={item?.title} body={item?.body} />
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1">Category<select name="kind" defaultValue={item?.kind ?? 'general'} className={field}>
        {Object.entries(kinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <label className="grid gap-1">Audience<select name="audience" defaultValue={selected ? 'selected' : item?.audience ?? 'registered'} className={field}>
        {Object.entries(audiences).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
    </div>
    <label className="grid gap-1">Account IDs for selected audience
      <textarea className={field} name="selected" rows={2} defaultValue={item?.selected?.join(', ') ?? selected} />
    </label>
    <Destination choices={choices} selected={item?.destination ? item.destination + ':' + item.destination_id : undefined} />
    <label className="grid gap-1">Optional image (700 KB maximum)
      <input className={field} type="file" name="upload" accept="image/png,image/jpeg,image/webp" />
    </label>
    <label className="flex items-center gap-2"><input type="checkbox" name="push" defaultChecked={item?.push} />
      Queue push for eligible, opted-in installations</label>
    <ActionButton className={button} type="submit" pendingLabel="Saving draft…">Save draft</ActionButton>
  </ActionForm>;
}

function ConfirmPublication({ item }: { item: Campaign }) {
  return <ActionForm action={manageEngagement} className="grid gap-3 rounded-xl border border-gr-border p-3">
    <input type="hidden" name="id" value={item.id} />
    <strong>Review audience and channels</strong>
    <p className="text-gr-muted">{audiences[item.audience]} · In-app inbox{item.push ? ' and opted-in push' : ''}</p>
    <label className="flex gap-2"><input type="checkbox" name="confirm" required /> I confirm this audience and these channels</label>
    <div className="flex flex-wrap items-end gap-2">
      <ActionButton className={button} name="command" value="campaign.publish" type="submit" pendingLabel="Publishing…">Publish now</ActionButton>
      <label className="grid gap-1">Schedule in Africa/Lagos<input className={field} name="publish_at" type="datetime-local" /></label>
      <ActionButton className={button} name="command" value="campaign.schedule" type="submit" pendingLabel="Scheduling…">Schedule</ActionButton>
    </div>
  </ActionForm>;
}

function Lifecycle({ id, command, label }: { id: string; command: string; label: string }) {
  return <ActionForm action={manageEngagement}>
    <input type="hidden" name="id" value={id} />
    <input type="hidden" name="command" value={command} />
    <ActionButton type="submit" className={button}>{label}</ActionButton>
  </ActionForm>;
}

function ArticleEditor({ item, id, choices }: { item?: Article; id: string; choices: Choice[] }) {
  return <ActionForm action={manageEngagement} className="grid gap-3">
    <input type="hidden" name="id" value={id} />
    <input type="hidden" name="command" value="article.save" />
    <input type="hidden" name="existing_image" value={item?.cover ?? ''} />
    <ContentFields title={item?.title} body={item?.body} article />
    <label className="grid gap-1">Topic<input className={field} name="topic" defaultValue={item?.topic ?? 'Fragrance guide'} maxLength={80} /></label>
    <Destination choices={choices.filter(choice => choice.type === 'product')} selected={item?.product_id ? 'product:' + item.product_id : undefined} />
    <label className="grid gap-1">Cover image (700 KB maximum)
      <input className={field} type="file" name="upload" accept="image/png,image/jpeg,image/webp" />
    </label>
    <ActionButton type="submit" className={button}>Save article draft</ActionButton>
  </ActionForm>;
}

async function Engagement({ searchParams }: { searchParams: Promise<{ customer?: string; for?: string }> }) {
  const staff = await requireStaff();
  if (staff.role !== 'owner') notFound();
  const { customer, for: selected } = await searchParams;
  const client = await createClient();
  const { data, error } = await client.rpc('gr_engagement_owner', { action: 'list', input: { customer: customer ?? '' } });
  const today = new Date();
  if (error || !Array.isArray(data?.campaigns) || !Array.isArray(data?.articles)) {
    return <div className={card}><h2 className="text-xl font-semibold">Engagement is unavailable</h2>
      <p role="alert" className="text-gr-muted">{error?.code === 'PGRST202'
        ? 'Apply the reviewed customer engagement migration before creating content.'
        : 'Unable to load engagement. Refresh to try again.'}</p></div>;
  }
  const overview = data as Overview & { customers?: { id: string; email: string }[] };
  const choices = overview.choices ?? [];
  return <>
    <nav className="flex flex-wrap gap-2" aria-label="Engagement sections">
      {[['broadcasts','Broadcasts'],['journal','Fragrance Journal'],['notifications','Notifications'],
        ['preferences','Customer preferences'],['analytics','Engagement analytics']].map(([id,label]) =>
        <a key={id} className={button} href={'#' + id}>{label}</a>)}
    </nav>
    <section id="broadcasts" className={card}>
      <h2 className="flex items-center gap-2 text-xl font-semibold"><BellRing size={20} /> Broadcasts</h2>
      <form className="flex flex-wrap items-end gap-2">
        <label className="grid flex-1 gap-1">Find a verified customer by email<input type="search" className={field}
          name="customer" defaultValue={customer} maxLength={150} minLength={3} /></label>
        <button className={button}>Find account</button>
      </form>
      {customer && <ul className="grid gap-2">{overview.customers?.length ? overview.customers.map(account => (
        <li key={account.id}>{account.email} <a className="font-semibold text-gr-gold" href={'?for=' + account.id + '#broadcasts'}>Select account</a></li>
      )) : <li className="text-gr-muted">No verified accounts match that search.</li>}</ul>}
      <details open={Boolean(selected)}><summary className="mb-3 cursor-pointer font-semibold">New broadcast draft</summary>
        <CampaignDraft choices={choices} id={crypto.randomUUID()} selected={selected} />
      </details>
      {overview.campaigns.length === 0 && <p className="text-gr-muted">No broadcasts yet.</p>}
      {overview.campaigns.map(item => <article key={item.id} className={card}>
        <header className="flex flex-wrap items-baseline justify-between gap-2"><h3 className="font-semibold">{item.title}</h3>
          <span className="text-sm capitalize text-gr-muted">{item.state}{item.publish_at ? ' · ' + time.format(new Date(item.publish_at)) + ' Lagos' : ''}</span>
        </header>
        <p className="whitespace-pre-wrap break-words text-gr-muted">{item.body}</p>
        {item.state === 'draft' && <>
          <details><summary className="mb-3 cursor-pointer font-semibold">Edit draft</summary>
            <CampaignDraft id={item.id} choices={choices} item={item} />
          </details>
          <ConfirmPublication item={item} />
        </>}
        {item.state === 'scheduled'
          ? <Lifecycle id={item.id} command="campaign.cancel" label="Cancel schedule" />
          : item.state !== 'archived' && <Lifecycle id={item.id} command="campaign.archive" label="Archive broadcast" />}
      </article>)}
    </section>
    <section id="journal" className={card}>
      <h2 className="flex items-center gap-2 text-xl font-semibold"><BookOpen size={20} /> Fragrance Journal</h2>
      <details><summary className="mb-3 cursor-pointer font-semibold">New educational article</summary>
        <ArticleEditor id={crypto.randomUUID()} choices={choices} />
      </details>
      {overview.articles.length === 0 && <p className="text-gr-muted">No articles yet.</p>}
      {overview.articles.map(item => <article key={item.id} className={card}>
        <h3 className="font-semibold">{item.title}</h3>
        <p className="text-sm text-gr-muted">{item.topic} · {item.publish_at && new Date(item.publish_at) > today
          ? 'Scheduled for ' + time.format(new Date(item.publish_at)) + ' Lagos' : item.state}</p>
        <details><summary className="cursor-pointer">Preview article</summary><p className="whitespace-pre-wrap break-words">{item.body}</p></details>
        {item.state === 'draft' && <>
          <details><summary className="mb-3 cursor-pointer">Edit article draft</summary><ArticleEditor id={item.id} item={item} choices={choices} /></details>
          <ActionForm action={manageEngagement} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="id" value={item.id} /><input type="hidden" name="command" value="article.publish" />
            <label className="grid gap-1">Optional publication time in Lagos<input type="datetime-local" className={field} name="publish_at" /></label>
            <ActionButton type="submit" className={button}>Publish or schedule article</ActionButton>
          </ActionForm>
        </>}
        {item.state === 'published' && <Lifecycle id={item.id} command="article.unpublish" label="Unpublish article" />}
        {item.state !== 'archived' && <Lifecycle id={item.id} command="article.archive" label="Archive article" />}
      </article>)}
    </section>
    <section id="notifications" className={card}>
      <h2 className="text-xl font-semibold">Notification delivery</h2>
      {overview.campaigns.filter(item => item.state === 'published' || item.published_at).map(item =>
        <div key={item.id} className="rounded-lg border border-gr-border p-3">
          <strong>{item.title}</strong>
          <p className="text-sm text-gr-muted">{item.eligible} eligible accounts · {item.reads} in-app reads</p>
          <p className="text-sm text-gr-muted">{Object.entries(item.deliveries).map(([state,count]) =>
            count + ' ' + (state === 'provider_confirmed' ? 'confirmed by push provider' : state === 'accepted' ? 'accepted by Expo' : state)).join(' · ') || 'No push attempts recorded'}</p>
        </div>)}
      <p className="text-sm text-gr-muted">Expo acceptance and provider receipts do not confirm that a customer opened a notification.</p>
    </section>
    <section id="preferences" className={card}><h2 className="text-xl font-semibold">Customer preferences</h2>
      <p>Offers, arrivals, education and Amara recommendations require customer opt-in. Device push is separate.</p>
      <p className="text-gr-muted">{overview.promotional_opt_ins} customers opted into promotional offers.</p>
    </section>
    <section id="analytics" className={card}><h2 className="flex items-center gap-2 text-xl font-semibold"><Users size={20} /> Engagement analytics</h2>
      <p>{overview.eligible_accounts} verified customer accounts · {overview.push_installations} active push installations</p>
    </section>
  </>;
}

export default function CustomerEngagementPage(props: { searchParams: Promise<{ customer?: string; for?: string }> }) {
  return <div className="mx-auto grid max-w-6xl gap-5 p-3 text-gr-text sm:p-6">
    <header><h1 className="font-serif text-3xl sm:text-4xl">Customer Engagement</h1>
      <p className="mt-2 text-gr-muted">Manage announcements, fragrance education and customer notification delivery.</p></header>
    <Suspense fallback={<p role="status">Loading engagement…</p>}><Engagement {...props} /></Suspense>
  </div>;
}
