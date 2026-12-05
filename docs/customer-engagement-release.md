# Customer engagement release

Keep the customer and staff notification systems separate. The owner page uses the existing active-owner database predicate. Its inbox and Fragrance Journal remain available when Expo transport is disabled.

## Review and install

These commands are for an approved release. Set the database connection URL through a trusted secret manager. Run the migration against the intended environment only. This file assumes the existing Golden Rose Auth, catalogue and owner-appearance schemas.

```powershell
Set-Location 'C:\Users\HP\Projects\golden-rose-perfume'
psql "$env:GOLDEN_ROSE_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/20261205120000_customer_engagement.sql
npx.cmd supabase functions deploy customer-engagement-worker --project-ref eixbmsethgrtezhdmgsh
npx.cmd supabase secrets set --project-ref eixbmsethgrtezhdmgsh --env-file "$env:GR_ENGAGEMENT_SECRET_FILE"
```

Record the migration version in the linked history if the migration was applied with a direct SQL connection. Verify the migration list before repairing history. Apply the fixture SQL only to an isolated test database.

The worker requires a random `ENGAGEMENT_WORKER_SECRET` of at least 32 characters. Store the same value in the trusted scheduler. Configure a one-minute HTTPS POST to `/functions/v1/customer-engagement-worker` with that value in the `x-engagement-worker-secret` header. Keep `ENGAGEMENT_PUSH_ENABLED=false` until native credentials and safe test delivery are verified. Supply `EXPO_ACCESS_TOKEN` when Expo enhanced push security is enabled. The Edge Function reads Supabase's server-side service-role environment. Deposit no server-only values in Expo or browser variables.

When transport is off, the worker only releases scheduled inbox broadcasts. When it is on, delivery is limited to one outstanding batch item per installation per hour. Push attempts run from 08:00 through 19:59 Africa/Lagos time. A transport timeout, an interrupted claim or a missing receipt is recorded as uncertain. A definite rate-limit response is retried with backoff.

## Native acceptance

Configure an APNs push key for the existing iOS app and the FCM v1 service account credentials for the existing Android app through the corresponding EAS project. Supply the correct Firebase Android configuration when building Android. Use signed builds and a dedicated opt-in test account on physical devices.

```powershell
Set-Location 'C:\Users\HP\Projects\golden-rose-perfume\apps\mobile'
npx.cmd eas-cli@latest project:info
npx.cmd eas-cli@latest credentials -p ios
npx.cmd eas-cli@latest credentials -p android
npx.cmd eas-cli@latest build --platform ios --profile production
```

Verify foreground alerts, background and cold-start taps, a permission denial, sign-out, account switching and token invalidation. Provider acceptance and provider receipts do not prove device receipt or a customer opening the message. The provider payload contains a generic reminder and a fixed inbox destination.

## Order events and audience data

A WhatsApp launch or saved enquiry is not evidence of payment, dispatch or fulfilment. Add order notifications from the authoritative, customer-linked status transition when trusted event contracts exist for those states. The owner composer supports general and consented marketing, education and Amara campaigns. Publish a Journal article first and select it as a destination in a separate education broadcast. Interest-based audiences and article-view or push-open analytics require additional consent-aware tracking.
