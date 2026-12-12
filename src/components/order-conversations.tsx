'use client';

import {
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

import {
  ArrowLeft,
  Banknote,
  CheckCircle2,
  Download,
  FileImage,
  MessageCircle,
  RefreshCw,
  Send,
  Sparkles,
} from 'lucide-react';

import {
  acceptsEvidence,
  automatedOrderText,
  conversationDate,
  conversationMoney,
  parseAmount,
  parseInbox,
  receiptImage,
  RECEIPT_LIMIT,
  stageLabels,
  todayLagos,
  type ConversationRequest,
  type ConversationRole,
  type InboxItem,
  type ReceiptImage,
} from '../domain/order-conversation';

import {
  useOrderConversation,
} from '../domain/use-order-conversation';

import './order-conversations.css';

function subscribeVisibility(
  callback: () => void,
) {
  document.addEventListener(
    'visibilitychange',
    callback,
  );

  return () =>
    document.removeEventListener(
      'visibilitychange',
      callback,
    );
}

function pageVisible() {
  return (
    document.visibilityState ===
    'visible'
  );
}

function serverVisible() {
  return true;
}

function useVisiblePage() {
  return useSyncExternalStore(
    subscribeVisibility,
    pageVisible,
    serverVisible,
  );
}

function errorText(
  error: unknown,
) {
  return error instanceof Error
    ? error.message
    : 'The operation could not be completed.';
}

const evidenceLabels = {
  submitted: 'Awaiting evidence review',
  reviewed: 'Evidence reviewed',
  clarification: 'Clarification requested',
};

/* =====================================================
   PRIVATE RECEIPT FILE HANDLING
===================================================== */

async function readImage(
  file: File,
): Promise<ReceiptImage> {
  if (
    !['image/jpeg', 'image/png'].includes(
      file.type,
    ) ||
    file.size > RECEIPT_LIMIT ||
    file.size < 8
  ) {
    throw new Error(
      'Select a JPEG or PNG receipt of up to 1 MB.',
    );
  }

  const bytes =
    new Uint8Array(
      await file.arrayBuffer(),
    );

  let binary = '';

  for (
    let offset = 0;
    offset < bytes.length;
    offset += 8192
  ) {
    binary += String.fromCharCode(
      ...bytes.subarray(
        offset,
        offset + 8192,
      ),
    );
  }

  const image =
    receiptImage(btoa(binary));

  if (image.mime !== file.type) {
    throw new Error(
      'The receipt file format does not match its contents.',
    );
  }

  return image;
}

function downloadImage(
  image: ReceiptImage,
  reference: string,
) {
  const bytes =
    Uint8Array.from(
      atob(image.base64),
      character =>
        character.charCodeAt(0),
    );

  const blob = new Blob(
    [bytes],
    { type: image.mime },
  );

  const url =
    URL.createObjectURL(blob);

  const anchor =
    document.createElement('a');

  anchor.href = url;

  anchor.download =
    `${reference}-payment-evidence.${
      image.mime === 'image/png'
        ? 'png'
        : 'jpg'
    }`;

  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  setTimeout(
    () => URL.revokeObjectURL(url),
    1000,
  );
}

/* =====================================================
   INDIVIDUAL CONVERSATION
===================================================== */

type ConversationProps = {
  reference: string;
  role: ConversationRole;
  request: ConversationRequest;
  enabled?: boolean;
  orderLink?: ReactNode;
  onOrderDetails?: () => void;
};

export function OrderConversation({
  reference,
  role,
  request,
  enabled = true,
  orderLink,
  onOrderDetails,
}: ConversationProps) {
  const visible = useVisiblePage();

  const chat = useOrderConversation(
    request,
    reference,
    role,
    enabled && visible,
  );

  const [mode, setMode] =
    useState<'message' | 'evidence'>(
      'message',
    );

  const [body, setBody] =
    useState('');

  const [paymentReference, setPaymentReference] =
    useState('');

  const [amount, setAmount] =
    useState('');

  const [transferDate, setTransferDate] =
    useState(todayLagos);

  const [photo, setPhoto] =
    useState<ReceiptImage | null>(null);

  const [picking, setPicking] =
    useState(false);

  const [notice, setNotice] =
    useState('');

  const [formError, setFormError] =
    useState('');

  const thread = chat.thread;

  const evidenceAllowed =
    role === 'customer' &&
    acceptsEvidence(thread);

  const disabled =
    chat.busy ||
    picking ||
    Boolean(chat.pending) ||
    !thread;

  function resetForm() {
    setBody('');
    setPaymentReference('');
    setAmount('');
    setTransferDate(todayLagos());
    setPhoto(null);
    setMode('message');
  }

  async function selectPhoto(
    file: File | undefined,
  ) {
    if (!file || disabled) return;

    setPicking(true);
    setFormError('');

    try {
      setPhoto(
        await readImage(file),
      );
    } catch (error) {
      setFormError(
        errorText(error),
      );
    } finally {
      setPicking(false);
    }
  }

  async function submit() {
    if (disabled || !thread) return;

    setFormError('');
    setNotice('');

    try {
      if (mode === 'evidence') {
        if (!evidenceAllowed) {
          throw new Error(
            'An issued invoice with an outstanding balance is required.',
          );
        }

        const referenceText =
          paymentReference.trim();

        const amountMinor =
          parseAmount(amount);

        if (
          referenceText.length < 3 ||
          referenceText.length > 100
        ) {
          throw new Error(
            'Enter the actual bank transfer reference.',
          );
        }

        if (
          amountMinor >
          (thread.balanceMinor ?? 0)
        ) {
          throw new Error(
            'The amount exceeds the current invoice balance.',
          );
        }

        if (
          !/^\d{4}-\d{2}-\d{2}$/.test(
            transferDate,
          ) ||
          transferDate > todayLagos()
        ) {
          throw new Error(
            'Enter the actual transfer date.',
          );
        }

        const confirmed =
          await chat.submit(
            'evidence',
            crypto.randomUUID(),
            {
              body:
                body.trim() ||
                'Bank transfer evidence submitted.',

              paymentReference:
                referenceText,

              amountMinor,
              transferDate,

              ...(photo
                ? {
                    receiptMime:
                      photo.mime,

                    receiptBase64:
                      photo.base64,
                  }
                : {}),
            },
          );

        if (confirmed) {
          resetForm();

          setNotice(
            'Payment evidence submitted. Your invoice remains unpaid until the store verifies the actual transfer.',
          );
        }

      } else {
        const message =
          body.trim();

        if (
          !message ||
          message.length > 1500
        ) {
          throw new Error(
            'Enter a message of up to 1,500 characters.',
          );
        }

        const confirmed =
          await chat.submit(
            'send',
            crypto.randomUUID(),
            { body: message },
          );

        if (confirmed) {
          resetForm();

          setNotice(
            'Message sent.',
          );
        }
      }
    } catch (error) {
      setFormError(
        errorText(error),
      );
    }
  }

  async function retrySubmission() {
    const action =
      chat.pending?.action;

    if (await chat.retry()) {
      resetForm();

      setNotice(
        action === 'evidence'
          ? 'Payment evidence submitted for review.'
          : 'Message sent.',
      );
    }
  }

  async function openReceipt(
    id: string,
  ) {
    const image =
      await chat.readReceipt(id);

    if (image) {
      downloadImage(
        image,
        reference,
      );
    }
  }

  return (
    <section className="gr-msg-panel">

      <header className="gr-msg-header">
        <div className="gr-msg-heading">
          <MessageCircle
            size={25}
            aria-hidden="true"
          />

          <div>
            <h2>
              {role === 'customer'
                ? 'Golden Rose Messages'
                : 'Customer conversation'}
            </h2>

            <p className="gr-msg-muted">
              {reference}
            </p>
          </div>
        </div>

        <button
          type="button"
          className="gr-msg-button"
          disabled={chat.busy}
          onClick={() => {
            void chat.refresh();
          }}
        >
          <RefreshCw size={16} />
          Refresh
        </button>
      </header>

      {orderLink}

      {chat.loadError && (
        <p
          role="alert"
          className="gr-msg-error"
        >
          {chat.loadError}
        </p>
      )}

      {!thread && !chat.loadError && (
        <p role="status">
          Loading conversation…
        </p>
      )}

      {thread && (
        <>
          {/* VERIFIED AUTOMATIC ORDER UPDATE */}

          <div className="gr-msg-automatic">

            <div className="gr-msg-heading">
              <Sparkles size={20} />

              <strong>
                Automatic order assistant
              </strong>
            </div>

            <strong>
              {stageLabels[thread.stage]}
            </strong>

            <p>
              {automatedOrderText(thread)}
            </p>

            {thread.balanceMinor !== null && (
              <div className="gr-msg-between">
                <span>
                  Outstanding invoice balance
                </span>

                <strong>
                  {conversationMoney(
                    thread.balanceMinor,
                  )}
                </strong>
              </div>
            )}

            {onOrderDetails && (
              <button
                type="button"
                className="gr-msg-button"
                onClick={onOrderDetails}
              >
                <Banknote size={17} />
                Order details and payment
              </button>
            )}

            <details>
              <summary>
                Recorded order activity
              </summary>

              <ol className="gr-msg-events">
                {thread.events.map(event => (
                  <li
                    key={`${event.stage}:${event.at}`}
                  >
                    <strong>
                      {stageLabels[event.stage]}
                    </strong>

                    <span className="gr-msg-muted">
                      {conversationDate(event.at)}
                    </span>
                  </li>
                ))}
              </ol>
            </details>

          </div>

          {/* PERSISTENT CUSTOMER CONVERSATION */}

          <div
            className="gr-msg-history"
            aria-label="Conversation messages"
          >
            {chat.hasOlder && (
              <button
                type="button"
                className="gr-msg-button"
                disabled={chat.busy}
                onClick={() => {
                  void chat.loadOlder();
                }}
              >
                Load earlier messages
              </button>
            )}

            {chat.messages.length === 0 && (
              <p className="gr-msg-muted">
                No messages yet. Ask a question or
                request assistance with this order.
              </p>
            )}

            {chat.messages.map(message => (
              <article
                key={message.id}
                className={
                  'gr-msg-bubble ' +
                  (
                    message.sender === role
                      ? 'gr-msg-bubble--own'
                      : 'gr-msg-bubble--received'
                  )
                }
              >
                <div className="gr-msg-between">

                  <strong>
                    {message.sender === role
                      ? 'You'
                      : message.sender === 'owner'
                        ? 'Golden Rose'
                        : 'Customer'}
                  </strong>

                  <small className="gr-msg-muted">
                    {conversationDate(
                      message.created_at,
                    )}
                  </small>

                </div>

                <p className="gr-msg-body">
                  {message.body}
                </p>

                {message.kind ===
                  'payment_evidence' && (
                    <div className="gr-msg-evidence">

                      <strong className="gr-msg-heading">
                        <Banknote size={18} />

                        Payment evidence
                      </strong>

                      <dl>

                        <dt>Transfer reference</dt>
                        <dd>
                          {message.payment_reference}
                        </dd>

                        <dt>Submitted amount</dt>
                        <dd>
                          {conversationMoney(
                            message.amount_minor!,
                          )}
                        </dd>

                        <dt>Transfer date</dt>
                        <dd>
                          {message.transfer_date}
                        </dd>

                        <dt>Review status</dt>
                        <dd>
                          {
                            evidenceLabels[
                              message.evidence_state!
                            ]
                          }
                        </dd>

                      </dl>

                      {message.has_receipt && (
                        <button
                          type="button"
                          className="gr-msg-button"
                          disabled={chat.busy}
                          onClick={() => {
                            void openReceipt(
                              message.id,
                            );
                          }}
                        >
                          <Download size={16} />
                          Open receipt image
                        </button>
                      )}

                      <p className="gr-msg-muted">
                        Evidence review is not payment
                        verification. Check the actual
                        bank transfer before recording
                        a payment.
                      </p>

                      {role === 'owner' &&
                        message.evidence_state && (
                          <div className="gr-msg-actions">

                            {message.evidence_state !==
                              'reviewed' && (
                                <button
                                  type="button"
                                  className="gr-msg-button gr-msg-button--primary"
                                  disabled={
                                    chat.busy ||
                                    Boolean(chat.pending)
                                  }
                                  onClick={() => {
                                    void chat.review(
                                      message.id,
                                      message.evidence_state!,
                                      'reviewed',
                                    );
                                  }}
                                >
                                  <CheckCircle2 size={16} />
                                  Mark evidence reviewed
                                </button>
                              )}

                            {message.evidence_state !==
                              'clarification' && (
                                <button
                                  type="button"
                                  className="gr-msg-button"
                                  disabled={
                                    chat.busy ||
                                    Boolean(chat.pending)
                                  }
                                  onClick={() => {
                                    void chat.review(
                                      message.id,
                                      message.evidence_state!,
                                      'clarification',
                                    );
                                  }}
                                >
                                  Request clarification
                                </button>
                              )}

                          </div>
                        )}

                    </div>
                  )}

                {message.sender === role && (
                  <small className="gr-msg-muted">
                    {message.read_at
                      ? 'Read'
                      : 'Sent'}
                  </small>
                )}

              </article>
            ))}
          </div>

          {/* MESSAGE AND PAYMENT EVIDENCE COMPOSER */}

          <form
            className="gr-msg-composer"
            onSubmit={event => {
              event.preventDefault();
              void submit();
            }}
          >

            {role === 'customer' &&
              evidenceAllowed && (
                <div className="gr-msg-actions">

                  <button
                    type="button"
                    className={
                      'gr-msg-button ' +
                      (mode === 'message'
                        ? 'gr-msg-button--primary'
                        : '')
                    }
                    disabled={disabled}
                    onClick={() =>
                      setMode('message')
                    }
                  >
                    <MessageCircle size={17} />
                    Message
                  </button>

                  <button
                    type="button"
                    className={
                      'gr-msg-button ' +
                      (mode === 'evidence'
                        ? 'gr-msg-button--primary'
                        : '')
                    }
                    disabled={disabled}
                    onClick={() =>
                      setMode('evidence')
                    }
                  >
                    <Banknote size={17} />
                    Submit payment evidence
                  </button>

                </div>
              )}

            {mode === 'evidence' && (
              <fieldset
                className="gr-msg-fields"
                disabled={disabled}
              >

                <legend>
                  Bank transfer information
                </legend>

                <label>
                  Transfer reference

                  <input
                    value={paymentReference}
                    maxLength={100}
                    required
                    onChange={event =>
                      setPaymentReference(
                        event.target.value,
                      )
                    }
                  />
                </label>

                <label>
                  Amount transferred (NGN)

                  <input
                    value={amount}
                    inputMode="decimal"
                    required
                    placeholder="0.00"
                    onChange={event =>
                      setAmount(
                        event.target.value,
                      )
                    }
                  />
                </label>

                <label>
                  Transfer date

                  <input
                    type="date"
                    value={transferDate}
                    max={todayLagos()}
                    required
                    onChange={event =>
                      setTransferDate(
                        event.target.value,
                      )
                    }
                  />
                </label>

                <label>
                  Receipt image (optional)

                  <input
                    type="file"
                    accept="image/jpeg,image/png"
                    onChange={event => {
                      void selectPhoto(
                        event.target.files?.[0],
                      );

                      event.target.value = '';
                    }}
                  />
                </label>

                <p className="gr-msg-muted">
                  JPEG or PNG, maximum 1 MB.
                  Do not upload passwords, PINs or OTPs.
                </p>

                {photo && (
                  <div className="gr-msg-actions">
                    <span className="gr-msg-heading">
                      <FileImage size={16} />
                      Receipt selected
                    </span>

                    <button
                      type="button"
                      className="gr-msg-button"
                      onClick={() =>
                        setPhoto(null)
                      }
                    >
                      Remove
                    </button>
                  </div>
                )}

              </fieldset>
            )}

            <label>
              {mode === 'evidence'
                ? 'Additional payment notes'
                : 'Your message'}

              <textarea
                value={body}
                maxLength={1500}
                rows={4}
                disabled={disabled}
                required={mode === 'message'}
                placeholder={
                  mode === 'evidence'
                    ? 'Add information about your transfer…'
                    : 'Write a message…'
                }
                onChange={event =>
                  setBody(
                    event.target.value,
                  )
                }
              />
            </label>

            <div className="gr-msg-between">
              <small className="gr-msg-muted">
                {body.length}/1500
              </small>

              <button
                type="submit"
                disabled={
                  disabled ||
                  (
                    mode === 'evidence' &&
                    !evidenceAllowed
                  )
                }
                className="gr-msg-button gr-msg-button--primary"
              >
                <Send size={17} />

                {chat.busy
                  ? 'Processing…'
                  : mode === 'evidence'
                    ? 'Submit evidence'
                    : 'Send message'}
              </button>
            </div>

          </form>

        </>
      )}

      {chat.pending && (
        <div className="gr-msg-automatic">
          <strong>
            Submission awaiting confirmation
          </strong>

          <p>
            Retry this same submission instead of
            creating another message or payment record.
          </p>

          <button
            type="button"
            className="gr-msg-button gr-msg-button--primary"
            disabled={chat.busy}
            onClick={() => {
              void retrySubmission();
            }}
          >
            Retry same submission
          </button>
        </div>
      )}

      {(formError || chat.operationError) && (
        <p
          className="gr-msg-error"
          role="alert"
        >
          {formError || chat.operationError}
        </p>
      )}

      {notice && (
        <p
          className="gr-msg-notice"
          role="status"
        >
          {notice}
        </p>
      )}

      <p className="gr-msg-muted">
        Messages refresh automatically while this
        conversation is open. Routine order updates
        are automated; human replies come from
        Golden Rose.
      </p>

    </section>
  );
}

/* =====================================================
   OWNER CONVERSATION INBOX
===================================================== */

export function OrderConversationInbox({
  request,
  enabled = true,
  renderOrderLink,
}: {
  request: ConversationRequest;
  enabled?: boolean;
  renderOrderLink?: (
    reference: string,
  ) => ReactNode;
}) {
  const visible = useVisiblePage();

  const [items, setItems] =
    useState<InboxItem[]>([]);

  const [selected, setSelected] =
    useState<string | null>(null);

  const [offset, setOffset] =
    useState(0);

  const [hasMore, setHasMore] =
    useState(false);

  const [loaded, setLoaded] =
    useState(false);

  const [error, setError] =
    useState('');

  const [revision, setRevision] =
    useState(0);

  useEffect(() => {
    if (!enabled || !visible) return;

    let active = true;
    let running = false;

    async function load() {
      if (running) return;

      running = true;

      try {
        const result = parseInbox(
          await request(
            'list',
            null,
            { offset },
          ),
        );

        if (!active) return;

        setItems(result.items);
        setHasMore(result.hasMore);
        setLoaded(true);
        setError('');

      } catch (issue) {
        if (!active) return;

        setItems([]);
        setHasMore(false);

        setError(
          errorText(issue),
        );

        setLoaded(true);

      } finally {
        running = false;
      }
    }

    void load();

    const interval = setInterval(
      () => {
        void load();
      },
      10000,
    );

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [
    request,
    offset,
    revision,
    enabled,
    visible,
  ]);

  return (
    <div className="gr-msg-workspace">

      <header className="gr-msg-panel">

        <div className="gr-msg-between">
          <div>
            <h1>Customer Messages</h1>

            <p className="gr-msg-muted">
              Manage customer conversations, delivery
              exceptions and payment evidence from
              one workspace.
            </p>
          </div>

          <button
            type="button"
            className="gr-msg-button"
            onClick={() =>
              setRevision(value => value + 1)
            }
          >
            <RefreshCw size={17} />
            Refresh inbox
          </button>
        </div>

        <p className="gr-msg-muted">
          Conversations requiring attention appear
          first. Reviewing evidence does not settle
          an invoice.
        </p>

      </header>

      <div className="gr-msg-inbox">

        <aside className="gr-msg-panel gr-msg-list">

          <h2>Conversations</h2>

          {error && (
            <p
              role="alert"
              className="gr-msg-error"
            >
              {error}
            </p>
          )}

          {!loaded && !error && (
            <p role="status">
              Loading customer messages…
            </p>
          )}

          {loaded &&
            !error &&
            items.length === 0 && (
              <p className="gr-msg-muted">
                No registered customer conversations
                are available on this page.
              </p>
            )}

          {items.map(item => (
            <button
              type="button"
              key={item.reference}
              className={
                'gr-msg-customer ' +
                (
                  selected === item.reference
                    ? 'gr-msg-customer--active'
                    : ''
                )
              }
              aria-pressed={
                selected === item.reference
              }
              onClick={() =>
                setSelected(item.reference)
              }
            >
              <strong>
                {item.customer_name}
              </strong>

              <span>
                {item.reference}
              </span>

              <small className="gr-msg-muted">
                {conversationDate(
                  item.last_activity,
                )}
              </small>

              {item.unread > 0 && (
                <span className="gr-msg-attention">
                  {item.unread} unread
                </span>
              )}

              {item.pending_evidence > 0 && (
                <span className="gr-msg-attention">
                  {item.pending_evidence} payment
                  evidence awaiting review
                </span>
              )}

              {item.needs_help && (
                <span className="gr-msg-attention">
                  Delivery assistance requested
                </span>
              )}

            </button>
          ))}

          <div className="gr-msg-actions">

            <button
              type="button"
              className="gr-msg-button"
              disabled={offset === 0}
              onClick={() =>
                setOffset(value =>
                  Math.max(0, value - 20),
                )
              }
            >
              Previous
            </button>

            <button
              type="button"
              className="gr-msg-button"
              disabled={!hasMore}
              onClick={() =>
                setOffset(value => value + 20)
              }
            >
              Next
            </button>

          </div>

        </aside>

        <main className="gr-msg-main">

          {selected ? (
            <>
              <button
                type="button"
                className="gr-msg-button"
                onClick={() =>
                  setSelected(null)
                }
              >
                <ArrowLeft size={17} />
                Close conversation
              </button>

              <OrderConversation
                key={selected}
                reference={selected}
                request={request}
                role="owner"
                enabled={enabled && visible}
                orderLink={
                  renderOrderLink?.(selected)
                }
              />
            </>
          ) : (
            <div className="gr-msg-panel gr-msg-empty">

              <MessageCircle size={38} />

              <h2>
                Select a customer conversation
              </h2>

              <p className="gr-msg-muted">
                Open a conversation to view messages,
                retrieve transfer evidence and reply
                directly to the customer.
              </p>

            </div>
          )}

        </main>

      </div>

    </div>
  );
}