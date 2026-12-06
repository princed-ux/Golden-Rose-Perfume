# Golden Rose production release gates

## Release candidate on 6 December 2026

The current Windows x64 NSIS installer was rebuilt with the installed, locked Electron runtime. This bypassed the Windows staging rename that previously fell back to a second disk copy. The installer is `apps/desktop/release/Golden-Rose-Perfume-Setup-0.1.0-x64.exe`. Authenticode returned `NotSigned`. Its SHA-256 is `6C543A85E686AA73836C0F6EB85C5C3DCD64EFD6A0B9B5B25FDCD7A5E06B9079`.

An isolated silent installation and uninstall passed on Windows. The installed application used its packaged `golden-rose://desktop/` origin and approved logo. In Playwright, the fixture cashier signed in, scanned a barcode, completed a fixture sale and generated a receipt PDF. The customer display updated independently and exposed no cashier token or controls. Acceptance with a real staff account and physical peripherals is still required. Windows signing and distribution approval remain release requirements.

The local Android and iOS Expo bundle exports passed together and produced Hermes bytecode. Both application identifiers remain `com.goldenroseperfume.customer`. The EAS `preview` profile produces an internal Android APK, and `production` uses a store Android AAB and the iOS store distribution defaults. Signing and store builds require the associated developer accounts. The repository has two application directories, `apps/desktop` and `apps/mobile`. It contains no separate staff mobile application project.

### Verification and remaining acceptance

- **Implementation and automated evidence.** The fresh website production build completed at 18:32 WAT. Web and mobile TypeScript passed. Thirty-nine isolated tests passed, covering password-proof expiry and replay, account deletion and staff protection, Amara role denial and context, catalogue rollback, POS transactions, and commerce and workspace behavior. The fresh website browser test passed registration, login, refusal of an ordinary session for password recovery, a successful email-code simulation, invalid-code handling, and replayed token and cookie denial. The Auth browser test used a local stub.
- **Desktop fixtures.** The installed Electron acceptance test passed. The previous browser fixtures addressed obsolete labels for Discount and Recall sale. The broad Chromium test also encountered port 1420 already in use, so its isolated rerun uses port 1427 without reusing the running server.
- **Deployment requirements.** Deploy the reviewed Amara changes and the website together with the desktop candidate. The current website source includes the packaged desktop origin in the staff API CORS allowlist. Configure the web recovery key before accepting real email-code recovery. Sign the Windows installer before approving its public download.
- **External business dependencies.** Confirm genuine commercial catalogue data, mailbox verification policy, the transactional email sender, and approved founder or CEO details. The hosted public product data remains unchanged.
- **Manual physical-device acceptance.** Test an actual staff session and store workflow, receipt printer, scanner, independent display, and mobile application behaviour on Android and Apple hardware. Test real email delivery and approved contextual Amara inference against authorized accounts. Native bundle exports verify bundling and assets. Expo Doctor's remote schema probe failed at TLS, and the offline dependency probe attempted a connection that was denied.

## Customer email and account recovery

The designated Supabase project's public Auth settings returned HTTP 200 on 6 December 2026. Email authentication was enabled, Google OAuth was disabled, and mailer auto-confirm was enabled. The identity audit returned three email identities and no Google identities. Retain all accounts and data. A customer with a legacy OAuth account can establish a password by proving access to the account email through Supabase recovery.

Web email recovery now requires a server-signed, 15-minute proof bound to the verified identity, session and Auth record revision. A raw session ID cannot authorize a reset. Changing the password invalidates a copied recovery proof. Supabase still issues and consumes the one-time code or link. Configure a distinct 32-byte hex `GOLDEN_ROSE_RECOVERY_SIGNING_KEY` in the trusted web deployment environment. Rotate it through the secret manager to expire outstanding web proofs. Mobile keeps the recovery authorization in memory and ties it to the verified access token.

Authorize email confirmation and verify the approved sender and production redirects before commercial launch. Auto-confirm removes proof of mailbox ownership at signup. Existing accounts created during this period require an explicit verification policy. A populated confirmation timestamp alone cannot establish how ownership was proven. Account deletion also requires fresh password authentication.

1. Verify the chosen domain and transactional sender in Postmark. Publish its DKIM and custom Return-Path DNS records. Check SPF alignment with the existing SPF policy and publish DMARC. Review authentication reports before tightening DMARC enforcement.
2. Configure Supabase Auth custom SMTP with Postmark's approved transactional stream, verified From address, and credentials in hosted configuration only. Set the authorized Supabase Site URL and matching website `NEXT_PUBLIC_SITE_URL`.
3. Update Supabase's **Reset Password** template to show `{{ .Token }}` and optionally keep `{{ .ConfirmationURL }}` as the link. Both apps expect a six-digit code. Maintain the separate signup confirmation template. Disable email click tracking on authentication links.
4. Allowlist the exact production HTTPS callback and the deployed app scheme. The web calls `/auth/callback?mode=recovery` and `/auth/callback?mode=confirm`. The mobile client uses Expo Linking with the recovery mode. Verify redirects with a packaged build.
5. Review Supabase Auth OTP expiry and rate limits. Test delivery, wrong codes, reuse, expiry and cross-device recovery with isolated accounts. Check that unknown and existing addresses receive the same recovery response. Verify inbox placement.

References: [Supabase password recovery](https://supabase.com/docs/reference/javascript/auth-resetpasswordforemail), [Supabase OTP verification](https://supabase.com/docs/reference/javascript/auth-verifyotp), [Supabase email templates](https://supabase.com/docs/guides/auth/auth-email-templates), [Postmark SMTP setup](https://postmarkapp.com/developer/user-guide/send-email-with-smtp).

## Amara deployment order

The hosted customer preview gateway was version 6, and the separate generative endpoint was version 2. Review and test both Amara SQL migrations, then apply them before deploying the updated Edge Functions. The owner-scoped context RPC limits reads to the caller's conversation and revision, with up to ten bounded messages. Retain the existing trained model.

The optional generative follow-up path requires review of existing provider configuration, spending, privacy and rate limits before enabling `AMARA_CUSTOMER_GENERATIVE_FOLLOWUPS`. Validate it using disposable customer accounts and isolated catalogue fixtures. Deploy the owner-only operational Amara gate before testing employee access in production.

### Commands for the authorized deployment

Run the migration dry run first. It should list the two Amara migration filenames below. Reconcile any additional migrations before applying changes. A fresh database requires the existing `supabase/sql/customer_amara_history.sql` baseline before the context migration. The hosted project already has the conversation and preference tables, rate tables and catalogue RPC. It does not have `gr_amara_conversation_context`.

```powershell
supabase link --project-ref eixbmsethgrtezhdmgsh
supabase migration list --linked
supabase db push --linked --dry-run
# Review 20261206120000_amara_conversation_context.sql
# Review 20261206120500_amara_customer_preview_gateway.sql
supabase db push --linked
supabase functions deploy amara --project-ref eixbmsethgrtezhdmgsh --no-verify-jwt
supabase functions deploy amara-customer --project-ref eixbmsethgrtezhdmgsh --no-verify-jwt
supabase functions deploy amara-customer-preview --project-ref eixbmsethgrtezhdmgsh --no-verify-jwt
```

The functions verify Supabase user tokens themselves. Business Amara also checks active owner status and password enrollment before querying business data or invoking a model. Deploy the database and Edge changes before distributing the new web and mobile clients. Test anonymous, cross-account and staff denial, then the owner and customer positive paths. Keep the existing trained model credentials and approved provider settings server-side. The current hosted versions are `amara@2`, `amara-customer@2` and `amara-customer-preview@6`.

## Catalogue provenance and cleanup

Read-only inspection found 1,000 templates, 1,000 variants, six categories and five brands tied to completed `golden-rose-qa` jobs for the same QA ZIP. Ten of those QA templates are published. The catalogue contains 1,000 descriptions, zero products with Odoo template IDs, and ten image records. Genuine commercial products, descriptions, notes and stock still require verification.

The [QA manifest](qa-catalogue-manifest.json) records the four import job IDs, source file digest, 2,011 linked catalogue record IDs and the exact ten currently published template snapshots. The 1,000 QA variants have 1,000 nonzero balance rows and 1,002 linked stock movements. One POS sale references QA variants. The database also has one supplier, two purchase orders, zero CRM customers, zero wholesale orders, zero WhatsApp enquiries and zero imported Odoo sales lines. A reference to a QA variant establishes a dependency. Financial, purchasing and inventory events require separate evidence and remain outside the visibility script.

1. Confirm the target project and arrange a current backup with Supabase backups or a schema/data dump stored in a restricted location. Record the backup or restore-point timestamp. Export the original ten catalogue rows and the manifest separately. Retain the related image objects and immutable stock and sales records.
2. Run [the transactional visibility dry run](../supabase/sql/release-qa-catalogue-visibility.sql) on an isolated restore first. It verifies fingerprints, IDs, before-state timestamps and affected count. It produces a change journal and rolls back by default. Save the journal and the manifest checksum for review.
3. For an authorized production change, rerun the reviewed script with the commit explicitly approved. Save the actual committed journal with every before and after timestamp. Confirm zero published QA templates, unchanged product and variant totals, unchanged inventory and financial history, and the correct public catalogue after cache expiry.
4. To reverse the visibility change, use the recorded IDs and committed after-timestamps to restore only `is_published` under a transaction. Abort if any row has changed since cleanup or the journal and prospective update counts disagree. For a wider recovery, restore the backup to an isolated project first and reconcile the affected rows. Avoid replacing financial history with an older snapshot.

Use genuine Odoo SKU/template/variant IDs and source-file provenance if the owner provides a commercial export. Map authentic descriptions and verified notes separately. Preserve prices in minor units and attach images only to their confirmed products. Review the catalogue before publication.

## Windows distribution

With the approved HTTPS origin in `VITE_WORKSPACE_URL` and the designated project's public URL and publishable key available, run `npm run build:windows` in the desktop directory. Inspect SHA-256 and Authenticode. Sign the approved artifact and record its version, checksum and supported Windows versions.

Accept installation, authentication, scanning, counter display, printing, sale retries and uninstall in an isolated Windows environment. Use real peripherals for scanner, printer and independent monitor tests. Publish only the approved artifact on the download page.

## Public business and policy copy

The public brand channel describes Golden Rose as a retailer of designer fragrances and body products. Founder identity and establishment date require confirmation. Have the owner and legal adviser review order acceptance, coverage, returns, retention, legal entity and published contacts before release. [Golden Rose public business links](https://linktr.ee/Fragrance_goldenroseperfume_).

## Local files changed

- `app/account/(profile)/settings/page.tsx`
- `app/account/actions.ts`
- `app/account/auth-notice.tsx`
- `app/account/customer-auth-layout.tsx`
- `app/account/forgot-password/page.tsx`
- `app/account/page.css`
- `app/account/reset-password/page.tsx`
- `app/account/verify-recovery/page.tsx`
- `app/api/staff/desktop-admin/route.ts`
- `app/auth/callback/route.ts`
- `app/downloads/page.tsx`
- `app/legal/[topic]/page.tsx`
- `app/workspace/pos/page.tsx`
- `app/workspace/pos/pos-checkout-modal.css`
- `app/workspace/pos/pos.css`
- `apps/desktop/.gitignore`
- `apps/desktop/electron-shell/main.cjs`
- `apps/desktop/package-lock.json`
- `apps/desktop/package.json`
- `apps/desktop/playwright.config.ts`
- `apps/desktop/scripts/build-windows.mjs`
- `apps/desktop/src/DesktopWorkspace.tsx`
- `apps/desktop/tests/browser/electron.spec.ts`
- `apps/desktop/tests/browser/register.spec.ts`
- `apps/desktop/tests/register.test.ts`
- `apps/mobile/src/app/auth.tsx`
- `apps/mobile/src/lib/amara-history.ts`
- `apps/mobile/src/lib/amara-session.ts`
- `docs/production-release-gates.md`
- `docs/qa-catalogue-manifest.json`
- `src/components/customer-auth-form.tsx`
- `src/components/public-help-layout.tsx`
- `src/components/use-shopping-bag.ts`
- `src/domain/permissions.test.ts`
- `src/domain/permissions.ts`
- `src/domain/workspace-delegation.ts`
- `src/lib/customer/amara-session.ts`
- `src/lib/customer/auth-policy.ts`
- `src/lib/customer/recovery-proof.ts`
- `supabase/functions/_shared/amara-context.ts`
- `supabase/functions/amara-customer-preview/conversation.js`
- `supabase/functions/amara-customer-preview/engine.js`
- `supabase/functions/amara-customer-preview/index.ts`
- `supabase/functions/amara-customer-preview/model-provider.js`
- `supabase/functions/amara-customer/index.ts`
- `supabase/functions/amara/index.ts`
- `supabase/migrations/20261206120000_amara_conversation_context.sql`
- `supabase/migrations/20261206120500_amara_customer_preview_gateway.sql`
- `supabase/sql/release-qa-catalogue-visibility.sql`
- `tests/amara-release.test.mjs`
- `tests/customer-recovery.test.mjs`
- `tests/customer-release-database.mjs`
- `tests/web-recovery.browser.cjs`
