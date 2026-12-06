import type { Metadata } from 'next';
import Link from 'next/link';
import { PublicHelpLayout } from '@/src/components/public-help-layout';

export const metadata: Metadata = { title: 'Golden Rose Perfume Downloads' };

export default function DownloadsPage() {
  return (
    <PublicHelpLayout>
      <section className="gr-help__container py-12 sm:py-20">
        <div className="gr-help__section-heading max-w-3xl text-left">
          <h1 className="font-serif text-4xl sm:text-5xl">Golden Rose downloads</h1>
          <h2 className="mt-8 font-serif text-2xl">Windows point of sale</h2>
          <p className="my-5 text-base leading-relaxed">
            The Windows installer is awaiting release approval. Authorized staff can continue to use the browser workspace.
          </p>
          <Link href="/staff/login" className="gr-help__button gr-help__button--dark">Open staff sign-in</Link>
        </div>
      </section>
    </PublicHelpLayout>
  );
}
