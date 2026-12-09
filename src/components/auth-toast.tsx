
'use client';

import {
  useEffect,
  useMemo,
  useState,
} from 'react';

import { useSearchParams } from 'next/navigation';

import {
  AlertCircle,
  CheckCircle2,
  Info,
  X,
} from 'lucide-react';

import './auth-toast.css';

export interface AuthToastResult {
  message: string;
  error?: boolean;
  status?: 'idle' | 'error' | 'success';
}

type NoticeKind =
  'error' | 'success' | 'info';

function noticeKind(
  result: AuthToastResult,
): NoticeKind {
  if (result.error || result.status === 'error') {
    return 'error';
  }

  if (
    result.status === 'success' ||
    (
      result.status !== 'idle' &&
      result.error === false
    )
  ) {
    return 'success';
  }

  return 'info';
}

/*
 * Theme tokens resolve against the existing
 * Golden Rose light/dark color scheme.
 */
const appearance = {
  error: {
    title: 'Action unsuccessful',
    color: 'var(--gr-theme-danger)',
    background: 'var(--gr-theme-danger-bg)',
    border: 'var(--gr-theme-danger-border)',
    Icon: AlertCircle,
  },

  success: {
    title: 'Action successful',
    color: 'var(--gr-theme-success)',
    background: 'var(--gr-theme-success-bg)',
    border: 'var(--gr-theme-success-border)',
    Icon: CheckCircle2,
  },

  info: {
    title: 'Golden Rose',
    color: 'var(--gr-theme-gold)',
    background: 'var(--gr-theme-surface)',
    border: 'var(--gr-theme-border)',
    Icon: Info,
  },
} as const;

/* =====================================================
   ACCESSIBLE AUTHENTICATION NOTIFICATION

   Keep the existing dismissible, automatically
   expiring notification behavior.

   A dismissed result remains dismissed until a new
   response is received.
===================================================== */

export function AuthToast({
  result,
  title,
}: {
  result: AuthToastResult;
  title?: string;
}) {
  const [dismissed, setDismissed] =
    useState<AuthToastResult | null>(null);

  const visible =
    Boolean(result.message) &&
    dismissed !== result;

  useEffect(() => {
    if (!visible) return;

    const timeout = window.setTimeout(
      () => setDismissed(result),
      6500,
    );

    return () => window.clearTimeout(timeout);
  }, [result, visible]);

  if (!visible) return null;

  const kind = noticeKind(result);
  const palette = appearance[kind];
  const Icon = palette.Icon;

  const heading =
    kind === 'success' &&
    title === 'Action needs attention'
      ? palette.title
      : title ?? palette.title;

  return (
    <div
      className={`gr-auth-toast gr-auth-toast--${kind}`}
      role={kind === 'error' ? 'alert' : 'status'}
      aria-live={
        kind === 'error' ? 'assertive' : 'polite'
      }
      aria-atomic="true"
      style={{
        background: palette.background,
        borderColor: palette.border,
        borderLeftColor: palette.color,
        borderLeftWidth: 4,
      }}
    >
      <span
        className="gr-auth-toast__symbol"
        style={{
          color: palette.color,
          background: 'var(--gr-theme-surface)',
          border: `1px solid ${palette.border}`,
          borderRadius: 10,
        }}
      >
        <Icon
          size={23}
          strokeWidth={1.9}
          aria-hidden="true"
        />
      </span>

      <div className="gr-auth-toast__copy">
        <strong
          style={{ color: palette.color }}
        >
          {heading}
        </strong>

        <p
          style={{
            color: 'var(--gr-theme-text)',
            fontSize: 13,
            lineHeight: 1.6,
          }}
        >
          {result.message}
        </p>
      </div>

      <button
        className="gr-auth-toast__close"
        type="button"
        onClick={() => setDismissed(result)}
        aria-label="Dismiss notification"
        title="Dismiss notification"
        style={{ color: palette.color }}
      >
        <X size={17} aria-hidden="true" />
      </button>
    </div>
  );
}

/* =====================================================
   POST-AUTHENTICATION SUCCESS NOTIFICATION

   Used on the existing authenticated account or
   workspace destination after a successful redirect.
===================================================== */

export function SignedInToast({
  destination,
}: {
  destination: 'workspace' | 'customer';
}) {
  const search = useSearchParams();

  const [notice] = useState(() => {
    const value = search.get('notice');

    if (value === 'signed-in') {
      return 'signed-in';
    }

    if (
      value === 'password-updated' &&
      destination === 'customer'
    ) {
      return 'password-updated';
    }

    return null;
  });

  const message =
    notice === 'password-updated'
      ? 'Your password has been updated successfully.'
      : notice === 'signed-in'
        ? destination === 'workspace'
          ? 'Welcome to your Golden Rose business workspace.'
          : 'Welcome back to your Golden Rose account.'
        : '';

  const result = useMemo<AuthToastResult>(
    () => ({
      message,
      error: false,
      status: message ? 'success' : 'idle',
    }),
    [message],
  );

  useEffect(() => {
    if (!notice) return;

    const url = new URL(window.location.href);

    if (url.searchParams.get('notice') !== notice) {
      return;
    }

    url.searchParams.delete('notice');

    window.history.replaceState(
      window.history.state,
      '',
      url.pathname + url.search + url.hash,
    );
  }, [notice]);

  return (
    <AuthToast
      result={result}
      title={
        notice === 'password-updated'
          ? 'Password updated'
          : 'Signed in successfully'
      }
    />
  );
}
