import type { Metadata } from 'next';

import Link from 'next/link';

import {
  ChevronRight,
  ShieldCheck,
  FileText,
  ArrowUpRight,
} from 'lucide-react';

import {
  PublicHelpLayout,
} from '@/src/components/public-help-layout';

export const metadata: Metadata = {
  title: 'Privacy Policy and Terms of Use',

  description:
    'Information about customer privacy, account security, fragrance recommendations and shopping with Golden Rose Perfume.',
};

/* =====================================================
   GOLDEN ROSE — LEGAL INFORMATION
===================================================== */

const sectionStyle = {
  maxWidth: 860,

  marginInline: 'auto',

  paddingBlock: 36,

  scrollMarginTop: 120,

  lineHeight: 1.85,
} as const;

const paragraphStyle = {
  marginBlock: 14,
} as const;

const headingStyle = {
  fontSize: '1.15rem',

  fontWeight: 600,

  marginTop: 28,

  marginBottom: 10,
} as const;

const titleStyle = {
  fontSize: 'clamp(1.8rem, 4vw, 2.8rem)',

  fontWeight: 600,

  lineHeight: 1.2,

  marginBlock: 16,
} as const;

const listStyle = {
  paddingLeft: 24,

  listStyleType: 'disc',

  marginBlock: 16,
} as const;

/* =====================================================
   PUBLIC LEGAL PAGE
===================================================== */

export default function LegalPage() {
  return (
    <PublicHelpLayout>
      <div className="gr-help__container">

        {/* BREADCRUMBS */}

        <nav
          aria-label="Breadcrumb"

          className="gr-help__breadcrumbs"
        >
          <Link href="/">
            Home
          </Link>

          <ChevronRight
            size={14}

            aria-hidden="true"
          />

          <span aria-current="page">
            Legal information
          </span>
        </nav>

        {/* PAGE INTRODUCTION */}

        <header style={sectionStyle}>
          <span className="gr-help__eyebrow">
            GOLDEN ROSE PERFUME
          </span>

          <h1 style={titleStyle}>
            Privacy and customer information
          </h1>

          <p style={paragraphStyle}>
            Learn how Golden Rose handles customer
            information, how our shopping services
            operate and the choices available
            to you.
          </p>

          <nav
            aria-label="Legal sections"

            style={{
              display: 'flex',

              flexWrap: 'wrap',

              gap: 12,

              marginTop: 24,
            }}
          >
            <a
              href="#privacy"

              className="gr-help__button gr-help__button--dark"
            >
              <ShieldCheck
                size={18}

                aria-hidden="true"
              />

              Privacy policy
            </a>

            <a
              href="#terms"

              className="gr-help__text-link"
            >
              <FileText
                size={18}

                aria-hidden="true"
              />

              Terms of use
            </a>
          </nav>
        </header>

        {/* PRIVACY POLICY */}

        <section
          id="privacy"

          aria-labelledby="privacy-title"

          style={sectionStyle}
        >
          <ShieldCheck
            size={30}

            aria-hidden="true"
          />

          <h2
            id="privacy-title"

            style={titleStyle}
          >
            Privacy policy
          </h2>

          <p style={paragraphStyle}>
            This notice describes how personal
            information is handled when you use
            the Golden Rose Perfume website,
            customer mobile application and
            related customer services.
          </p>

          <h3 style={headingStyle}>
            1. Information associated with your account
          </h3>

          <p style={paragraphStyle}>
            When you create a customer account,
            we process the information needed
            to authenticate you and provide
            customer services.
          </p>

          <ul style={listStyle}>
            <li>
              Your name and email address.
            </li>

            <li>
              Authentication and session information.
            </li>

            <li>
              Saved customer contact numbers.
            </li>

            <li>
              Delivery addresses and instructions
              that you choose to save.
            </li>

            <li>
              Order enquiries and their associated
              customer contact details.
            </li>
          </ul>

          <p style={paragraphStyle}>
            Guest browsing does not require
            creating a customer account.
            Contact and delivery information
            may still be needed when you
            submit an order request.
          </p>

          <h3 style={headingStyle}>
            2. Shopping information and personalization
          </h3>

          <p style={paragraphStyle}>
            Golden Rose uses shopping information
            to provide features such as your
            wishlist, shopping bag and
            fragrance recommendations.
          </p>

          <p style={paragraphStyle}>
            Amara personalization may use fragrance
            views, saved products, shopping bag
            interactions and your selected category,
            brand or budget preferences.
          </p>

          <p style={paragraphStyle}>
            You can manage personalization and
            reset saved recommendation history
            through the mobile application's
            Privacy and security settings.
          </p>

          <p style={paragraphStyle}>
            Optional AI-assisted fragrance questions,
            when available, are processed using
            the information necessary to answer
            the question and relevant catalogue data.
            Avoid including passwords, payment details
            or unnecessary sensitive information
            in your questions.
          </p>

          <h3 style={headingStyle}>
            3. How information is used
          </h3>

          <ul style={listStyle}>
            <li>
              To provide authentication and
              manage customer accounts.
            </li>

            <li>
              To save customer shopping and
              delivery preferences.
            </li>

            <li>
              To prepare and manage customer
              order enquiries.
            </li>

            <li>
              To communicate with customers
              regarding requested products
              and services.
            </li>

            <li>
              To provide fragrance recommendations,
              education and customer assistance.
            </li>

            <li>
              To protect application security
              and prevent misuse.
            </li>

            <li>
              To maintain necessary business
              and transaction records.
            </li>
          </ul>

          <h3 style={headingStyle}>
            4. Notifications and customer communications
          </h3>

          <p style={paragraphStyle}>
            Golden Rose provides an in-app
            notification inbox and may offer
            native device notifications when
            enabled and supported.
          </p>

          <p style={paragraphStyle}>
            Customers can manage optional
            promotional offers, new arrivals,
            fragrance education and personalized
            recommendation notifications
            through Account settings.
          </p>

          <p style={paragraphStyle}>
            Device notification permission
            is managed separately by your
            operating system. Disabling optional
            notifications does not prevent
            normal shopping.
          </p>

          <h3 style={headingStyle}>
            5. WhatsApp and external services
          </h3>

          <p style={paragraphStyle}>
            Golden Rose provides WhatsApp links
            for customer support and order
            conversations.
          </p>

          <p style={paragraphStyle}>
            When you choose to continue an order
            on WhatsApp, the prepared message
            may contain your contact information,
            selected products, quantities,
            delivery instructions and order
            reference.
          </p>

          <p style={paragraphStyle}>
            WhatsApp is a separate service with
            its own privacy policy and terms.
            Opening WhatsApp does not itself
            confirm that a message has been sent.
          </p>

          <p style={paragraphStyle}>
            Golden Rose also uses service
            providers for application hosting,
            authentication, database storage
            and supported notification delivery.
            Optional AI services may process
            fragrance questions when those
            services are enabled.
          </p>

          <h3 style={headingStyle}>
            6. Information storage and security
          </h3>

          <p style={paragraphStyle}>
            Customer account information is
            protected through authentication,
            database access controls and
            account-specific authorization.
          </p>

          <p style={paragraphStyle}>
            Some application preferences,
            shopping selections and fragrance
            discovery information are stored
            on your device.
          </p>

          <p style={paragraphStyle}>
            You should protect your password
            and sign out when using a shared
            device. No electronic storage or
            communication system can guarantee
            absolute security.
          </p>

          <h3 style={headingStyle}>
            7. Account deletion and information retention
          </h3>

          <p style={paragraphStyle}>
            You may initiate permanent customer
            account deletion through the mobile
            application by opening Account,
            selecting Privacy and security,
            and choosing Delete account.
          </p>

          <p style={paragraphStyle}>
            Password confirmation is required
            to protect against unauthorized
            account deletion.
          </p>

          <p style={paragraphStyle}>
            Account deletion removes your customer
            authentication account and associated
            customer profile, saved delivery
            information and notification registrations.
          </p>

          <p style={paragraphStyle}>
            Order enquiries and other transaction
            records may remain where necessary
            to fulfil outstanding obligations,
            resolve disputes, maintain financial
            records or comply with applicable law.
          </p>

          <p style={paragraphStyle}>
            Deleting an account does not
            automatically cancel an order
            or initiate a refund.
          </p>

          <h3 style={headingStyle}>
            8. Your privacy choices
          </h3>

          <p style={paragraphStyle}>
            You can manage your profile,
            saved addresses, notification
            preferences and fragrance
            personalization in the application.
          </p>

          <p style={paragraphStyle}>
            You may also contact Golden Rose
            regarding access to your information,
            correction of inaccurate details,
            deletion requests, data retention
            or other privacy concerns.
          </p>

          <p style={paragraphStyle}>
            Applicable privacy rights and
            obligations depend on the
            relevant law and circumstances.
          </p>

          <h3 style={headingStyle}>
            9. Contact and policy updates
          </h3>

          <p style={paragraphStyle}>
            For questions concerning this notice
            or your personal information,
            use the official Golden Rose
            contact page.
          </p>

          <Link
            href="/contact"

            className="gr-help__text-link"
          >
            Contact Golden Rose

            <ArrowUpRight
              size={16}

              aria-hidden="true"
            />
          </Link>

          <p style={paragraphStyle}>
            This notice may be updated as
            Golden Rose introduces new services
            or changes its information-handling
            practices.
          </p>
        </section>

        <hr
          style={{
            maxWidth: 860,

            marginInline: 'auto',

            opacity: 0.25,
          }}
        />

        {/* TERMS OF USE */}

        <section
          id="terms"

          aria-labelledby="terms-title"

          style={sectionStyle}
        >
          <FileText
            size={30}

            aria-hidden="true"
          />

          <h2
            id="terms-title"

            style={titleStyle}
          >
            Terms of use
          </h2>

          <p style={paragraphStyle}>
            These terms describe the use of
            the Golden Rose Perfume website,
            customer application, fragrance
            catalogue and order-enquiry services.
          </p>

          <h3 style={headingStyle}>
            1. Customer accounts
          </h3>

          <p style={paragraphStyle}>
            Customers should provide accurate
            account and contact information
            and take reasonable steps to
            protect their authentication
            credentials.
          </p>

          <p style={paragraphStyle}>
            Customer accounts must not be
            used to impersonate another
            person, access another customer's
            information or interfere with
            the operation of the application.
          </p>

          <h3 style={headingStyle}>
            2. Fragrance catalogue
          </h3>

          <p style={paragraphStyle}>
            Product descriptions, bottle sizes,
            photographs and listed prices are
            provided to assist customers in
            choosing fragrances.
          </p>

          <p style={paragraphStyle}>
            Product availability and prices
            may change. Confirm the current
            details with Golden Rose before
            completing your purchase.
          </p>

          <p style={paragraphStyle}>
            Fragrance characteristics and
            individual experiences can vary
            according to personal preferences,
            skin and environmental conditions.
          </p>

          <h3 style={headingStyle}>
            3. Order enquiries
          </h3>

          <p style={paragraphStyle}>
            Preparing a shopping bag or creating
            an order enquiry does not by itself
            constitute payment, acceptance of
            an order or confirmation of delivery.
          </p>

          <p style={paragraphStyle}>
            Golden Rose may provide an order
            reference to assist with customer
            conversations and order management.
          </p>

          <p style={paragraphStyle}>
            Final availability, payment arrangements,
            delivery charges and fulfilment
            details must be confirmed through
            the applicable ordering process.
          </p>

          <h3 style={headingStyle}>
            4. Payments and receipts
          </h3>

          <p style={paragraphStyle}>
            Only verified payment and transaction
            records establish that a payment
            has been received.
          </p>

          <p style={paragraphStyle}>
            An order enquiry, shopping summary
            or WhatsApp message is not an
            official payment receipt.
          </p>

          <p style={paragraphStyle}>
            Customers should confirm the
            correct payment instructions
            through Golden Rose's official
            communication channels.
          </p>

          <h3 style={headingStyle}>
            5. Delivery, cancellations and returns
          </h3>

          <p style={paragraphStyle}>
            Delivery arrangements depend on
            the selected products, customer
            location and applicable store
            arrangements.
          </p>

          <p style={paragraphStyle}>
            Contact Golden Rose regarding
            cancellation, return or refund
            requests. Any applicable consumer
            rights remain unaffected by
            these terms.
          </p>

          <h3 style={headingStyle}>
            6. Amara and fragrance education
          </h3>

          <p style={paragraphStyle}>
            Amara recommendations and the
            Fragrance Journal provide
            information intended to assist
            with fragrance discovery and care.
          </p>

          <p style={paragraphStyle}>
            Recommendations are suggestions
            rather than guarantees of personal
            suitability, stock availability,
            product performance or individual
            preference.
          </p>

          <p style={paragraphStyle}>
            Customers with known ingredient
            sensitivities should review the
            manufacturer's product information
            before purchasing or using a fragrance.
          </p>

          <h3 style={headingStyle}>
            7. Responsible use
          </h3>

          <p style={paragraphStyle}>
            Do not attempt unauthorized
            access, interfere with other
            customers' accounts, submit
            fraudulent order information
            or deliberately disrupt the
            application.
          </p>

          <h3 style={headingStyle}>
            8. Customer support
          </h3>

          <p style={paragraphStyle}>
            Contact Golden Rose for assistance
            with products, orders, account
            management, delivery arrangements
            or these terms.
          </p>

          <Link
            href="/contact"

            className="gr-help__button gr-help__button--dark"
          >
            Contact customer support

            <ArrowUpRight
              size={16}

              aria-hidden="true"
            />
          </Link>
        </section>
      </div>
    </PublicHelpLayout>
  );
}