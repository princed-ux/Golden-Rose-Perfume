
'use client';

import {
  useActionState,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type RefObject,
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
  type AuthToastResult,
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
   AUTHENTICATION RESULT PRESENTATION
===================================================== */

function readableResult(
  mode: CustomerAuthMode,
  result: AuthResult,
): AuthToastResult {
  let message = result.message;

  /*
   * Preserve meaningful authentication errors.
   * Do not disguise service outages or rate limiting
   * as invalid credentials.
   */
  if (
    mode === 'login' &&
    result.error &&
    (
      message === 'Your email or password was not accepted.' ||
      /^invalid login credentials\.?$/i.test(message)
    )
  ) {
    message = 'Invalid email or password.';
  }

  return {
    message,
    error: Boolean(result.error),
    status: !message
      ? 'idle'
      : result.error
        ? 'error'
        : 'success',
  };
}

function InlineFeedback({
  result,
}: {
  result: AuthToastResult;
}) {
  if (!result.message) {
    return null;
  }

  const failed =
    result.error || result.status === 'error';

  return (
    <p
      role={failed ? 'alert' : 'status'}
      className={
        failed
          ? 'gr-auth-error'
          : 'gr-auth-status'
      }
      style={{
        color: failed
          ? 'var(--gr-theme-danger)'
          : 'var(--gr-theme-success)',

        background: failed
          ? 'var(--gr-theme-danger-bg)'
          : 'var(--gr-theme-success-bg)',

        border: `1px solid ${
          failed
            ? 'var(--gr-theme-danger-border)'
            : 'var(--gr-theme-success-border)'
        }`,

        borderRadius: 8,
        padding: '11px 13px',
        margin: 0,
        fontSize: 13,
        lineHeight: 1.6,
      }}
    >
      {result.message}
    </p>
  );
}

/* =====================================================
   SIX-DIGIT RECOVERY INPUT

   One actual input with six visual cells ensures
   reliable clipboard paste and mobile autofill.

   Do not truncate an eight-digit code to six digits.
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
  inputRef: RefObject<HTMLInputElement | null>;
  autoFocus: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const [issue, setIssue] = useState('');

  function update(raw: string) {
    const value = raw.replace(/\s/g, '');

    if (!/^[0-9]{0,6}$/.test(value)) {
      setIssue(
        'Enter exactly six numeric digits from your recovery email.',
      );
      return;
    }

    setIssue('');
    onChange(value);
  }

  function paste(event: ClipboardEvent<HTMLInputElement>) {
    event.preventDefault();

    const value = event.clipboardData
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
          {Array.from({ length: 6 }, (_, index) => (
            <span
              key={index}
              className="gr-recovery-code__cell"
              data-active={
                focused &&
                index === Math.min(code.length, 5)
              }
              data-filled={Boolean(code[index])}
            >
              {code[index] ?? ''}
            </span>
          ))}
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
          aria-invalid={invalid || Boolean(issue)}
          aria-describedby="customer-recovery-hint"
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={event => update(event.target.value)}
          onPaste={paste}
          className="gr-recovery-code__input"
        />
      </div>

      <small id="customer-recovery-hint">
        Type or paste your six-digit code.
        Verification starts automatically.
      </small>

      {issue && (
        <p className="gr-auth-error" role="alert">
          {issue}
        </p>
      )}
    </div>
  );
}

/* =====================================================
   MAIN CUSTOMER AUTHENTICATION FORM
===================================================== */

export function CustomerAuthForm({
  mode,
  initialEmail = '',
}: CustomerAuthFormProps) {
  const [result, action, pending] = useActionState(
    submitCustomerAuth.bind(null, mode),
    INITIAL_AUTH_RESULT,
  );

  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [show, setShow] = useState(false);

  /*
   * Suppress the previous response when the customer
   * edits the form or begins a new submission.
   *
   * Do not reset a boolean "edited" flag on submit:
   * doing so can expose the previous error before
   * the new authentication response is returned.
   */
  const [suppressedResult, setSuppressedResult] =
    useState<AuthResult | null>(null);

  const codeInput = useRef<HTMLInputElement>(null);
  const submitted = useRef<string | null>(null);

  const verifying = mode === 'verify-recovery';

  const newPassword =
    mode === 'register' ||
    mode === 'reset-password';

  const feedback = useMemo(() => {
    if (
      pending ||
      result === suppressedResult ||
      !result.message
    ) {
      return null;
    }

    return readableResult(mode, result);
  }, [mode, pending, result, suppressedResult]);

  const credentialError =
    Boolean(feedback?.error) &&
    /email|password|credentials/i.test(
      feedback?.message ?? '',
    );

  const codeError =
    verifying && Boolean(feedback?.error);

  function hidePreviousFeedback() {
    setSuppressedResult(result);
  }

  /*
   * Verify automatically after all six digits have
   * been entered or pasted.
   *
   * Prevent duplicate automatic submissions, including
   * repeated effect execution in React Strict Mode.
   */
  useEffect(() => {
    if (
      !verifying ||
      pending ||
      !RECOVERY_CODE_PATTERN.test(code) ||
      !validEmail(email.trim().toLowerCase())
    ) {
      return;
    }

    const form = codeInput.current?.form;

    if (!form || !form.checkValidity()) {
      return;
    }

    const attempt =
      `${email.trim().toLowerCase()}:${code}`;

    if (submitted.current === attempt) {
      return;
    }

    submitted.current = attempt;

    form.requestSubmit();
  }, [verifying, pending, email, code]);

  function updateEmail(value: string) {
    if (verifying && value !== email) {
      setCode('');
      submitted.current = null;
    }

    setEmail(value);
    hidePreviousFeedback();
  }

  function updateCode(value: string) {
    if (value !== code) {
      submitted.current = null;
    }

    setCode(value);
    hidePreviousFeedback();
  }

  return (
    <div className="gr-auth-form">

      {/* ONLY DISPLAY THE CURRENT COMPLETED RESPONSE */}

      {feedback && (
        <AuthToast result={feedback} />
      )}

      <ActionStateForm
        pending={pending}
        action={action}
        className="gr-auth-form"
        aria-busy={pending}
        onSubmit={() => {
          hidePreviousFeedback();

          if (verifying) {
            submitted.current =
              `${email.trim().toLowerCase()}:${code}`;
          }
        }}
        onChange={hidePreviousFeedback}
      >

        {/* OPTIONAL CUSTOMER NAME */}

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

        {/* EMAIL ADDRESS */}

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
                  updateEmail(event.target.value)
                }
              />
            </span>
          </label>
        )}

        {/* RECOVERY CODE */}

        {verifying && (
          <RecoveryCodeInput
            code={code}
            pending={pending}
            invalid={codeError}
            onChange={updateCode}
            inputRef={codeInput}
            autoFocus={Boolean(initialEmail)}
          />
        )}

        {/* PASSWORD */}

        {mode !== 'forgot-password' && !verifying && (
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
                  newPassword ? undefined : 256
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
                onClick={() => setShow(value => !value)}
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
              <small>{NEW_PASSWORD_HINT}</small>
            )}
          </div>
        )}

        {/* PASSWORD CONFIRMATION */}

        {newPassword && (
          <label className="gr-auth-field">
            Confirm password

            <span className="gr-auth-input-wrap">
              <input
                name="confirmPassword"
                type={show ? 'text' : 'password'}
                required
                minLength={MIN_NEW_PASSWORD_LENGTH}
                autoComplete="new-password"
                placeholder="Repeat your password"
              />
            </span>
          </label>
        )}

        {feedback && (
          <InlineFeedback result={feedback} />
        )}

        {/* AUTHENTICATION SUBMISSION */}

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
          pendingLabel={pendingLabels[mode]}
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
  const [result, action, pending] = useActionState(
    signOutCustomer,
    INITIAL_AUTH_RESULT,
  );

  const [suppressedResult, setSuppressedResult] =
    useState<AuthResult | null>(null);

  const feedback =
    !pending &&
    result !== suppressedResult &&
    result.message
      ? result
      : null;

  return (
    <ActionStateForm
      pending={pending}
      action={action}
      onSubmit={() => setSuppressedResult(result)}
    >
      <ActionButton
        type="submit"
        className="button button--outline"
        disabled={pending}
        pendingLabel="Signing out…"
      >
        Sign out
      </ActionButton>

      {feedback && (
        <InlineFeedback
          result={{
            ...feedback,
            status: feedback.error ? 'error' : 'success',
          }}
        />
      )}
    </ActionStateForm>
  );
}

/* =====================================================
   CUSTOMER ACCOUNT DELETION

   Preserve the password confirmation, exact deletion
   phrase and account-specific shopping bag cleanup.
===================================================== */

export function CustomerAccountDeletion() {
  const [result, action, pending] = useActionState<
    AuthResult & { deletedId?: string },
    FormData
  >(
    deleteCustomerAccount,
    INITIAL_AUTH_RESULT,
  );

  const [suppressedResult, setSuppressedResult] =
    useState<AuthResult | null>(null);

  useEffect(() => {
    if (!result.deletedId) return;

    clearDeletedAccountBag(result.deletedId);

    window.location.replace(
      '/account/login?notice=deleted',
    );
  }, [result.deletedId]);

  const feedback =
    !pending &&
    result !== suppressedResult &&
    result.message
      ? result
      : null;

  return (
    <details className="mt-5">
      <summary className="grc-panel__action">
        Delete my customer account
      </summary>

      <p className="my-3">
        This permanently removes your login and
        personal preferences. Required business
        records may be retained.
      </p>

      <ActionStateForm
        pending={pending}
        action={action}
        className="grid gap-3"
        aria-busy={pending}
        onSubmit={() => setSuppressedResult(result)}
        onChange={() => setSuppressedResult(result)}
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
            pending || Boolean(result.deletedId)
          }
          pendingLabel="Deleting account…"
        >
          Permanently delete account
        </ActionButton>

        {feedback && (
          <InlineFeedback
            result={{
              ...feedback,
              status:
                feedback.error ? 'error' : 'success',
            }}
          />
        )}
      </ActionStateForm>
    </details>
  );
}
