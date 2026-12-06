
BEGIN;

-- =====================================================
-- GOLDEN ROSE PERFUME
-- CUSTOMER ENGAGEMENT AUTOMATIC SCHEDULER
--
-- Prerequisite:
-- 20261205120000_customer_engagement.sql
-- =====================================================

DO $check$
BEGIN
    IF to_regprocedure(
        'public.gr_engagement_worker(text,jsonb)'
    ) IS NULL THEN

        RAISE EXCEPTION
            'Install the customer engagement migration first.';

    END IF;
END;
$check$;

-- =====================================================
-- ENABLE REQUIRED SUPABASE EXTENSIONS
-- =====================================================

CREATE EXTENSION IF NOT EXISTS pg_cron;

CREATE EXTENSION IF NOT EXISTS pg_net;

-- =====================================================
-- AUTOMATIC ENGAGEMENT PROCESSING
--
-- Scheduled inbox publication does not depend
-- on Expo push credentials.
--
-- The native push worker is called only when
-- its dedicated scheduler secret is configured.
-- =====================================================

CREATE OR REPLACE FUNCTION
    golden_rose.run_customer_engagement_schedule()

RETURNS void

LANGUAGE plpgsql

SECURITY INVOKER

SET search_path = ''

AS $function$

DECLARE

    v_worker_secret text;

    v_worker_url text;

BEGIN

    -- Release scheduled in-app announcements.

    PERFORM public.gr_engagement_worker(
        'publish',
        '{}'::jsonb
    );

    -- Retrieve the optional worker configuration.
    -- Never return or print these credentials.

    SELECT decrypted_secret

    INTO v_worker_secret

    FROM vault.decrypted_secrets

    WHERE name =
        'golden_rose_engagement_worker_secret'

    LIMIT 1;

    SELECT decrypted_secret

    INTO v_worker_url

    FROM vault.decrypted_secrets

    WHERE name =
        'golden_rose_engagement_worker_url'

    LIMIT 1;

    -- Inbox publishing remains available while
    -- the native delivery worker is unconfigured.

    IF v_worker_secret IS NULL
        OR length(v_worker_secret) < 32
        OR v_worker_url IS NULL

    THEN

        RETURN;

    END IF;

    -- Prevent invocation of arbitrary destinations.

    IF v_worker_url IS DISTINCT FROM
        'https://eixbmsethgrtezhdmgsh.supabase.co/functions/v1/customer-engagement-worker'

    THEN

        RETURN;

    END IF;

    -- Request server-side queue processing.
    -- Use the dedicated worker secret, not the
    -- Supabase service-role credential.

    PERFORM net.http_post(

        url := v_worker_url,

        headers := jsonb_build_object(

            'Content-Type',
            'application/json',

            'x-engagement-worker-secret',
            v_worker_secret

        ),

        body := jsonb_build_object(

            'source',
            'supabase-cron',

            'requested_at',
            now()

        ),

        timeout_milliseconds := 55000

    );

END;

$function$;

-- =====================================================
-- RESTRICT SCHEDULER ACCESS
-- =====================================================

REVOKE ALL

ON FUNCTION
    golden_rose.run_customer_engagement_schedule()

FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- REGISTER THE SCHEDULE
--
-- A named cron job prevents duplicate schedules
-- when this setup is executed again.
-- =====================================================

SELECT cron.schedule(

    'golden-rose-customer-engagement',

    '* * * * *',

    $command$

        SELECT
            golden_rose.run_customer_engagement_schedule();

    $command$

);

COMMIT;

-- =====================================================
-- NON-SENSITIVE VERIFICATION
-- =====================================================

SELECT

    jobname,

    schedule,

    active

FROM cron.job

WHERE jobname =
    'golden-rose-customer-engagement';

SELECT

    EXISTS (

        SELECT 1

        FROM vault.secrets

        WHERE name =
            'golden_rose_engagement_worker_secret'

    ) AS worker_secret_configured,

    EXISTS (

        SELECT 1

        FROM vault.secrets

        WHERE name =
            'golden_rose_engagement_worker_url'

    ) AS worker_url_configured;
