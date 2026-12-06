import { Suspense } from 'react';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { connection } from 'next/server';
import { createClient } from '@/src/lib/supabase/server';
import { RECOVERY_COOKIE } from '@/src/lib/customer/auth-policy';
import { recoverySigningKey, validRecoveryProof } from '@/src/lib/customer/recovery-proof';
import { CustomerAuthForm } from '@/src/components/customer-auth-form';
import '../page.css';

async function ResetForm() {
  await connection();
  const marker = (await cookies()).get(RECOVERY_COOKIE)?.value;
  const key = recoverySigningKey();
  if (marker && key) {
    try {
      const client = await createClient();
      const [claims, identity] = await Promise.all([client.auth.getClaims(), client.auth.getUser()]);
      const sessionId = claims.data?.claims.session_id;
      const user = identity.data.user;
      if (!claims.error && !identity.error && typeof sessionId === 'string' && user &&
          user.id === claims.data?.claims.sub && validRecoveryProof(marker, user, sessionId, key)) {
        return <CustomerAuthForm mode="reset-password" />;
      }
    } catch {
      // Require a freshly verified recovery flow when the session cannot be checked.
    }
  }
  return <p className="gr-auth-status">Open the link in your reset email, <Link href="/account/verify-recovery">enter your recovery code</Link>, or <Link href="/account/forgot-password">request a new email</Link>.</p>;
}

export default function ResetPasswordPage() {
  return (
    <main className="gr-auth">
      <header className="gr-auth-header"><Link href="/" className="gr-auth-brand">Golden Rose Perfume</Link></header>
      <section className="gr-auth-panel" aria-labelledby="reset-title">
        <h1 id="reset-title">Choose a new password.</h1>
        <p className="gr-auth-intro">Set the password you will use to sign in.</p>
        <Suspense fallback={<p role="status">Checking your recovery session…</p>}><ResetForm /></Suspense>
      </section>
    </main>
  );
}
