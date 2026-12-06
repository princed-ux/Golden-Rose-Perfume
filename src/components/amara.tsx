'use client';

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';

import Image from 'next/image';

import Link from 'next/link';

import { usePathname } from 'next/navigation';

import {
  X,
  Plus,
  History,
  ArrowLeft,
  ArrowRight,
  Send,
  MessageCircle,
  RotateCcw,
  Trash2,
} from 'lucide-react';

import type {
  SupabaseClient,
  User,
} from '@supabase/supabase-js';

import { createClient } from
  '@/src/lib/supabase/client';

import { getSupabaseConfig } from
  '@/src/lib/supabase/config';

import {
  useAmaraSession,
  formatAmaraPrice,
  type AmaraProduct,
} from '@/src/lib/customer/amara-session';

import {
  AMARA_TOPICS,
  isAmaraPage,
} from '@/src/lib/customer/amara';

import { discoverFragrances } from
  '@/app/amara-actions';

import './amara.css';

const PORTRAIT = '/amara-avatar.png';

const QUESTIONS = [
  'Hi',
  'Help me choose a perfume',
  'Find fragrances for work',
  'Between ₦10,000 and ₦20,000',
];

type HelpLink = {
  label: string;
  href: string;
  detail?: string;
};

type GuestExchange = {
  question: string;
  answer: string;
  links: readonly HelpLink[];
};

/* =====================================================
   PRODUCT AND ACCOUNT NAVIGATION
===================================================== */

function accountDestination(
  path: string,
  href: string,
) {
  const workspace =
    /^\/account\/(dashboard|shop|orders|wishlist|settings)(\/|$)/
      .test(path);

  if (!workspace) return href;

  if (href === '/shop') {
    return '/account/shop';
  }

  if (href.startsWith('/shop?')) {
    return '/account/shop' +
      href.slice('/shop'.length);
  }

  if (href.startsWith('/shop/')) {
    try {
      const slug = decodeURIComponent(
        href.slice('/shop/'.length),
      );

      return '/account/shop?product=' +
        encodeURIComponent(slug);

    } catch {
      return '/account/shop';
    }
  }

  if (href === '/cart') {
    return '/account/shop?view=bag';
  }

  if (href === '/checkout') {
    return '/account/shop?view=checkout';
  }

  if (href === '/account') {
    return '/account/dashboard';
  }

  return href;
}

function Avatar({
  size = 40,
}: {
  size?: number;
}) {
  return (
    <Image
      src={PORTRAIT}
      alt="Amara"
      width={size}
      height={size}
      className="gr-amara-avatar"
      unoptimized
    />
  );
}

function ProductCard({
  product,
  pathname,
  close,
}: {
  product: AmaraProduct;
  pathname: string;
  close: () => void;
}) {
  const [failed, setFailed] =
    useState(false);

  useEffect(() => {
    setFailed(false);
  }, [product.imageUrl]);

  return (
    <article className="gr-amara-product">
      <Link
        href={accountDestination(
          pathname,
          '/shop/' +
            encodeURIComponent(product.slug),
        )}
        onClick={close}
        className="gr-amara-product-photo"
      >
        {product.imageUrl && !failed ? (
          <Image
            src={product.imageUrl}
            alt={product.name}
            width={150}
            height={170}
            unoptimized
            onError={() => setFailed(true)}
          />
        ) : (
          <span>Image unavailable</span>
        )}
      </Link>

      <div className="gr-amara-product-info">
        <h3>{product.name}</h3>

        {product.priceMinor !== null && (
          <strong>
            From {formatAmaraPrice(
              product.priceMinor,
            )}
          </strong>
        )}

        <p>{product.reason}</p>

        <Link
          href={accountDestination(
            pathname,
            '/shop/' +
              encodeURIComponent(product.slug),
          )}
          onClick={close}
          className="gr-amara-primary"
        >
          View fragrance

          <ArrowRight size={15} />
        </Link>
      </div>
    </article>
  );
}

/* =====================================================
   AUTHENTICATED CUSTOMER CONVERSATION
===================================================== */

function CustomerConversation({
  client,
  userId,
  pathname,
  close,
}: {
  client: SupabaseClient;
  userId: string;
  pathname: string;
  close: () => void;
}) {
  const session = useAmaraSession(
    client,
    userId,

    getSupabaseConfig().publishableKey,
  );

  const [draft, setDraft] =
    useState('');

  const [showHistory, setShowHistory] =
    useState(false);

  const [sending, setSending] =
    useState(false);

  const [deleteId, setDeleteId] =
    useState<string | null>(null);

  const log = useRef<HTMLDivElement>(null);

  const mounted = useRef(true);

  const follow = useRef(true);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (log.current && follow.current) {
      log.current.scrollTop =
        log.current.scrollHeight;
    }
  }, [
    session.messages,
    sending,
    showHistory,
    session.active?.id,
  ]);

  async function send(
    text: string,
    retry = false,
  ) {
    if (
      !text.trim() ||
      !session.ready ||
      session.busy ||
      sending
    ) {
      return;
    }

    follow.current = true;

    setSending(true);

    if (!retry) setDraft('');

    try {
      const accepted = retry
        ? await session.retry()
        : await session.send(text);

      if (
        !accepted &&
        !retry &&
        mounted.current
      ) {
        setDraft(previous =>
          previous || text,
        );
      }
    } finally {
      if (mounted.current) {
        setSending(false);
      }
    }
  }

  function newChat() {
    if (session.busy) return;

    session.newConversation();

    setDraft('');
    setShowHistory(false);

    follow.current = true;
  }

  function sourceLink(source: string) {
    const url = new URL(source);

    return accountDestination(
      pathname,
      url.pathname,
    );
  }

  function sourceLabel(source: string) {
    if (source.endsWith('/shop')) {
      return 'Explore the collection';
    }

    if (source.endsWith('/contact')) {
      return 'Contact Golden Rose';
    }

    if (source.endsWith('/faq')) {
      return 'Help and FAQ';
    }

    return 'About Golden Rose';
  }

  return (
    <>
      <div className="gr-amara-toolbar">
        <button
          type="button"
          onClick={() => {
            setShowHistory(value => !value);

            if (!showHistory &&
                !session.busy) {
              void session.refreshHistory();
            }
          }}
        >
          {showHistory
            ? <ArrowLeft size={17} />
            : <History size={17} />}

          {showHistory
            ? 'Conversation'
            : 'History'}
        </button>

        <button
          type="button"
          disabled={
            session.busy ||
            !session.ready
          }
          onClick={newChat}
        >
          <Plus size={18} />

          New chat
        </button>
      </div>

      {showHistory ? (
        <div className="gr-amara-history-list">
          <section className="gr-amara-memory">
            <h3>Remembered preferences</h3>

            <p>
              {session.preferredStyle
                ? `Amara remembers that you prefer ${session.preferredStyle} fragrances.`
                : 'Your explicitly saved scent preferences will appear here.'}
            </p>

            {session.state.style &&
              !session.state.exclusion &&
              session.state.style !==
                session.preferredStyle && (
                <button
                  type="button"
                  disabled={session.busy}
                  onClick={() =>
                    void session.rememberPreference()
                  }
                >
                  Remember {session.state.style}
                </button>
              )}

            {session.preferredStyle && (
              <button
                type="button"
                disabled={session.busy}
                onClick={() =>
                  void session.forgetPreference()
                }
              >
                Forget saved preference
              </button>
            )}

            <small>
              Old conversations remain in History
              until individually deleted.
            </small>
          </section>

          <h3>Saved conversations</h3>

          {session.history.map(item => (
            <div
              key={item.id}
              className="gr-amara-history-item"
              data-active={
                session.active?.id === item.id
              }
            >
              <button
                type="button"
                disabled={session.busy}
                onClick={async () => {
                  await session.openConversation(
                    item.id,
                  );

                  follow.current = true;

                  setShowHistory(false);
                }}
                className="gr-amara-history-open"
              >
                <MessageCircle size={19} />

                <span>
                  <strong>{item.title}</strong>

                  <small>
                    {new Date(
                      item.updated_at,
                    ).toLocaleDateString('en-NG')}
                  </small>
                </span>
              </button>

              <button
                type="button"
                disabled={session.busy}
                aria-label={
                  deleteId === item.id
                    ? 'Confirm deletion'
                    : 'Delete conversation'
                }
                onClick={() => {
                  if (deleteId !== item.id) {
                    setDeleteId(item.id);
                    return;
                  }

                  setDeleteId(null);

                  void session.deleteConversation(
                    item.id,
                  );
                }}
              >
                {deleteId === item.id
                  ? 'Delete?'
                  : <Trash2 size={17} />}
              </button>
            </div>
          ))}

          {!session.history.length &&
            !session.loading && (
              <p>No saved conversations yet.</p>
            )}

          {session.hasMore && (
            <button
              type="button"
              disabled={session.busy}
              onClick={() =>
                void session.loadMore()
              }
            >
              Load older conversations
            </button>
          )}

          <button
            type="button"
            disabled={session.busy}
            onClick={() =>
              void session.refreshHistory()
            }
          >
            <RotateCcw size={15} />

            Refresh history
          </button>

          {session.error && (
            <p role="alert"
              className="gr-amara-error">
              {session.error}
            </p>
          )}
        </div>
      ) : (
        <>
          <div
            ref={log}
            className="gr-amara-conversation"
            role="log"
            aria-label="Amara conversation"
            aria-live="polite"
            tabIndex={0}
            onScroll={() => {
              if (!log.current) return;

              const remaining =
                log.current.scrollHeight -
                log.current.scrollTop -
                log.current.clientHeight;

              follow.current = remaining < 120;
            }}
          >
            {session.loading ? (
              <div className="gr-amara-welcome">
                <Avatar size={72} />

                <p>Restoring your conversations…</p>
              </div>
            ) : (
              <>
                {!session.messages.length && (
                  <div className="gr-amara-welcome">
                    <Avatar size={82} />

                    <h3>Find your signature scent</h3>

                    <p>
                      Hi! I’m Amara. Tell me about your
                      favourite scents, your budget or the
                      occasion you are shopping for.
                    </p>

                    {session.preferredStyle && (
                      <small>
                        I remember you enjoy{' '}
                        {session.preferredStyle} fragrances.
                      </small>
                    )}
                  </div>
                )}

                {session.messages.map(item =>
                  item.role === 'customer' ? (
                    <div
                      key={item.id}
                      className="gr-amara-user-message"
                    >
                      {item.text}
                    </div>
                  ) : (
                    <div
                      key={item.id}
                      className="gr-amara-assistant-message"
                    >
                      <Avatar size={34} />

                      <div className="gr-amara-message-body">
                        <div className="gr-amara-bubble">
                          <strong>Amara</strong>

                          <p>{item.text}</p>
                        </div>

                        {item.recommendations.map(
                          product => (
                            <ProductCard
                              key={product.id}
                              product={product}
                              pathname={pathname}
                              close={close}
                            />
                          ),
                        )}

                        {item.sources.map(source => (
                          <Link
                            key={source}
                            href={sourceLink(source)}
                            onClick={close}
                            className="gr-amara-source"
                          >
                            {sourceLabel(source)}

                            <ArrowRight size={14} />
                          </Link>
                        ))}
                      </div>
                    </div>
                  ),
                )}

                {sending && (
                  <div
                    className="gr-amara-assistant-message"
                    aria-label="Amara is preparing a response"
                  >
                    <Avatar size={34} />

                    <div className="gr-amara-typing">
                      <span />
                      <span />
                      <span />
                    </div>
                  </div>
                )}

                {session.error && !sending && (
                  <div
                    className="gr-amara-recovery"
                    role="alert"
                  >
                    <p>{session.error}</p>

                    {!session.ready && (
                      <button
                        type="button"
                        disabled={session.busy}
                        onClick={() =>
                          void session.refreshHistory()
                        }
                      >
                        Reload conversations
                      </button>
                    )}
                  </div>
                )}

                {session.retryQuestion &&
                  !session.busy && (
                    <button
                      type="button"
                      className="gr-amara-retry"
                      onClick={() =>
                        void send(
                          session.retryQuestion!,
                          true,
                        )
                      }
                    >
                      <RotateCcw size={15} />

                      Retry unanswered message
                    </button>
                  )}

                {!session.busy &&
                  !sending &&
                  session.ready &&
                  !session.retryQuestion && (
                    <div className="gr-amara-topics">
                      {QUESTIONS.map(question => (
                        <button
                          key={question}
                          type="button"
                          onClick={() =>
                            void send(question)
                          }
                        >
                          {question}
                        </button>
                      ))}
                    </div>
                  )}

                {session.memoryWarning && (
                  <small className="gr-amara-note">
                    {session.memoryWarning}
                  </small>
                )}
              </>
            )}
          </div>

          <form
            className="gr-amara-composer"
            onSubmit={event => {
              event.preventDefault();

              void send(draft);
            }}
          >
            <textarea
              aria-label="Message Amara"
              placeholder="Message Amara..."
              maxLength={500}
              rows={1}
              value={draft}
              disabled={
                session.busy ||
                !session.ready
              }
              onChange={event =>
                setDraft(event.target.value)
              }
              onKeyDown={event => {
                if (
                  event.key === 'Enter' &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();

                  void send(draft);
                }
              }}
            />

            <button
              type="submit"
              aria-label="Send message"
              disabled={
                !draft.trim() ||
                session.busy ||
                sending ||
                !session.ready
              }
            >
              <Send size={20} />
            </button>
          </form>

          <p className="gr-amara-disclaimer">
            Conversations and preferences are saved
            to your Golden Rose account.
          </p>
        </>
      )}
    </>
  );
}

/* =====================================================
   GUEST DISCOVERY
   Preserve the previous public shopping tools.
===================================================== */

function GuestConversation({
  pathname,
  close,
}: {
  pathname: string;
  close: () => void;
}) {
  const [query, setQuery] =
    useState('');

  const [pending, setPending] =
    useState(false);

  const [history, setHistory] =
    useState<GuestExchange[]>([]);

  const mounted = useRef(true);

  const lock = useRef(false);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  async function discover(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (lock.current) return;

    lock.current = true;

    const text = query.trim();

    setPending(true);

    try {
      const result =
        await discoverFragrances(text);

      if (!mounted.current) return;

      setHistory(items => [
        ...items,
        {
          question:
            text || 'Show me fragrances',

          answer: result.message,

          links: result.links,
        },
      ]);

      setQuery('');

    } catch {
      if (mounted.current) {
        setHistory(items => [
          ...items,
          {
            question: text,
            answer:
              'The collection could not be reached. Please try again.',
            links: [],
          },
        ]);
      }
    } finally {
      lock.current = false;

      if (mounted.current) {
        setPending(false);
      }
    }
  }

  return (
    <>
      <div className="gr-amara-conversation">
        <div className="gr-amara-welcome">
          <Avatar size={80} />

          <h3>Meet your fragrance consultant</h3>

          <p>
            Explore our collection or sign in for
            personal recommendations and permanent
            conversation history.
          </p>

          <Link
            href="/account/login"
            className="gr-amara-primary"
            onClick={close}
          >
            Sign in to Amara
          </Link>

          <Link
            href="/account/register"
            onClick={close}
          >
            Create an account
          </Link>
        </div>

        <div className="gr-amara-topics">
          {AMARA_TOPICS.map(topic => (
            <button
              key={topic.id}
              type="button"
              disabled={pending}
              onClick={() =>
                setHistory(items => [
                  ...items,
                  {
                    question: topic.title,
                    answer: topic.reply,
                    links: topic.links,
                  },
                ])
              }
            >
              {topic.title}
            </button>
          ))}
        </div>

        {history.map((item, index) => (
          <div
            key={index}
            className="gr-amara-guest-exchange"
          >
            <div className="gr-amara-user-message">
              {item.question}
            </div>

            <div className="gr-amara-bubble">
              <p>{item.answer}</p>

              {item.links.map(link => (
                <div key={link.href}>
                  <Link
                    href={accountDestination(
                      pathname,
                      link.href,
                    )}
                    onClick={close}
                  >
                    {link.label}
                  </Link>

                  {link.detail && (
                    <small>{link.detail}</small>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}

        {pending && (
          <div
            className="gr-amara-typing"
            aria-label="Checking the collection"
          >
            <span />
            <span />
            <span />
          </div>
        )}
      </div>

      <form
        className="gr-amara-composer"
        onSubmit={discover}
      >
        <textarea
          aria-label="Search the collection"
          placeholder="Find a fragrance..."
          rows={1}
          maxLength={80}
          value={query}
          onChange={event =>
            setQuery(event.target.value)
          }
        />

        <button
          type="submit"
          disabled={pending}
          aria-label="Search fragrances"
        >
          <Send size={19} />
        </button>
      </form>
    </>
  );
}

/* =====================================================
   AUTHENTICATED DRAWER
===================================================== */

function AmaraDrawer({
  pathname,
  supportHref,
}: {
  pathname: string;
  supportHref: string | null;
}) {
  const dialog =
    useRef<HTMLDialogElement>(null);

  const [client] = useState(
    () => createClient(),
  );

  const [user, setUser] =
    useState<User | null>(null);

  const [ready, setReady] =
    useState(false);

  const [open, setOpen] =
    useState(false);

  useEffect(() => {
    let mounted = true;

    let revision = 0;

    const initialRevision = revision;

    void client.auth.getSession()
      .then(result => {
        if (
          mounted &&
          revision === initialRevision
        ) {
          setUser(
            result.data.session?.user ?? null,
          );

          setReady(true);
        }
      })
      .catch(() => {
        if (mounted) setReady(true);
      });

    const subscription =
      client.auth.onAuthStateChange(
        (_event, session) => {
          revision++;

          if (mounted) {
            setUser(session?.user ?? null);

            setReady(true);
          }
        },
      );

    return () => {
      mounted = false;

      subscription.data.subscription
        .unsubscribe();
    };
  }, [client]);

  function close() {
    dialog.current?.close();

    setOpen(false);
  }

  const verified = Boolean(
    user?.email_confirmed_at &&
    !user?.is_anonymous,
  );

  return (
    <>
      <button
        type="button"
        className="gr-amara-launcher"
        aria-haspopup="dialog"
        onClick={() => {
          dialog.current?.showModal();

          setOpen(true);
        }}
      >
        <Avatar size={38} />

        <span>Ask Amara</span>
      </button>

      <dialog
        ref={dialog}
        className="gr-amara-drawer"
        aria-labelledby="amara-title"
        onClose={() => setOpen(false)}
      >
        <header className="gr-amara-header">
          <Avatar size={51} />

          <div className="gr-amara-identity">
            <h2 id="amara-title">Amara</h2>

            <p>Your fragrance consultant</p>
          </div>

          <button
            type="button"
            aria-label="Close Amara"
            onClick={close}
            className="gr-amara-icon-button"
          >
            <X size={23} />
          </button>
        </header>

        {open && (
          !ready ? (
            <div className="gr-amara-welcome">
              <Avatar size={75} />

              <p>Preparing Amara…</p>
            </div>
          ) : user && verified ? (
            <CustomerConversation
              key={user.id}
              client={client}
              userId={user.id}
              pathname={pathname}
              close={close}
            />
          ) : (
            <GuestConversation
              pathname={pathname}
              close={close}
            />
          )
        )}

        {supportHref && (
          <a
            className="gr-amara-support"
            href={supportHref}
            target="_blank"
            rel="noopener noreferrer"
          >
            Contact the Golden Rose team
          </a>
        )}
      </dialog>
    </>
  );
}

export function Amara({
  supportHref,
}: {
  supportHref: string | null;
}) {
  const pathname = usePathname() ?? '';

  // Never mount the public concierge inside
  // the private employee or owner workspace.

  if (!isAmaraPage(pathname)) {
    return null;
  }

  return (
    <AmaraDrawer
      pathname={pathname}
      supportHref={supportHref}
    />
  );
}