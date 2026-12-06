import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { PublicHelpLayout } from '@/src/components/public-help-layout';

const policies = {
  shipping: {
    title: 'Shipping and delivery',
    details: [
      'Golden Rose confirms delivery availability, any charges and expected timing for your destination before the order is confirmed.',
      'Share your delivery location when you contact the boutique. If you already have an order, use the same conversation to ask about its status.',
    ],
    link: '/contact',
    action: 'Ask about delivery',
  },
  returns: {
    title: 'Returns and refunds',
    details: [
      'Contact Golden Rose with your purchase details before sending a product back. If an item arrived damaged or was incorrect, describe the problem when you contact us.',
      'The boutique will explain the terms that apply to your purchase and the next steps. Keep your receipt and your original order conversation.',
    ],
    link: '/contact',
    action: 'Contact the boutique',
  },
  'account-deletion': {
    title: 'Delete your customer account',
    details: [
      'On the website, sign in and open Account settings → Account security → Delete my customer account. In the mobile app, open Account → Privacy & security.',
      'Enter your current password and the displayed confirmation. If you originally signed in with Google, use password recovery to set a password using your verified email address.',
      'Deletion permanently removes your customer login and associated personal preferences. Golden Rose may retain records required for outstanding orders, accounting or legal obligations.',
    ],
    link: '/account/settings',
    action: 'Go to account settings',
  },
} as const;

type Topic = keyof typeof policies;
type PolicyProps = { params: Promise<{ topic: string }> };

export function generateStaticParams() {
  return ['privacy', 'terms', ...Object.keys(policies)].map(topic => ({ topic }));
}

export async function generateMetadata({ params }: PolicyProps) {
  const { topic } = await params;
  return Object.hasOwn(policies, topic) ? { title: policies[topic as Topic].title } : {};
}

export default async function PolicyPage({ params }: PolicyProps) {
  const { topic } = await params;
  if (topic === 'privacy' || topic === 'terms') redirect('/legal#' + topic);
  if (!Object.hasOwn(policies, topic)) notFound();
  const policy = policies[topic as Topic];

  return (
    <PublicHelpLayout>
      <article className="gr-help__container py-12 sm:py-20">
        <div className="gr-help__section-heading max-w-3xl text-left">
          <h1 className="font-serif text-4xl sm:text-5xl">{policy.title}</h1>
          {policy.details.map(paragraph => <p key={paragraph} className="my-5 text-base leading-relaxed">{paragraph}</p>)}
          <Link href={policy.link} className="gr-help__button gr-help__button--dark">{policy.action}</Link>
        </div>
      </article>
    </PublicHelpLayout>
  );
}
