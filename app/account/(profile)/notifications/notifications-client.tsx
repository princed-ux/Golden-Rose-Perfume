'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import Image from 'next/image';
import Link from 'next/link';

import {
  ArrowLeft,
  ArrowRight,
  Bell,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  MessageCircle,
  Package,
  RefreshCw,
  Settings2,
  Sparkles,
} from 'lucide-react';

import {
  createClient,
} from '@/src/lib/supabase/client';

const UUID =
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

const REFERENCE =
  /^GR-WA-\d{7,18}$/;

const IMAGE_PATH =
  /^[a-f0-9-]{36}\.(jpg|png|webp)$/i;

const PAGE_SIZE = 20;

const MAX_OFFSET = 20000;

const filters = [
  ['all', 'All updates'],
  ['unread', 'Unread'],
  ['orders', 'Orders and messages'],
  ['general', 'Announcements'],
  ['arrivals', 'New arrivals'],
  ['offers', 'Offers'],
  ['education', 'Fragrance tips'],
  ['amara', 'Amara'],
] as const;

const preferenceLabels = [
  ['offers', 'Promotional offers'],
  ['arrivals', 'New product arrivals'],
  ['education', 'Fragrance education'],
  ['amara', 'Amara recommendations'],
  ['service', 'Order and service phone notifications'],
] as const;

type Filter =
  typeof filters[number][0];

type PreferenceKey =
  typeof preferenceLabels[number][0];

type Preferences =
  Record<PreferenceKey | 'push', boolean>;

type NoticeItem = {
  id: string;
  title: string;
  body: string;
  kind: string;
  published_at: string;
  is_read: boolean;
  image: string | null;
};

type Target =
  | { kind: 'order'; reference: string }
  | { kind: 'product'; slug: string }
  | { kind: 'category'; name: string }
  | { kind: 'shop' }
  | { kind: 'amara' }
  | {
      kind: 'article';
      title: string;
      body: string;
      publishedAt: string;
      image: string | null;
      productSlug: string | null;
    };

type OpenNotice = {
  item: NoticeItem;
  target: Target | null;
  imageUrl: string | null;
};

type Feed = {
  items: NoticeItem[];
  unread: number;
  hasMore: boolean;
};

type RpcName =
  | 'gr_engagement_feed'
  | 'gr_engagement_customer'
  | 'gr_engagement_destination';

const panel =
  'grid min-w-0 gap-4 rounded-2xl border border-[var(--gr-theme-border)] bg-[var(--gr-theme-surface)] p-4 sm:p-6';

const muted =
  'text-sm leading-6 text-[var(--gr-theme-muted)]';

const button =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[var(--gr-theme-border)] px-4 py-2 text-sm font-semibold disabled:opacity-50';

const dateFormatter = new Intl.DateTimeFormat(
  'en-NG',
  {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Lagos',
  },
);

function record(
  value: unknown,
): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value)
  );
}

function validDate(
  value: unknown,
): value is string {
  return (
    typeof value === 'string' &&
    Number.isFinite(Date.parse(value))
  );
}

function imagePath(
  value: unknown,
): string | null {
  return typeof value === 'string' &&
    IMAGE_PATH.test(value)
    ? value
    : null;
}

function invalid(): never {
  throw new Error(
    'The notification response could not be verified.',
  );
}

function parseFeed(
  value: unknown,
): Feed {
  if (
    !record(value) ||
    !Array.isArray(value.items) ||
    value.items.length > 21 ||
    typeof value.unread !== 'number' ||
    !Number.isSafeInteger(value.unread) ||
    value.unread < 0
  ) {
    return invalid();
  }

  const items =
    value.items.map(item => {
      if (
        !record(item) ||
        typeof item.id !== 'string' ||
        !UUID.test(item.id) ||
        typeof item.title !== 'string' ||
        !item.title.trim() ||
        item.title.length > 120 ||
        typeof item.body !== 'string' ||
        item.body.length > 2000 ||
        typeof item.kind !== 'string' ||
        !validDate(item.published_at) ||
        typeof item.is_read !== 'boolean'
      ) {
        return invalid();
      }

      return {
        id: item.id,
        title: item.title,
        body: item.body,
        kind: item.kind,
        published_at: item.published_at,
        is_read: item.is_read,
        image: imagePath(item.image),
      };
    });

  return {
    items: items.slice(0, PAGE_SIZE),
    unread: value.unread,
    hasMore: items.length > PAGE_SIZE,
  };
}

function parsePreferences(
  value: unknown,
): Preferences {
  if (
    !record(value) ||
    !record(value.preferences)
  ) {
    return invalid();
  }

  const p = value.preferences;

  if (
    typeof p.push !== 'boolean' ||
    typeof p.offers !== 'boolean' ||
    typeof p.arrivals !== 'boolean' ||
    typeof p.education !== 'boolean' ||
    typeof p.amara !== 'boolean' ||
    typeof p.service !== 'boolean'
  ) {
    return invalid();
  }

  return {
    push: p.push,
    offers: p.offers,
    arrivals: p.arrivals,
    education: p.education,
    amara: p.amara,
    service: p.service,
  };
}

function validSlug(
  value: unknown,
): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 250 &&
    Array.from(value).every(
      character =>
        character.charCodeAt(0) >= 32,
    )
  );
}

function parseTarget(
  value: unknown,
): Target | null {
  if (
    !record(value) ||
    value.ok !== true
  ) {
    return invalid();
  }

  if (value.target === null) {
    return null;
  }

  const target = value.target;

  if (!record(target)) {
    return invalid();
  }

  switch (target.kind) {
    case 'order':
      if (
        typeof target.reference !== 'string' ||
        !REFERENCE.test(target.reference)
      ) {
        return invalid();
      }

      return {
        kind: 'order',
        reference: target.reference,
      };

    case 'product':
      if (!validSlug(target.slug)) {
        return invalid();
      }

      return {
        kind: 'product',
        slug: target.slug,
      };

    case 'category':
      if (
        typeof target.name !== 'string' ||
        !target.name.trim() ||
        target.name.length > 120
      ) {
        return invalid();
      }

      return {
        kind: 'category',
        name: target.name,
      };

    case 'shop':
      return { kind: 'shop' };

    case 'amara':
      return { kind: 'amara' };

    case 'article':
      if (
        typeof target.title !== 'string' ||
        target.title.length > 120 ||
        typeof target.body !== 'string' ||
        target.body.length > 12000 ||
        !validDate(target.publishedAt) ||
        !(
          target.productSlug === null ||
          validSlug(target.productSlug)
        )
      ) {
        return invalid();
      }

      return {
        kind: 'article',
        title: target.title,
        body: target.body,
        publishedAt: target.publishedAt,
        image: imagePath(target.image),
        productSlug: target.productSlug,
      };

    default:
      return invalid();
  }
}

function requireAck(value: unknown) {
  if (
    !record(value) ||
    value.ok !== true
  ) {
    return invalid();
  }
}

function noticeLabel(kind: string) {
  switch (kind) {
    case 'orders':
      return 'Order or message update';

    case 'arrivals':
      return 'New fragrance';

    case 'offers':
      return 'Offer';

    case 'education':
      return 'Fragrance education';

    case 'amara':
      return 'Amara recommendation';

    default:
      return 'Announcement';
  }
}

function displayDate(value: string) {
  return dateFormatter.format(
    new Date(value),
  );
}

function targetLink(
  target: Target,
): string | null {
  switch (target.kind) {
    case 'order':
      return '/account/orders?reference=' +
        encodeURIComponent(target.reference);

    case 'product':
      return '/account/shop?product=' +
        encodeURIComponent(target.slug);

    case 'category':
      return '/account/shop?category=' +
        encodeURIComponent(target.name);

    case 'shop':
      return '/account/shop';

    default:
      return null;
  }
}

function showAmara() {
  const launcher =
    document.querySelector<HTMLButtonElement>(
      '.gr-amara-launcher',
    );

  if (launcher) {
    launcher.click();
    return;
  }

  window.location.assign('/account/shop');
}

export default function NotificationsClient({
  viewer,
}: {
  viewer: string;
}) {
  const [client] = useState(
    () => createClient(),
  );

  const [feed, setFeed] = useState<Feed | null>(
    null,
  );

  const [preferences, setPreferences] =
    useState<Preferences | null>(null);

  const [selected, setSelected] =
    useState<OpenNotice | null>(null);

  const [filter, setFilter] =
    useState<Filter>('all');

  const [offset, setOffset] =
    useState(0);

  const [showPreferences, setShowPreferences] =
    useState(false);

  const [loading, setLoading] =
    useState(false);

  const [busy, setBusy] =
    useState(false);

  const [error, setError] =
    useState('');

  const [notice, setNotice] =
    useState('');

  const [blocked, setBlocked] =
    useState(false);

  const active = useRef(true);
  const accessLost = useRef(false);
  const loadVersion = useRef(0);
  const mutationLock = useRef(false);

  /* Account identity is pinned to the server page. */

  const assertIdentity = useCallback(async () => {
    const { data, error } =
      await client.auth.getSession();

    if (
      error ||
      !data.session ||
      data.session.user.id !== viewer ||
      !data.session.user.email_confirmed_at ||
      data.session.user.is_anonymous ||
      accessLost.current
    ) {
      throw new Error(
        'Your account changed. Sign in again.',
      );
    }
  }, [client, viewer]);

  const call = useCallback(async (
    name: RpcName,
    args: Record<string, unknown>,
  ): Promise<unknown> => {
    await assertIdentity();

    const { data, error } =
      await client
        .rpc(name, args)
        .abortSignal(
          AbortSignal.timeout(15000),
        );

    if (error) {
      throw new Error(
        error.code === '42501'
          ? 'Sign in with your verified customer account.'
          : 'Golden Rose could not retrieve the latest updates. Please retry.',
      );
    }

    await assertIdentity();

    return data;
  }, [client, assertIdentity]);

  useEffect(() => {
    active.current = true;

    const subscription =
      client.auth.onAuthStateChange(
        (_event, session) => {
          if (session?.user.id !== viewer) {
            accessLost.current = true;
            loadVersion.current += 1;

            setFeed(null);
            setSelected(null);
            setPreferences(null);
            setBlocked(true);
          }
        },
      );

    return () => {
      active.current = false;
      loadVersion.current += 1;
      subscription.data.subscription.unsubscribe();
    };
  }, [client, viewer]);

  /* Automatic inbox refresh while the page is visible. */

  const load = useCallback(async (
    interactive = false,
  ) => {
    if (
      !active.current ||
      accessLost.current
    ) {
      return;
    }

    const version =
      ++loadVersion.current;

    if (interactive) {
      setLoading(true);
    }

    try {
      const [rawFeed, rawPreferences] =
        await Promise.all([
          call('gr_engagement_feed', {
            view_name: 'inbox',
            page_offset: offset,
          }),

          call('gr_engagement_customer', {
            action: 'preferences',
            input: {},
          }),
        ]);

      const nextFeed =
        parseFeed(rawFeed);

      const nextPreferences =
        parsePreferences(rawPreferences);

      if (
        !active.current ||
        accessLost.current ||
        version !== loadVersion.current
      ) {
        return;
      }

      setFeed(nextFeed);
      setPreferences(nextPreferences);
      setError('');

    } catch (issue) {
      if (
        active.current &&
        version === loadVersion.current
      ) {
        setFeed(null);
        setSelected(null);
        setPreferences(null);

        setError(
          issue instanceof Error
            ? issue.message
            : 'Notifications are unavailable.',
        );
      }
    } finally {
      if (
        active.current &&
        version === loadVersion.current
      ) {
        setLoading(false);
      }
    }
  }, [call, offset]);

  useEffect(() => {
    if (blocked) return;

    const refresh = () => {
      if (
        document.visibilityState === 'visible' &&
        !mutationLock.current
      ) {
        void load();
      }
    };

    const initial =
      window.setTimeout(refresh, 0);

    const interval =
      window.setInterval(refresh, 15000);

    document.addEventListener(
      'visibilitychange',
      refresh,
    );

    return () => {
      window.clearTimeout(initial);
      window.clearInterval(interval);

      document.removeEventListener(
        'visibilitychange',
        refresh,
      );

      loadVersion.current += 1;
    };
  }, [load, blocked]);

  /* Authenticated mutations and secure destinations. */

  async function run(
    action: () => Promise<void>,
  ) {
    if (
      mutationLock.current ||
      accessLost.current
    ) {
      return;
    }

    mutationLock.current = true;
    loadVersion.current += 1;

    setBusy(true);
    setError('');
    setNotice('');

    try {
      await action();

      if (
        active.current &&
        !accessLost.current
      ) {
        await load();
      }

    } catch (issue) {
      if (
        active.current &&
        !accessLost.current
      ) {
        setError(
          issue instanceof Error
            ? issue.message
            : 'Unable to complete the operation.',
        );
      }

    } finally {
      mutationLock.current = false;

      if (active.current) {
        setBusy(false);
      }
    }
  }

  async function openNotice(
    item: NoticeItem,
  ) {
    await run(async () => {
      const target =
        parseTarget(
          await call(
            'gr_engagement_destination',
            { p_id: item.id },
          ),
        );

      const path =
        target?.kind === 'article'
          ? target.image ?? item.image
          : item.image;

      let signedImage: string | null = null;

      if (path && IMAGE_PATH.test(path)) {
        const { data } =
          await client.storage
            .from('golden-rose-engagement')
            .createSignedUrl(path, 300);

        signedImage =
          data?.signedUrl ?? null;
      }

      await assertIdentity();

      requireAck(
        await call(
          'gr_engagement_customer',
          {
            action: 'read',
            input: { id: item.id },
          },
        ),
      );

      if (
        active.current &&
        !accessLost.current
      ) {
        setSelected({
          item: {
            ...item,
            is_read: true,
          },
          target,
          imageUrl: signedImage,
        });
      }
    });
  }

  function markAllRead() {
    void run(async () => {
      requireAck(
        await call(
          'gr_engagement_customer',
          {
            action: 'read.all',
            input: {},
          },
        ),
      );

      setNotice(
        'All available notifications marked as read.',
      );
    });
  }

  function updatePreference(
    key: PreferenceKey,
    value: boolean,
  ) {
    void run(async () => {
      requireAck(
        await call(
          'gr_engagement_customer',
          {
            action: 'preference.save',
            input: { key, value },
          },
        ),
      );

      setNotice(
        'Notification preferences saved.',
      );
    });
  }

  function changePage(
    next: number,
  ) {
    if (
      busy ||
      next < 0 ||
      next > MAX_OFFSET
    ) {
      return;
    }

    loadVersion.current += 1;

    setSelected(null);
    setFeed(null);
    setOffset(next);
  }

  if (blocked) {
    return (
      <section className={panel}>
        <h2 className="font-semibold">
          Sign in again
        </h2>

        <p className={muted}>
          Your account changed. Private notifications
          have been cleared from this screen.
        </p>

        <Link
          href="/account/login"
          className="grc-button grc-button--gold"
        >
          Sign in
        </Link>
      </section>
    );
  }

  const items =
    feed?.items.filter(item => {
      if (filter === 'all') return true;
      if (filter === 'unread') return !item.is_read;
      return item.kind === filter;
    }) ?? [];

  const destination =
    selected?.target
      ? targetLink(selected.target)
      : null;

  return (
    <div className="grid min-w-0 gap-5">

      {/* INBOX CONTROLS */}

      <section className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-3">

          <div className="flex items-center gap-3">
            <Bell size={25} />

            <div>
              <h2 className="text-lg font-semibold">
                Your updates
              </h2>

              <p className={muted}>
                {feed
                  ? `${feed.unread} unread notifications`
                  : 'Golden Rose customer inbox'}
              </p>
            </div>
          </div>

          <button
            type="button"
            className={button}
            disabled={busy || loading}
            onClick={() => {
              void load(true);
            }}
          >
            <RefreshCw size={17} />
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>

        </div>

        <div className="flex flex-wrap gap-2">

          <button
            type="button"
            className={button}
            disabled={busy}
            onClick={() =>
              setShowPreferences(value => !value)
            }
          >
            <Settings2 size={17} />

            {showPreferences
              ? 'Hide preferences'
              : 'Notification preferences'}
          </button>

          {!!feed?.unread && (
            <button
              type="button"
              className={button}
              disabled={busy}
              onClick={markAllRead}
            >
              <CheckCheck size={17} />
              Mark all as read
            </button>
          )}

        </div>
      </section>

      {/* PREFERENCES */}

      {showPreferences && preferences && (
        <section className={panel}>
          <h2 className="font-semibold">
            Choose your updates
          </h2>

          <p className={muted}>
            These preferences are shared with your
            Golden Rose mobile application.
            Your phone controls its own notification
            permission.
          </p>

          {preferenceLabels.map(([key, label]) => (
            <label
              key={key}
              className="flex min-h-12 items-center justify-between gap-4 border-b border-[var(--gr-theme-border)] pb-3 text-sm"
            >
              <span>{label}</span>

              <input
                type="checkbox"
                checked={preferences[key]}
                disabled={busy}
                onChange={event =>
                  updatePreference(
                    key,
                    event.currentTarget.checked,
                  )
                }
                className="size-5 accent-[var(--gr-theme-gold)]"
              />
            </label>
          ))}

          <p className={muted}>
            Mobile push preference:{' '}
            {preferences.push
              ? 'Enabled'
              : 'Disabled'}
            . To register a phone or change its device
            permission, open the Golden Rose mobile app.
          </p>
        </section>
      )}

      {!!error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}

      {!!notice && (
        <p role="status" className={muted}>
          {notice}
        </p>
      )}

      {/* NOTIFICATION DETAIL */}

      {selected ? (
        <article className={panel}>

          <button
            type="button"
            className={`${button} justify-self-start`}
            onClick={() => setSelected(null)}
          >
            <ArrowLeft size={17} />
            Back to notifications
          </button>

          {selected.imageUrl && (
            <Image
              src={selected.imageUrl}
              alt=""
              width={800}
              height={450}
              unoptimized
              className="max-h-96 w-full rounded-xl object-contain"
            />
          )}

          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--gr-theme-gold)]">
            {noticeLabel(selected.item.kind)}
          </p>

          <h2 className="break-words font-serif text-2xl">
            {selected.item.title}
          </h2>

          <p className={muted}>
            {displayDate(
              selected.item.published_at,
            )}
          </p>

          <p className="whitespace-pre-wrap break-words text-sm leading-7">
            {selected.item.body}
          </p>

          {destination && (
            <Link
              href={destination}
              className="grc-button grc-button--gold"
            >
              {selected.target?.kind === 'order'
                ? 'Open order and messages'
                : 'Explore related fragrances'}

              <ArrowRight size={17} />
            </Link>
          )}

          {selected.target?.kind === 'amara' && (
            <button
              type="button"
              className="grc-button grc-button--gold"
              onClick={showAmara}
            >
              <Sparkles size={18} />
              Talk to Amara
            </button>
          )}

          {selected.target?.kind === 'article' && (
            <section className="grid gap-4 border-t border-[var(--gr-theme-border)] pt-4">

              <h3 className="font-serif text-xl">
                {selected.target.title}
              </h3>

              <p className={muted}>
                {displayDate(
                  selected.target.publishedAt,
                )}
              </p>

              <p className="whitespace-pre-wrap break-words text-sm leading-7">
                {selected.target.body}
              </p>

              {selected.target.productSlug && (
                <Link
                  href={
                    '/account/shop?product=' +
                    encodeURIComponent(
                      selected.target.productSlug,
                    )
                  }
                  className="grc-button grc-button--gold"
                >
                  Explore the featured fragrance
                </Link>
              )}

            </section>
          )}

        </article>
      ) : (
        <>

          {/* FILTERS */}

          <nav
            aria-label="Notification filters"
            className="flex flex-wrap gap-2"
          >
            {filters.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={filter === id}
                onClick={() => setFilter(id)}
                className={
                  button +
                  (
                    filter === id
                      ? ' bg-[var(--gr-theme-surface-alt)] text-[var(--gr-theme-gold)]'
                      : ''
                  )
                }
              >
                {label}
              </button>
            ))}
          </nav>

          {!feed && !error && (
            <p role="status" className={muted}>
              Loading your latest updates…
            </p>
          )}

          {feed && items.length === 0 && (
            <section className={panel}>
              <Bell size={29} />

              <h2 className="font-semibold">
                No notifications on this page
              </h2>

              <p className={muted}>
                Order updates and Golden Rose
                announcements will appear here.
                You can change the filter or
                view another page.
              </p>
            </section>
          )}

          {items.map(item => (
            <article
              key={item.id}
              className={panel}
            >
              <div className="flex items-start gap-3">

                <div className="rounded-xl bg-[var(--gr-theme-surface-alt)] p-3">
                  {item.kind === 'orders'
                    ? <MessageCircle size={22} />
                    : item.kind === 'arrivals'
                      ? <Package size={22} />
                      : item.kind === 'amara'
                        ? <Sparkles size={22} />
                        : <Bell size={22} />}
                </div>

                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[var(--gr-theme-gold)]">
                    {noticeLabel(item.kind)}

                    {!item.is_read && ' · Unread'}
                  </p>

                  <h2 className="mt-1 break-words font-semibold">
                    {item.title}
                  </h2>

                  <p className={muted}>
                    {displayDate(item.published_at)}
                  </p>
                </div>

              </div>

              <p className="line-clamp-3 break-words text-sm leading-6">
                {item.body}
              </p>

              <button
                type="button"
                className={`${button} justify-self-start`}
                disabled={busy}
                onClick={() => {
                  void openNotice(item);
                }}
              >
                Open notification
                <ArrowRight size={16} />
              </button>
            </article>
          ))}

          {feed && (
            <nav
              aria-label="Notification pages"
              className="flex items-center justify-between gap-3"
            >
              <button
                type="button"
                className={button}
                disabled={offset === 0 || busy}
                onClick={() =>
                  changePage(offset - PAGE_SIZE)
                }
              >
                <ChevronLeft size={17} />
                Previous
              </button>

              <span className={muted}>
                Page {offset / PAGE_SIZE + 1}
              </span>

              <button
                type="button"
                className={button}
                disabled={
                  !feed.hasMore ||
                  offset >= MAX_OFFSET ||
                  busy
                }
                onClick={() =>
                  changePage(offset + PAGE_SIZE)
                }
              >
                Next
                <ChevronRight size={17} />
              </button>
            </nav>
          )}

        </>
      )}

      <p className={muted}>
        Notifications refresh automatically while
        this page is open. Your personal order
        information is available only through
        your authorized customer account.
      </p>

    </div>
  );
}