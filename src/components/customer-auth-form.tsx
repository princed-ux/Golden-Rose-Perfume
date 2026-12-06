'use client';
import { ActionButton, ActionStateForm } from '@/src/components/action-feedback';

import { useActionState, useEffect, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { AuthToast } from '@/src/components/auth-toast';
import { deleteCustomerAccount, submitCustomerAuth, signOutCustomer } from '@/app/account/actions';
import { clearDeletedAccountBag } from '@/src/components/use-shopping-bag';
import { INITIAL_AUTH_RESULT, MIN_NEW_PASSWORD_LENGTH, NEW_PASSWORD_HINT, type AuthResult, type CustomerAuthMode } from '@/src/lib/customer/auth-policy';

const labels: Record<CustomerAuthMode, string> = {
  login: 'Sign in',
  register: 'Create an account',
  'forgot-password': 'Send recovery email',
  'verify-recovery': 'Verify code',
  'reset-password': 'Save new password',
};

export function CustomerAuthForm({ mode }: { mode: CustomerAuthMode }) {
  const [result, action, pending] = useActionState(submitCustomerAuth.bind(null, mode), INITIAL_AUTH_RESULT);
  const [show, setShow] = useState(false);
  const [edited, setEdited] = useState(false);
  const credentialError = !edited && result.error && /email|password/i.test(result.message);
  const newPassword = mode === 'register' || mode === 'reset-password';

  return (
    <div className="gr-auth-form">
      <AuthToast result={result} />
      <ActionStateForm pending={pending} action={action} className="gr-auth-form" aria-busy={pending}
        onSubmit={() => setEdited(false)} onChange={() => setEdited(true)}>
        {mode === 'register' && <label className="gr-auth-field">Name (optional)
          <span className="gr-auth-input-wrap"><input name="name" autoComplete="name" maxLength={120} /></span>
        </label>}
        {mode !== 'reset-password' && <label className="gr-auth-field">Email address
          <span className="gr-auth-input-wrap"><input name="email" type="email" required autoComplete="email" maxLength={254} aria-invalid={credentialError} /></span>
        </label>}
        {mode === 'verify-recovery' && <label className="gr-auth-field">Recovery code
          <span className="gr-auth-input-wrap"><input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength={6} maxLength={6} required /></span>
        </label>}
        {mode !== 'forgot-password' && mode !== 'verify-recovery' && <div className="gr-auth-field">
          <label htmlFor="customer-password">{mode === 'reset-password' ? 'New password' : 'Password'}</label>
          <div className="gr-auth-input-wrap">
            <input id="customer-password" name="password" type={show ? 'text' : 'password'} required
              minLength={newPassword ? MIN_NEW_PASSWORD_LENGTH : undefined} maxLength={newPassword ? undefined : 256}
              autoComplete={newPassword ? 'new-password' : 'current-password'} aria-invalid={credentialError} />
            <ActionButton type="button" className="gr-auth-reveal" onClick={() => setShow(value => !value)} aria-pressed={show}>{show ? 'Hide' : 'Show'}</ActionButton>
          </div>
          {newPassword && <small>{NEW_PASSWORD_HINT}</small>}
        </div>}
        {newPassword && <label className="gr-auth-field">Confirm password
          <span className="gr-auth-input-wrap"><input name="confirmPassword" type={show ? 'text' : 'password'} required minLength={MIN_NEW_PASSWORD_LENGTH} autoComplete="new-password" /></span>
        </label>}
        <ActionButton type="submit" className="gr-auth-submit" disabled={pending}>
          {pending ? 'Please wait…' : labels[mode]}<ArrowUpRight className="gr-auth-submit-arrow" size={17} aria-hidden="true" />
        </ActionButton>
      </ActionStateForm>
    </div>
  );
}

export function CustomerSignOut() {
  const [result, action, pending] = useActionState(signOutCustomer, INITIAL_AUTH_RESULT);
  return (
    <ActionStateForm pending={pending} action={action}>
      <ActionButton type="submit" className="button button--outline" disabled={pending}>{pending ? 'Signing out…' : 'Sign out'}</ActionButton>
      {result.message && <p role="alert">{result.message}</p>}
    </ActionStateForm>
  );
}

export function CustomerAccountDeletion() {
  const [result, action, pending] = useActionState<AuthResult & { deletedId?: string }, FormData>(deleteCustomerAccount, INITIAL_AUTH_RESULT);

  useEffect(() => {
    if (!result.deletedId) return;
    clearDeletedAccountBag(result.deletedId);
    window.location.replace('/account/login?notice=deleted');
  }, [result.deletedId]);

  return (
    <details className="mt-5">
      <summary className="grc-panel__action">Delete my customer account</summary>
      <p className="my-3">This permanently removes your login and personal preferences. Required business records may be retained.</p>
      <ActionStateForm pending={pending} action={action} className="grid gap-3" aria-busy={pending}>
        <label className="grid gap-2">Current password
          <input className="min-w-0 rounded-md border bg-[var(--gr-theme-input)] p-3" type="password" name="password" autoComplete="current-password" required maxLength={256} />
        </label>
        <label className="grid gap-2">Type DELETE MY ACCOUNT to confirm
          <input className="min-w-0 rounded-md border bg-[var(--gr-theme-input)] p-3" name="confirmation" autoComplete="off" required maxLength={17} />
        </label>
        <ActionButton type="submit" className="button button--outline" disabled={pending || Boolean(result.deletedId)}>
          {pending ? 'Deleting account…' : 'Permanently delete account'}
        </ActionButton>
        {result.message && <p role={result.error ? 'alert' : 'status'}>{result.message}</p>}
      </ActionStateForm>
    </details>
  );
}
