BEGIN;

-- =====================================================
-- GOLDEN ROSE PERFUME
-- PRIVATE CUSTOMER DELIVERY PROFILES
-- =====================================================

CREATE TABLE IF NOT EXISTS
    golden_rose.customer_delivery_profiles (

    customer_id uuid PRIMARY KEY
        REFERENCES auth.users(id)
        ON DELETE CASCADE,

    phone text NOT NULL DEFAULT '',

    addresses jsonb NOT NULL DEFAULT '[]'::jsonb,

    default_address_id uuid,

    revision integer NOT NULL DEFAULT 0,

    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT delivery_phone_length
        CHECK (char_length(phone) <= 30),

    CONSTRAINT delivery_addresses_array
        CHECK (jsonb_typeof(addresses) = 'array'),

    CONSTRAINT delivery_addresses_limit
        CHECK (jsonb_array_length(addresses) <= 8),

    CONSTRAINT delivery_revision_valid
        CHECK (revision >= 0)
);

ALTER TABLE golden_rose.customer_delivery_profiles
    ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
    golden_rose.customer_delivery_profiles
FROM PUBLIC, anon, authenticated;

-- =====================================================
-- CUSTOMER DELIVERY API
--
-- Access is restricted to the current verified customer.
-- No caller-supplied customer ID is accepted.
--
-- All address validation and revision checking happens
-- inside the database transaction.
-- =====================================================

CREATE OR REPLACE FUNCTION public.gr_customer_delivery(

    p_action text,

    p_input jsonb DEFAULT '{}'::jsonb

)

RETURNS jsonb

LANGUAGE plpgsql

SECURITY DEFINER

SET search_path = ''

AS $function$

DECLARE

    v_customer uuid := auth.uid();

    v_session text :=
        auth.jwt()->>'session_id';

    v_profile
        golden_rose.customer_delivery_profiles%ROWTYPE;

    v_phone text;

    v_addresses jsonb;

    v_normalized jsonb := '[]'::jsonb;

    v_address jsonb;

    v_address_id uuid;

    v_label text;

    v_details text;

    v_default uuid;

    v_seen uuid[] := ARRAY[]::uuid[];

    v_revision integer;

BEGIN

    -- =================================================
    -- VERIFY CUSTOMER IDENTITY AND ACTIVE SESSION
    -- =================================================

    IF v_customer IS NULL

        OR coalesce(v_session, '') !~*

            '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'

    THEN

        RAISE EXCEPTION
            'Verified customer sign-in is required.'

        USING ERRCODE = '42501';

    END IF;

    IF NOT EXISTS (

        SELECT 1

        FROM auth.users u

        JOIN auth.sessions s
            ON s.user_id = u.id

        WHERE u.id = v_customer

            AND s.id = v_session::uuid

            AND u.email_confirmed_at IS NOT NULL

            AND NOT coalesce(u.is_anonymous, false)

            AND NOT EXISTS (

                SELECT 1

                FROM golden_rose.staff_members staff

                WHERE staff.user_id = u.id

            )

    ) THEN

        RAISE EXCEPTION
            'Verified customer sign-in is required.'

        USING ERRCODE = '42501';

    END IF;

    -- =================================================
    -- READ SAVED DELIVERY PROFILE
    -- =================================================

    IF p_action = 'get' THEN

        SELECT *

        INTO v_profile

        FROM golden_rose.customer_delivery_profiles

        WHERE customer_id = v_customer;

        IF NOT FOUND THEN

            RETURN jsonb_build_object(

                'phone', '',

                'addresses', '[]'::jsonb,

                'defaultAddressId', NULL,

                'revision', 0

            );

        END IF;

    ELSIF p_action = 'save' THEN

        -- =============================================
        -- VALIDATE PROFILE REQUEST
        -- =============================================

        IF jsonb_typeof(p_input)
            IS DISTINCT FROM 'object'

            OR length(p_input::text) > 12000

            OR jsonb_typeof(p_input->'phone')
                IS DISTINCT FROM 'string'

            OR jsonb_typeof(p_input->'addresses')
                IS DISTINCT FROM 'array'

            OR jsonb_typeof(p_input->'revision')
                IS DISTINCT FROM 'number'

            OR coalesce(p_input->>'revision', '') !~
                '^(0|[1-9][0-9]{0,8})$'

        THEN

            RAISE EXCEPTION
                'Invalid delivery profile.'

            USING ERRCODE = '22023';

        END IF;

        v_phone :=
            trim(p_input->>'phone');

        v_addresses :=
            p_input->'addresses';

        v_revision :=
            (p_input->>'revision')::integer;

        -- =============================================
        -- PHONE VALIDATION
        -- =============================================

        IF v_phone <> '' AND (

            char_length(v_phone) > 30

            OR v_phone !~
                '^[+]?[0-9 ()-]{7,30}$'

            OR length(
                regexp_replace(
                    v_phone,
                    '[^0-9]',
                    '',
                    'g'
                )
            ) NOT BETWEEN 7 AND 15

        ) THEN

            RAISE EXCEPTION
                'Enter a valid phone number.'

            USING ERRCODE = '22023';

        END IF;

        IF jsonb_array_length(v_addresses) > 8 THEN

            RAISE EXCEPTION
                'A maximum of eight addresses may be saved.'

            USING ERRCODE = '22023';

        END IF;

        -- =============================================
        -- VALIDATE AND NORMALIZE EACH ADDRESS
        -- =============================================

        FOR v_address IN

            SELECT value

            FROM jsonb_array_elements(v_addresses)

        LOOP

            IF jsonb_typeof(v_address)
                IS DISTINCT FROM 'object'

                OR jsonb_typeof(v_address->'id')
                    IS DISTINCT FROM 'string'

                OR jsonb_typeof(v_address->'label')
                    IS DISTINCT FROM 'string'

                OR jsonb_typeof(v_address->'details')
                    IS DISTINCT FROM 'string'

                OR coalesce(v_address->>'id', '') !~*

                    '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'

            THEN

                RAISE EXCEPTION
                    'Invalid delivery address.'

                USING ERRCODE = '22023';

            END IF;

            v_address_id :=
                (v_address->>'id')::uuid;

            v_label :=
                trim(v_address->>'label');

            v_details :=
                trim(

                    regexp_replace(

                        v_address->>'details',

                        '[[:space:]]+',

                        ' ',

                        'g'

                    )

                );

            IF v_address_id = ANY(v_seen)

                OR char_length(v_label)
                    NOT BETWEEN 1 AND 40

                OR char_length(v_details)
                    NOT BETWEEN 1 AND 240

            THEN

                RAISE EXCEPTION
                    'Check your address label and delivery details.'

                USING ERRCODE = '22023';

            END IF;

            v_seen :=
                array_append(
                    v_seen,
                    v_address_id
                );

            v_normalized :=
                v_normalized ||

                jsonb_build_array(

                    jsonb_build_object(

                        'id', v_address_id,

                        'label', v_label,

                        'details', v_details

                    )

                );

        END LOOP;

        -- =============================================
        -- VALIDATE DEFAULT ADDRESS
        -- =============================================

        IF p_input->>'defaultAddressId'
            IS NOT NULL

        THEN

            IF (p_input->>'defaultAddressId') !~*

                '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'

            THEN

                RAISE EXCEPTION
                    'Invalid preferred delivery address.'

                USING ERRCODE = '22023';

            END IF;

            v_default :=
                (p_input->>'defaultAddressId')::uuid;

        END IF;

        IF cardinality(v_seen) > 0 THEN

            IF v_default IS NULL

                OR NOT (v_default = ANY(v_seen))

            THEN

                RAISE EXCEPTION
                    'Select one of your saved addresses.'

                USING ERRCODE = '22023';

            END IF;

        ELSIF v_default IS NOT NULL THEN

            RAISE EXCEPTION
                'No saved delivery address exists.'

            USING ERRCODE = '22023';

        END IF;

        -- =============================================
        -- SERIALIZE FIRST SAVE AND SUBSEQUENT UPDATES
        -- =============================================

        INSERT INTO golden_rose.customer_delivery_profiles (

            customer_id

        )

        VALUES (

            v_customer

        )

        ON CONFLICT (customer_id) DO NOTHING;

        SELECT *

        INTO v_profile

        FROM golden_rose.customer_delivery_profiles

        WHERE customer_id = v_customer

        FOR UPDATE;

        -- An old device cannot silently overwrite
        -- a more recently saved profile.

        IF v_profile.revision <> v_revision THEN

            RAISE EXCEPTION
                'Your delivery profile has changed. Reload it before saving.'

            USING ERRCODE = '40001';

        END IF;

        UPDATE golden_rose.customer_delivery_profiles

        SET

            phone = v_phone,

            addresses = v_normalized,

            default_address_id = v_default,

            revision = revision + 1,

            updated_at = now()

        WHERE customer_id = v_customer

        RETURNING *

        INTO v_profile;

    ELSE

        RAISE EXCEPTION
            'Unsupported customer delivery operation.'

        USING ERRCODE = '22023';

    END IF;

    -- =================================================
    -- RETURN ONLY THE CURRENT CUSTOMER'S PROFILE
    -- =================================================

    RETURN jsonb_build_object(

        'phone',
        v_profile.phone,

        'addresses',
        v_profile.addresses,

        'defaultAddressId',
        v_profile.default_address_id,

        'revision',
        v_profile.revision

    );

END;

$function$;

-- =====================================================
-- EXPLICIT API PERMISSIONS
-- =====================================================

REVOKE ALL ON FUNCTION
    public.gr_customer_delivery(text, jsonb)

FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.gr_customer_delivery(text, jsonb)

TO authenticated;

COMMIT;

-- =====================================================
-- INSTALLATION VERIFICATION
-- =====================================================

SELECT

    to_regclass(
        'golden_rose.customer_delivery_profiles'
    ) IS NOT NULL
        AS delivery_table_installed,

    to_regprocedure(
        'public.gr_customer_delivery(text,jsonb)'
    ) IS NOT NULL
        AS delivery_api_installed,

    has_function_privilege(
        'anon',
        'public.gr_customer_delivery(text,jsonb)',
        'EXECUTE'
    ) AS guest_api_access,

    has_function_privilege(
        'authenticated',
        'public.gr_customer_delivery(text,jsonb)',
        'EXECUTE'
    ) AS authenticated_api_access;