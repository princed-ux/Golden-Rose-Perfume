
'use client';

import {
  useActionState,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
} from 'react';

import {
  ArrowRight,
  Eye,
  EyeOff,
  ShieldCheck,
} from 'lucide-react';

import {
  ActionButton,
  ActionStateForm,
} from '@/src/components/action-feedback';

import {
  AuthToast,
} from '@/src/components/auth-toast';

import {
  deleteCustomerAccount,
  submitCustomerAuth,
  signOutCustomer,
} from '@/app/account/actions';

import {
  clearDeletedAccountBag,
} from '@/src/components/use-shopping-bag';

import {
  INITIAL_AUTH_RESULT,
  MIN_NEW_PASSWORD_LENGTH,
  NEW_PASSWORD_HINT,
  RECOVERY_CODE_PATTERN,
  validEmail,
  type AuthResult,
  type CustomerAuthMode,
} from '@/src/lib/customer/auth-policy';

/* =====================================================
   GOLDEN ROSE — CUSTOMER AUTHENTICATION FORM
===================================================== */

const labels: Record<CustomerAuthMode, string> = {
  login: 'Sign in',
  register: 'Create account',
  'forgot-password': 'Send recovery code',
  'verify-recovery': 'Continue',
  'reset-password': 'Save new password',
};

const pendingLabels: Record<CustomerAuthMode, string> = {
  login: 'Signing in…',
  register: 'Creating account…',
  'forgot-password': 'Sending recovery code…',
  'verify-recovery': 'Verifying code…',
  'reset-password': 'Updating password…',
};

interface CustomerAuthFormProps {
  mode: CustomerAuthMode;
  initialEmail?: string;
}

/* =====================================================
   SIX-DIGIT VERIFICATION INPUT

   One accessible input, six visual cells.

   Supports:
   - Manual typing
   - Full-code clipboard paste
   - Mobile numeric keyboard
   - Operating system OTP autofill
   - Backspace and text selection
   - Leading zeroes

   Never silently truncate an eight-digit code.
===================================================== */

function RecoveryCodeInput({
  code,
  pending,
  invalid,
  onChange,
  inputRef,
  autoFocus,
}: {
  code: string;
  pending: boolean;
  invalid: boolean;
  onChange: (value: string) => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
  autoFocus: boolean;
}) {
  const [focused, setFocused] =
    useState(false);

  const [issue, setIssue] =
    useState('');

  function update(raw: string) {
    const value =
      raw.replace(/\s/g, '');

    if (!/^[0-9]{0,6}$/.test(value)) {
      setIssue(
        'Enter exactly six numeric digits from your recovery email.',
      );

      return;
    }

    setIssue('');
    onChange(value);
  }

  function paste(
    event: ClipboardEvent<HTMLInputElement>,
  ) {
    event.preventDefault();

    const value =
      event.clipboardData
        .getData('text')
        .replace(/\s/g, '');

    if (!RECOVERY_CODE_PATTERN.test(value)) {
      setIssue(
        'Paste the complete six-digit recovery code.',
      );

      return;
    }

    update(value);
  }

  return (
    <div className="gr-auth-field">
      <label htmlFor="customer-recovery-code">
        Verification code
      </label>

      <div
        className="gr-recovery-code"
        data-focused={focused}
        data-invalid={invalid || Boolean(issue)}
        data-disabled={pending}
      >
        <div
          className="gr-recovery-code__cells"
          aria-hidden="true"
        >
          {Array.from(
            { length: 6 },
            (_, index) => (
              <span
                key={index}
                className="gr-recovery-code__cell"
                data-active={
                  focused &&
                  index === Math.min(code.length, 5)
                }
                data-filled={
                  Boolean(code[index])
                }
              >
                {code[index] ?? ''}
              </span>
            ),
          )}
        </div>

        <input
          ref={inputRef}
          id="customer-recovery-code"
          name="code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoCapitalize="none"
          spellCheck={false}
          pattern="[0-9]{6}"
          required
          value={code}
          disabled={pending}
          autoFocus={autoFocus}
          aria-invalid={
            invalid || Boolean(issue)
          }
          aria-describedby={
            'customer-recovery-hint'
          }
          onFocus={() =>
            setFocused(true)
          }
          onBlur={() =>
            setFocused(false)
          }
          onChange={event =>
            update(event.target.value)
          }
          onPaste={paste}
          className="gr-recovery-code__input"
        />
      </div>

      <small id="customer-recovery-hint">
        Type or paste your six-digit code.
        Verification starts automatically.
      </small>

      {issue && (
        <p
          className="gr-auth-error"
          role="alert"
        >
          {issue}
        </p>
      )}
    </div>
  );
}

/* =====================================================
   SHARED AUTHENTICATION FORM
===================================================== */

export function CustomerAuthForm({
  mode,
  initialEmail = '',
}: CustomerAuthFormProps) {
  const [result, action, pending] =
    useActionState(
      submitCustomerAuth.bind(null, mode),
      INITIAL_AUTH_RESULT,
    );

  const [email, setEmail] =
    useState(initialEmail);

  const [code, setCode] =
    useState('');

  const [show, setShow] =
    useState(false);

  const [edited, setEdited] =
    useState(false);

  const codeInput =
    useRef<HTMLInputElement>(null);

  /*
   * Prevent multiple automatic submissions of
   * the same code, including React Strict Mode
   * effect re-execution.
   */

  const submitted =
    useRef<string | null>(null);

  const verifying =
    mode === 'verify-recovery';

  const newPassword =
    mode === 'register' ||
    mode === 'reset-password';

  const credentialError =
    !edited &&
    Boolean(result.error) &&
    /email|password/i.test(result.message);

  const codeError =
    verifying &&
    !edited &&
    Boolean(result.error);

  /* ===================================================
     AUTOMATIC OTP SUBMISSION

     requestSubmit preserves native form validation
     and the existing ActionStateForm submission lock.
  =================================================== */

  useEffect(() => {
    if (
      !verifying ||
      pending ||
      !RECOVERY_CODE_PATTERN.test(code) ||
      !validEmail(email.trim().toLowerCase())
    ) {
      return;
    }

    const form =
      codeInput.current?.form;

    if (
      !form ||
      !form.checkValidity()
    ) {
      return;
    }

    const attempt =
      email.trim().toLowerCase() +
      ':' +
      code;

    if (submitted.current === attempt) {
      return;
    }

    submitted.current =
      attempt;

    form.requestSubmit();

  }, [
    verifying,
    pending,
    email,
    code,
  ]);

  function updateEmail(value: string) {
    if (verifying && value !== email) {
      setCode('');
      submitted.current = null;
    }

    setEmail(value);
    setEdited(true);
  }

  function updateCode(value: string) {
    if (value !== code) {
      submitted.current = null;
    }

    setCode(value);
    setEdited(true);
  }

  return (
    <div className="gr-auth-form">
      <AuthToast result={result} />

      <ActionStateForm
        pending={pending}
        action={action}
        className="gr-auth-form"
        aria-busy={pending}
        onSubmit={() => {
          setEdited(false);

          if (verifying) {
            submitted.current =
              email.trim().toLowerCase() +
              ':' +
              code;
          }
        }}
        onChange={() =>
          setEdited(true)
        }
      >

        {/* OPTIONAL CUSTOMER DISPLAY NAME */}

        {mode === 'register' && (
          <label className="gr-auth-field">
            Name (optional)

            <span className="gr-auth-input-wrap">
              <input
                name="name"
                autoComplete="name"
                placeholder="Your name"
                maxLength={120}
              />
            </span>
          </label>
        )}

        {/* CUSTOMER EMAIL ADDRESS */}

        {mode !== 'reset-password' && (
          <label className="gr-auth-field">
            Email address

            <span className="gr-auth-input-wrap">
              <input
                name="email"
                type="email"
                required
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={254}
                placeholder="you@example.com"
                value={email}
                aria-invalid={credentialError}
                onChange={event =>
                  updateEmail(
                    event.target.value,
                  )
                }
              />
            </span>
          </label>
        )}

        {/* SIX-DIGIT OTP VERIFICATION */}

        {verifying && (
          <RecoveryCodeInput
            code={code}
            pending={pending}
            invalid={codeError}
            onChange={updateCode}
            inputRef={codeInput}
            autoFocus={
              Boolean(initialEmail)
            }
          />
        )}

        {/* PASSWORD FIELD */}

        {mode !== 'forgot-password' &&
          !verifying && (
            <div className="gr-auth-field">
              <label htmlFor="customer-password">
                {mode === 'reset-password'
                  ? 'New password'
                  : 'Password'}
              </label>

              <div className="gr-auth-input-wrap">
                <input
                  id="customer-password"
                  name="password"
                  type={show ? 'text' : 'password'}
                  required
                  minLength={
                    newPassword
                      ? MIN_NEW_PASSWORD_LENGTH
                      : undefined
                  }
                  maxLength={
                    newPassword
                      ? undefined
                      : 256
                  }
                  autoComplete={
                    newPassword
                      ? 'new-password'
                      : 'current-password'
                  }
                  placeholder={
                    newPassword
                      ? 'Create a secure password'
                      : 'Enter your password'
                  }
                  aria-invalid={credentialError}
                />

                <ActionButton
                  type="button"
                  className="gr-auth-reveal"
                  onClick={() =>
                    setShow(value => !value)
                  }
                  aria-pressed={show}
                  aria-label={
                    show
                      ? 'Hide password'
                      : 'Show password'
                  }
                >
                  {show
                    ? <EyeOff size={19} />
                    : <Eye size={19} />}
                </ActionButton>
              </div>

              {newPassword && (
                <small>
                  {NEW_PASSWORD_HINT}
                </small>
              )}
            </div>
          )}

        {/* CONFIRM NEW PASSWORD */}

        {newPassword && (
          <label className="gr-auth-field">
            Confirm password

            <span className="gr-auth-input-wrap">
              <input
                name="confirmPassword"
                type={show ? 'text' : 'password'}
                required
                minLength={
                  MIN_NEW_PASSWORD_LENGTH
                }
                autoComplete="new-password"
                placeholder="Repeat your password"
              />
            </span>
          </label>
        )}

        {/* INLINE SERVER FEEDBACK */}

        {result.message && !edited && (
          <p
            role={
              result.error
                ? 'alert'
                : 'status'
            }
            className={
              result.error
                ? 'gr-auth-error'
                : 'gr-auth-status'
            }
          >
            {result.message}
          </p>
        )}

        {/* SUBMIT / MANUAL VERIFICATION FALLBACK */}

        <ActionButton
          type="submit"
          className="gr-auth-submit"
          disabled={
            pending ||
            (
              verifying &&
              !RECOVERY_CODE_PATTERN.test(code)
            )
          }
          pendingLabel={
            pendingLabels[mode]
          }
        >
          {labels[mode]}

          <ArrowRight
            className="gr-auth-submit-arrow"
            size={18}
            aria-hidden="true"
          />
        </ActionButton>

        {verifying && (
          <p className="gr-recovery-security">
            <ShieldCheck
              size={16}
              aria-hidden="true"
            />

            Never share your verification code
            with another person.
          </p>
        )}

      </ActionStateForm>
    </div>
  );
}

/* =====================================================
   CUSTOMER SIGN OUT

   Preserve the existing account dashboard export.
===================================================== */

export function CustomerSignOut() {
  const [result, action, pending] =
    useActionState(
      signOutCustomer,
      INITIAL_AUTH_RESULT,
    );

  return (
    <ActionStateForm
      pending={pending}
      action={action}
    >
      <ActionButton
        type="submit"
        className="button button--outline"
        disabled={pending}
        pendingLabel="Signing out…"
      >
        Sign out
      </ActionButton>

      {result.message && (
        <p role="alert">
          {result.message}
        </p>
      )}
    </ActionStateForm>
  );
}

/* =====================================================
   CUSTOMER ACCOUNT DELETION

   Preserve existing confirmation and local bag
   cleanup following successful backend deletion.
===================================================== */

export function CustomerAccountDeletion() {
  const [result, action, pending] =
    useActionState<
      AuthResult & {
        deletedId?: string;
      },
      FormData
    >(
      deleteCustomerAccount,
      INITIAL_AUTH_RESULT,
    );

  useEffect(() => {
    if (!result.deletedId) return;

    clearDeletedAccountBag(
      result.deletedId,
    );

    window.location.replace(
      '/account/login?notice=deleted',
    );

  }, [result.deletedId]);

  return (
    <details className="mt-5">
      <summary className="grc-panel__action">
        Delete my customer account
      </summary>

      <p className="my-3">
        This permanently removes your login
        and personal preferences. Required
        business records may be retained.
      </p>

      <ActionStateForm
        pending={pending}
        action={action}
        className="grid gap-3"
        aria-busy={pending}
      >
        <label className="grid gap-2">
          Current password

          <input
            className="min-w-0 rounded-md border bg-[var(--gr-theme-input)] p-3"
            type="password"
            name="password"
            autoComplete="current-password"
            required
            maxLength={256}
          />
        </label>

        <label className="grid gap-2">
          Type DELETE MY ACCOUNT to confirm

          <input
            className="min-w-0 rounded-md border bg-[var(--gr-theme-input)] p-3"
            name="confirmation"
            autoComplete="off"
            required
            maxLength={17}
          />
        </label>

        <ActionButton
          type="submit"
          className="button button--outline"
          disabled={
            pending ||
            Boolean(result.deletedId)
          }
          pendingLabel="Deleting account…"
        >
          Permanently delete account
        </ActionButton>

        {result.message && (
          <p
            role={
              result.error
                ? 'alert'
                : 'status'
            }
          >
            {result.message}
          </p>
        )}
      </ActionStateForm>
    </details>
  );
}