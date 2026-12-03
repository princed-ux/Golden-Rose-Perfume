
BEGIN;

CREATE TABLE IF NOT EXISTS
    golden_rose.customer_amara_usage (
        usage_day date NOT NULL,

        bucket text NOT NULL,

        request_count integer
            NOT NULL DEFAULT 0

            CHECK (request_count >= 0),

        PRIMARY KEY (
            usage_day,
            bucket
        )
    );

ALTER TABLE
    golden_rose.customer_amara_usage

ENABLE ROW LEVEL SECURITY;

REVOKE ALL
ON TABLE golden_rose.customer_amara_usage
FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION
    public.gr_customer_amara_claim(
        p_user_id uuid
    )

RETURNS boolean

LANGUAGE plpgsql

SECURITY DEFINER

SET search_path = ''

AS $function$

DECLARE
    v_day date :=
        timezone(
            'UTC',
            now()
        )::date;

    v_global_count integer;

    v_customer_count integer;

    v_customer_bucket text;

    v_customer_limit CONSTANT integer := 12;

    v_global_limit CONSTANT integer := 200;

BEGIN

    IF p_user_id IS NULL THEN
        RETURN false;
    END IF;

    v_customer_bucket :=
        'user:' || p_user_id::text;

    /*
     * Lock the daily global counter first.
     * This serializes allowance claims and
     * prevents concurrent requests from
     * bypassing either limit.
     */

    INSERT INTO
        golden_rose.customer_amara_usage (
            usage_day,
            bucket,
            request_count
        )

    VALUES (
        v_day,
        'global',
        0
    )

    ON CONFLICT (
        usage_day,
        bucket
    )

    DO NOTHING;

    SELECT request_count
    INTO v_global_count

    FROM golden_rose.customer_amara_usage

    WHERE usage_day = v_day
      AND bucket = 'global'

    FOR UPDATE;

    IF v_global_count >= v_global_limit THEN
        RETURN false;
    END IF;

    INSERT INTO
        golden_rose.customer_amara_usage (
            usage_day,
            bucket,
            request_count
        )

    VALUES (
        v_day,
        v_customer_bucket,
        0
    )

    ON CONFLICT (
        usage_day,
        bucket
    )

    DO NOTHING;

    SELECT request_count
    INTO v_customer_count

    FROM golden_rose.customer_amara_usage

    WHERE usage_day = v_day
      AND bucket = v_customer_bucket

    FOR UPDATE;

    IF v_customer_count >= v_customer_limit THEN
        RETURN false;
    END IF;

    UPDATE
        golden_rose.customer_amara_usage

    SET request_count =
        request_count + 1

    WHERE usage_day = v_day

      AND bucket IN (
          'global',
          v_customer_bucket
      );

    RETURN true;

END;

$function$;

REVOKE ALL
ON FUNCTION
    public.gr_customer_amara_claim(uuid)

FROM PUBLIC, anon, authenticated;

GRANT EXECUTE
ON FUNCTION
    public.gr_customer_amara_claim(uuid)

TO service_role;

COMMIT;
