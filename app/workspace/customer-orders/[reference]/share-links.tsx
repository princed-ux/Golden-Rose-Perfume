
'use client';

import {
  useRef,
  useState,
} from 'react';

import {
  Check,
  Copy,
  ExternalLink,
  Link2,
  MessageCircle,
  ShieldCheck,
} from 'lucide-react';

/* =========================================================
   GOLDEN ROSE — SECURE ORDER SHARING
========================================================= */

interface ShareLinksProps {
  ownerUrl: string | null;
  customerUrl: string | null;
  customerMessage: string | null;
  whatsappUrl: string | null;
  reference: string;
  expiresAt: string | null;
}

const field =
  'min-h-11 w-full min-w-0 rounded-lg border border-gr-border bg-gr-surface-alt px-3 py-2 text-sm text-gr-text';

const button =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-gr-border bg-gr-surface-alt px-4 py-2 text-sm font-medium text-gr-text transition-opacity hover:opacity-80';

const card =
  'grid min-w-0 gap-3 rounded-xl border border-gr-border p-4';

/* =========================================================
   INDIVIDUAL COPYABLE LINK
========================================================= */

function CopyableValue({
  label,
  value,
  multiline = false,
}: {
  label: string;
  value: string;
  multiline?: boolean;
}) {
  const inputRef =
    useRef<HTMLInputElement>(null);

  const textareaRef =
    useRef<HTMLTextAreaElement>(null);

  const [status, setStatus] =
    useState<
      'idle' |
      'copied' |
      'selected'
    >('idle');

  async function copy() {
    try {
      if (!navigator.clipboard) {
        throw new Error(
          'Clipboard unavailable.',
        );
      }

      await navigator.clipboard.writeText(
        value,
      );

      setStatus('copied');

    } catch {
      const target =
        multiline
          ? textareaRef.current
          : inputRef.current;

      target?.focus();
      target?.select();

      setStatus('selected');
    }
  }

  return (
    <div className="grid min-w-0 gap-2">
      <label className="grid min-w-0 gap-2 text-sm font-medium">
        {label}

        {multiline ? (
          <textarea
            ref={textareaRef}
            readOnly
            value={value}
            rows={7}
            spellCheck={false}
            className={`${field} resize-y`}
            onFocus={() =>
              setStatus('idle')
            }
          />
        ) : (
          <input
            ref={inputRef}
            readOnly
            value={value}
            type="text"
            spellCheck={false}
            className={field}
            onFocus={() =>
              setStatus('idle')
            }
          />
        )}
      </label>

      <button
        type="button"
        onClick={() => {
          void copy();
        }}
        className={button}
      >
        {status === 'copied' ? (
          <>
            <Check size={17} />
            Copied successfully
          </>
        ) : (
          <>
            <Copy size={17} />
            Copy {multiline ? 'message' : 'link'}
          </>
        )}
      </button>

      {status === 'selected' && (
        <p
          role="status"
          className="text-xs leading-5 text-gr-muted"
        >
          The text has been selected.
          Use your device's Copy command.
        </p>
      )}

      {status === 'copied' && (
        <p
          role="status"
          className="text-xs text-gr-muted"
        >
          Ready to paste into WhatsApp.
        </p>
      )}
    </div>
  );
}

/* =========================================================
   ORDER MANAGEMENT AND CUSTOMER SHARING
========================================================= */

export default function ShareLinks({
  ownerUrl,
  customerUrl,
  customerMessage,
  whatsappUrl,
  reference,
  expiresAt,
}: ShareLinksProps) {
  const expiry =
    expiresAt &&
    Number.isFinite(Date.parse(expiresAt))
      ? new Intl.DateTimeFormat(
          'en-NG',
          {
            dateStyle: 'medium',
            timeStyle: 'short',
            timeZone: 'Africa/Lagos',
          },
        ).format(new Date(expiresAt))
      : null;

  return (
    <section className="grid min-w-0 gap-4">
      <header className="flex items-center gap-3">
        <Link2 size={22} />

        <div>
          <h2 className="font-semibold">
            Share order
          </h2>

          <p className="text-xs text-gr-muted">
            {reference}
          </p>
        </div>
      </header>

      {/* PRIVATE OWNER MANAGEMENT LINK */}

      <div className={card}>
        <div className="flex items-center gap-2">
          <ShieldCheck size={19} />

          <h3 className="font-semibold">
            Owner management link
          </h3>
        </div>

        <p className="text-sm leading-6 text-gr-muted">
          Forward this link to another authorized
          business owner to review the original
          request, update available products and
          manage payment.
        </p>

        {ownerUrl ? (
          <CopyableValue
            label="Management link"
            value={ownerUrl}
          />
        ) : (
          <p
            role="alert"
            className="text-sm text-gr-muted"
          >
            The official website address
            could not be verified.
          </p>
        )}

        <p className="text-xs leading-5 text-gr-muted">
          Opening this link does not bypass
          staff authentication or owner permissions.
        </p>
      </div>

      {/* PRIVATE CUSTOMER SUMMARY LINK */}

      <div className={card}>
        <h3 className="font-semibold">
          Customer order link
        </h3>

        {customerUrl ? (
          <>
            <p className="text-sm leading-6 text-gr-muted">
              Send the reviewed order to your
              customer. It contains the approved
              products, prices and payment status
              without exposing business management
              controls.
            </p>

            <CopyableValue
              label="Customer summary link"
              value={customerUrl}
            />

            {expiry && (
              <p className="text-xs text-gr-muted">
                Link expires: {expiry} WAT
              </p>
            )}

            <a
              href={customerUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={button}
            >
              <ExternalLink size={17} />

              Preview customer order
            </a>

            {whatsappUrl && (
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#176747] px-4 py-3 text-sm font-semibold text-white"
              >
                <MessageCircle size={19} />

                Send to customer on WhatsApp
              </a>
            )}

            {customerMessage && (
              <details className="rounded-lg border border-gr-border p-3">
                <summary className="cursor-pointer text-sm font-medium">
                  View prepared WhatsApp message
                </summary>

                <div className="mt-3">
                  <CopyableValue
                    label="Customer message"
                    value={customerMessage}
                    multiline
                  />
                </div>
              </details>
            )}

            <p className="text-xs leading-5 text-gr-muted">
              Share the customer link only with
              the intended recipient. Reviewing
              the order again replaces the previous
              customer link.
            </p>
          </>
        ) : (
          <p className="text-sm leading-6 text-gr-muted">
            No active customer link is available.
            Review the products and save the approved
            quantities first. Cancelled orders and
            expired links cannot be shared here.
          </p>
        )}
      </div>
    </section>
  );
}
