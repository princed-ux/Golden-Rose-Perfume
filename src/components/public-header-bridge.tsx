
'use client';

import {
  usePathname,
} from 'next/navigation';

import {
  SiteHeader,
} from '@/src/components/site-header';

import './public-header-bridge.css';

/* =====================================================
   GOLDEN ROSE PERFUME
   SHARED PUBLIC STOREFRONT HEADER

   Preserve the existing editorial page integration.

   All customer authentication routes now use the
   same brand identity and navigation as the homepage.
===================================================== */

const EDITORIAL_ROUTES =
  new Set([
    '/',
    '/shop',
    '/about',
  ]);

const CUSTOMER_AUTH_ROUTES =
  new Set([
    '/account/login',
    '/account/register',
    '/account/forgot-password',
    '/account/verify-recovery',
    '/account/reset-password',
  ]);

/* =====================================================
   SCOPED CUSTOMER AUTHENTICATION STYLES

   These styles are rendered only on customer
   authentication pages.

   No changes to staff authentication, POS,
   desktop workspace or customer dashboard styling.
===================================================== */

const authenticationStyles = `
  /* Hide the old recovery-page headers.
     The existing SiteHeader now provides navigation. */

  body:has(.gr-public-auth-header)
    .gr-auth:not(.gr-auth--staff)
    > .gr-auth-header {
      display: none;
  }

  body:has(.gr-public-auth-header)
    .gr-auth:not(.gr-auth--staff) {
      min-height: calc(100svh - 140px);
      padding: 24px 20px 64px;
      font-family: Arial, Helvetica, sans-serif;
      background: var(--gr-theme-bg);
      color: var(--gr-theme-text);
  }

  /* CENTERED FORM CONTAINER */

  .gr-simple-auth-container {
    width: min(100%, 490px);
    margin: 28px auto 0;
    min-width: 0;
  }

  .gr-simple-auth-return {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 40px;
    margin-bottom: 14px;
    font-size: 13px;
    font-weight: 600;
  }

  body:has(.gr-public-auth-header)
    .gr-auth:not(.gr-auth--staff)
    .gr-auth-panel {
      width: min(100%, 490px);
      padding: clamp(22px, 5vw, 38px);
      border: 1px solid var(--gr-theme-border);
      border-radius: 18px;
      background: var(--gr-theme-surface);
      box-shadow: 0 18px 60px rgba(50, 30, 20, .045);
      min-width: 0;
  }

  body:has(.gr-public-auth-header)
    .gr-simple-auth-container
    > .gr-auth-panel {
      margin: 0;
  }

  /* AUTHENTICATION MODE TABS */

  .gr-simple-auth-tabs {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 4px;
    padding: 5px;
    margin-bottom: 30px;
    border: 1px solid var(--gr-theme-border);
    border-radius: 12px;
    background: var(--gr-theme-input);
  }

  .gr-simple-auth-tabs > a {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 42px;
    padding: 10px 8px;
    border-radius: 8px;
    color: var(--gr-theme-muted);
    font-size: 13px;
    font-weight: 600;
    text-align: center;
    transition:
      color .18s ease,
      background .18s ease;
  }

  .gr-simple-auth-tabs > a[aria-current="page"] {
    background: var(--gr-theme-surface);
    color: var(--gr-theme-text);
    box-shadow: 0 2px 8px rgba(30, 20, 10, .08);
  }

  .gr-simple-auth-tabs > a:hover {
    text-decoration: none;
    color: var(--gr-theme-text);
  }

  /* HEADINGS AND DESCRIPTION */

  .gr-simple-auth-intro {
    margin-bottom: 25px;
  }

  body:has(.gr-public-auth-header)
    .gr-auth .gr-auth-kicker {
      margin: 0 0 12px;
      color: var(--gr-theme-gold);
      font-size: 10px;
      font-weight: 700;
      letter-spacing: .15em;
  }

  body:has(.gr-public-auth-header)
    .gr-auth h1 {
      color: var(--gr-theme-text);
      font: 600 clamp(28px, 6vw, 36px)/1.18
        Arial, Helvetica, sans-serif;
      letter-spacing: -.045em;
  }

  body:has(.gr-public-auth-header)
    .gr-auth .gr-auth-intro {
      margin: 13px 0 25px;
      font-size: 14px;
      line-height: 1.75;
      color: var(--gr-theme-muted);
  }

  /* FORM INPUTS */

  body:has(.gr-public-auth-header)
    .gr-auth-form {
      display: flex;
      flex-direction: column;
      gap: 19px;
      min-width: 0;
  }

  body:has(.gr-public-auth-header)
    .gr-auth-form .gr-action-fields {
      display: flex;
      flex-direction: column;
      gap: 19px;
      min-width: 0;
      margin: 0;
      padding: 0;
      border: 0;
  }

  body:has(.gr-public-auth-header)
    .gr-auth .gr-auth-field {
      display: flex;
      flex-direction: column;
      gap: 8px;
      min-width: 0;
      color: var(--gr-theme-text);
      font-size: 13px;
      font-weight: 600;
  }

  body:has(.gr-public-auth-header)
    .gr-auth .gr-auth-field label {
      font-size: 13px;
      font-weight: 600;
  }

  body:has(.gr-public-auth-header)
    .gr-auth .gr-auth-input-wrap input {
      display: block;
      width: 100%;
      min-height: 52px;
      min-width: 0;
      padding: 14px;
      border: 1px solid var(--gr-theme-control-border);
      border-radius: 9px;
      background: var(--gr-theme-input);
      color: var(--gr-theme-text);
      font-size: 16px;
      font-weight: 400;
      outline: none;
      transition:
        border-color .18s ease,
        box-shadow .18s ease;
  }

  body:has(.gr-public-auth-header)
    .gr-auth .gr-auth-input-wrap input:focus {
      border-color: var(--gr-theme-gold);
      box-shadow:
        0 0 0 3px
        color-mix(in srgb, var(--gr-theme-gold) 13%, transparent);
  }

  body:has(.gr-public-auth-header)
    .gr-auth .gr-auth-input-wrap input[aria-invalid="true"] {
      border-color: var(--gr-theme-danger);
  }

  body:has(.gr-public-auth-header)
    .gr-auth #customer-password {
      padding-inline-end: 56px;
  }

  body:has(.gr-public-auth-header)
    .gr-auth .gr-auth-reveal {
      display: grid;
      place-items: center;
      position: absolute;
      top: 50%;
      right: 5px;
      transform: translateY(-50%);
      min-width: 43px;
      min-height: 43px;
      padding: 0;
      border: 0;
      border-radius: 7px;
      background: transparent;
      color: var(--gr-theme-muted);
  }

  body:has(.gr-public-auth-header)
    .gr-auth-field small {
      color: var(--gr-theme-muted);
      font-size: 12px;
      font-weight: 400;
      line-height: 1.6;
  }

  /* PRIMARY AUTHENTICATION BUTTON */

  body:has(.gr-public-auth-header)
    .gr-auth .gr-auth-submit {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 12px;
      width: 100%;
      min-height: 52px;
      padding: 14px 20px;
      border: 1px solid transparent;
      border-radius: 9px;
      background: #512238;
      color: #fff;
      font-size: 14px;
      font-weight: 700;
      cursor: pointer;
  }

  body:has(.gr-public-auth-header)
    .gr-auth .gr-auth-submit:hover:not(:disabled) {
      background: #653047;
  }

  body:has(.gr-public-auth-header)
    .gr-auth .gr-auth-submit:disabled {
      opacity: .55;
      cursor: not-allowed;
  }

  /* SERVER ERROR AND SUCCESS FEEDBACK */

  body:has(.gr-public-auth-header)
    .gr-auth .gr-auth-error {
      margin: 0;
      padding: 12px 14px;
      border-radius: 8px;
      background:
        color-mix(in srgb, var(--gr-theme-danger) 7%, transparent);
      color: var(--gr-theme-danger);
      font-size: 13px;
      font-weight: 400;
      line-height: 1.65;
  }

  body:has(.gr-public-auth-header)
    .gr-auth .gr-auth-status {
      padding: 12px 14px;
      border-radius: 8px;
      font-size: 13px;
      line-height: 1.65;
  }

  /* CUSTOMER ACCOUNT LINKS */

  body:has(.gr-public-auth-header)
    .gr-auth .gr-auth-links {
      gap: 12px;
      margin-top: 24px;
      font-size: 13px;
      line-height: 1.7;
  }

  .gr-simple-auth-links p {
    margin: 0;
    color: var(--gr-theme-muted);
  }

  .gr-simple-auth-links a {
    font-weight: 600;
  }

  /* SEPARATE STAFF LOGIN SHORTCUT */

  .gr-simple-auth-staff {
    display: flex;
    align-items: center;
    gap: 13px;
    margin-top: 25px;
    padding: 17px 14px;
    border: 1px solid var(--gr-theme-border);
    border-radius: 10px;
    background: var(--gr-theme-input);
  }

  .gr-simple-auth-staff > svg {
    flex: none;
    color: var(--gr-theme-gold);
  }

  .gr-simple-auth-staff p {
    margin: 0 0 4px;
    color: var(--gr-theme-muted);
    font-size: 12px;
  }

  .gr-simple-auth-staff a {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
    font-size: 13px;
    font-weight: 600;
  }

  /* PASSWORD RECOVERY ICON */

  .gr-recovery-icon {
    display: grid;
    place-items: center;
    width: 62px;
    height: 62px;
    margin-bottom: 24px;
    border: 1px solid var(--gr-theme-border);
    border-radius: 17px;
    background: var(--gr-theme-input);
    color: var(--gr-theme-gold);
  }

  /* SIX-DIGIT VERIFICATION BOXES */

  .gr-recovery-code {
    position: relative;
    width: 100%;
    min-width: 0;
    cursor: text;
  }

  .gr-recovery-code__cells {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: clamp(4px, 1.8vw, 9px);
    width: 100%;
    min-width: 0;
  }

  .gr-recovery-code__cell {
    display: grid;
    place-items: center;
    min-width: 0;
    height: clamp(43px, 12vw, 58px);
    border: 1px solid var(--gr-theme-control-border);
    border-radius: 9px;
    background: var(--gr-theme-input);
    color: var(--gr-theme-text);
    font: 600 clamp(19px, 5vw, 26px)/1 Arial, sans-serif;
    font-variant-numeric: tabular-nums;
    transition:
      border-color .15s ease,
      box-shadow .15s ease;
  }

  .gr-recovery-code__cell[data-filled="true"] {
    border-color: var(--gr-theme-gold);
  }

  .gr-recovery-code[data-focused="true"]
    .gr-recovery-code__cell[data-active="true"] {
      border-color: var(--gr-theme-gold);
      box-shadow:
        0 0 0 3px
        color-mix(in srgb, var(--gr-theme-gold) 15%, transparent);
  }

  .gr-recovery-code[data-invalid="true"]
    .gr-recovery-code__cell {
      border-color: var(--gr-theme-danger);
  }

  /*
   * One real editable field covers all six boxes.
   *
   * Keep the field available to keyboard users,
   * assistive technology and mobile OTP autofill.
   */

  .gr-recovery-code__input {
    position: absolute;
    inset: 0;
    z-index: 1;
    width: 100%;
    height: 100%;
    margin: 0;
    padding: 0;
    border: 0;
    outline: none;
    opacity: .01;
    font-size: 16px;
    background: transparent;
    cursor: text;
  }

  .gr-recovery-code[data-disabled="true"] {
    opacity: .65;
  }

  /* SECURITY GUIDANCE */

  .gr-recovery-security,
  .gr-simple-auth-security {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 4px 0 0;
    color: var(--gr-theme-muted);
    font-size: 11px;
    font-weight: 400;
    line-height: 1.6;
  }

  .gr-recovery-security > svg,
  .gr-simple-auth-security > svg {
    flex: none;
    color: var(--gr-theme-gold);
  }

  .gr-simple-auth-security {
    justify-content: center;
    margin-top: 20px;
  }

  /* AUTHENTICATION FOOTER */

  .gr-simple-auth-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 24px 3px;
    color: var(--gr-theme-muted);
    font-size: 11px;
  }

  .gr-simple-auth-footer > div {
    display: flex;
    gap: 14px;
  }

  /* MOBILE RESPONSIVENESS */

  @media (max-width: 540px) {
    body:has(.gr-public-auth-header)
      .gr-auth:not(.gr-auth--staff) {
        padding: 15px 12px 50px;
    }

    .gr-simple-auth-container {
      margin-top: 10px;
    }

    body:has(.gr-public-auth-header)
      .gr-auth:not(.gr-auth--staff)
      .gr-auth-panel {
        padding: 22px 18px;
        border-radius: 14px;
    }

    .gr-simple-auth-tabs {
      margin-bottom: 24px;
    }

    .gr-simple-auth-footer {
      justify-content: center;
      text-align: center;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    body:has(.gr-public-auth-header)
      .gr-auth * {
        transition: none !important;
      }
  }
`;

/* =====================================================
   SHARED HEADER ENTRY
===================================================== */

export function PublicHeaderBridge() {
  const pathname =
    usePathname();

  if (!pathname) {
    return null;
  }

  const isCustomerAuth =
    CUSTOMER_AUTH_ROUTES.has(pathname);

  const isEditorial =
    EDITORIAL_ROUTES.has(pathname);

  if (
    !isCustomerAuth &&
    !isEditorial
  ) {
    return null;
  }

  return (
    <>
      {isCustomerAuth && (
        <style>
          {authenticationStyles}
        </style>
      )}

      <div
        className={
          isCustomerAuth

            ? 'gr-public-header-bridge gr-public-auth-header'

            : 'gr-public-header-bridge'
        }
      >
        <SiteHeader />
      </div>
    </>
  );
}