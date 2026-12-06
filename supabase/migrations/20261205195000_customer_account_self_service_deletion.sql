BEGIN;

-- =====================================================
-- GOLDEN ROSE PERFUME
-- SECURE CUSTOMER ACCOUNT DELETION
-- =====================================================

CREATE OR REPLACE FUNCTION
    public.gr_customer_delete_account(
        p_confirmation text
    )

RETURNS jsonb

LANGUAGE plpgsql

SECURITY DEFINER

SET search_path = ''

AS $function$

DECLARE

    v_user uuid := auth.uid();

    v_session text :=
        auth.jwt()->>'session_id';

    v_deleted integer;

BEGIN

    -- Explicit confirmation is mandatory.

    IF p_confirmation IS DISTINCT FROM
        'DELETE MY ACCOUNT'

    THEN

        RAISE EXCEPTION
            'Explicit account deletion confirmation is required.'

        USING ERRCODE = '22023';

    END IF;

    -- Verify the authenticated identity.

    IF v_user IS NULL

        OR coalesce(v_session, '') !~*

            '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'

    THEN

        RAISE EXCEPTION
            'Sign in again before deleting your account.'

        USING ERRCODE = '42501';

    END IF;

    -- Lock and verify the customer authentication record.

    PERFORM 1

    FROM auth.users u

    WHERE u.id = v_user

        AND u.email_confirmed_at IS NOT NULL

        AND NOT coalesce(u.is_anonymous, false)

    FOR UPDATE;

    IF NOT FOUND THEN

        RAISE EXCEPTION
            'Verified customer sign-in is required.'

        USING ERRCODE = '42501';

    END IF;

    -- Require recent password authentication.
    -- A refreshed old access token is insufficient.

    IF NOT EXISTS (

        SELECT 1

        FROM auth.sessions s

        JOIN auth.mfa_amr_claims m

            ON m.session_id = s.id

        WHERE s.id = v_session::uuid

            AND s.user_id = v_user

            AND (
                s.not_after IS NULL
                OR s.not_after > now()
            )

            AND s.created_at BETWEEN
                now() - interval '5 minutes'
                AND now()

            AND m.authentication_method = 'password'

            AND m.created_at BETWEEN
                now() - interval '5 minutes'
                AND now()

    ) THEN

        RAISE EXCEPTION
            'Confirm your password again before deleting your account.'

        USING ERRCODE = '42501';

    END IF;

    -- Protect all known staff and employment identities.
    -- This includes inactive or previously assigned staff.

    IF EXISTS (

        SELECT 1

        FROM golden_rose.staff_members

        WHERE user_id = v_user

    )

    OR EXISTS (

        SELECT 1

        FROM golden_rose_employment.profiles

        WHERE user_id = v_user

    )

    OR EXISTS (

        SELECT 1

        FROM golden_rose_employment.account_provisions

        WHERE user_id = v_user

    )

    OR EXISTS (

        SELECT 1

        FROM golden_rose_employment.password_enrollment

        WHERE user_id = v_user

    )

    OR EXISTS (

        SELECT 1

        FROM golden_rose_employment.staff_module_access

        WHERE user_id = v_user

    )

    THEN

        RAISE EXCEPTION
            'Staff accounts cannot be deleted through customer settings.'

        USING ERRCODE = '42501';

    END IF;

    -- Prevent accidental removal of storage-owned records.

    IF EXISTS (

        SELECT 1

        FROM storage.objects

        WHERE owner = v_user

            OR owner_id = v_user::text

    ) THEN

        RAISE EXCEPTION
            'This account requires a storage ownership review.'

        USING ERRCODE = '55000';

    END IF;

    -- Remove individual customer Amara usage counters.
    -- Preserve the store-wide usage counter.

    DELETE FROM golden_rose.customer_amara_usage

    WHERE bucket = 'user:' || v_user::text;

    -- Remove the authenticated customer.
    --
    -- Existing foreign-key relationships cascade to:
    --
    -- Customer delivery profiles
    -- Customer shopping records
    -- Wishlist records
    -- Notification preferences
    -- Notification read records
    -- Registered push installations
    -- Queued customer notifications
    -- Authentication sessions
    --
    -- Existing order enquiries remain detached
    -- business records.

    DELETE FROM auth.users

    WHERE id = v_user;

    GET DIAGNOSTICS v_deleted = ROW_COUNT;

    IF v_deleted <> 1 THEN

        RAISE EXCEPTION
            'Account deletion could not be verified.';

    END IF;

    RETURN jsonb_build_object(
        'deleted',
        true
    );

END;

$function$;

-- Prevent anonymous execution.

REVOKE ALL ON FUNCTION
    public.gr_customer_delete_account(text)

FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.gr_customer_delete_account(text)

TO authenticated;

COMMIT;