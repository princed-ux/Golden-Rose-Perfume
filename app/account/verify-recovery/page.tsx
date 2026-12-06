import type { Metadata } from 'next';
import Link from 'next/link';
import { CustomerAuthForm } from '@/src/components/customer-auth-form';
import '../page.css';

export const metadata: Metadata = { title: 'Verify recovery code — Golden Rose Perfume' };

export default function VerifyRecoveryPage() {
  return (
    <main className="gr-auth">
      <header className="gr-auth-header">
        <Link href="/" className="gr-auth-brand">Golden Rose Perfume</Link>
      </header>
      <section className="gr-auth-panel" aria-labelledby="recovery-title">
        <p className="gr-auth-kicker">ACCOUNT RECOVERY</p>
        <h1 id="recovery-title">Verify your code.</h1>
        <p className="gr-auth-intro">Enter the email address and six-digit code from your recovery email.</p>
        <CustomerAuthForm mode="verify-recovery" />
        <nav className="gr-auth-links" aria-label="Account recovery">
          <Link href="/account/forgot-password">Request a new recovery email</Link>
          <Link href="/account/login">Return to sign in</Link>
        </nav>
      </section>
    </main>
  );
}
