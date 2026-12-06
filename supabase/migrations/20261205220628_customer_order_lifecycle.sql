BEGIN;

-- GOLDEN ROSE — CUSTOMER ORDER LIFECYCLE

CREATE TABLE golden_rose.customer_order_links (
    enquiry_id uuid PRIMARY KEY
        REFERENCES golden_rose.whatsapp_order_enquiries(id)
        ON DELETE RESTRICT,

    invoice_id uuid NOT NULL UNIQUE
        REFERENCES golden_rose_billing.documents(id)
        ON DELETE RESTRICT,

    fulfillment text NOT NULL DEFAULT 'awaiting'
        CHECK (
            fulfillment IN (
                'awaiting',
                'preparing',
                'dispatched',
                'delivered'
            )
        ),

    linked_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    updated_by uuid NOT NULL
);

CREATE TABLE golden_rose.customer_order_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    enquiry_id uuid NOT NULL
        REFERENCES golden_rose.whatsapp_order_enquiries(id)
        ON DELETE RESTRICT,

    stage text NOT NULL CHECK (
        stage IN (
            'prepared',
            'contacted',
            'confirmed',
            'cancelled',
            'awaiting_payment',
            'partially_paid',
            'paid',
            'preparing',
            'dispatched',
            'delivered',
            'invoice_voided'
        )
    ),

    created_at timestamptz NOT NULL DEFAULT now(),

    UNIQUE (enquiry_id, stage)
);

ALTER TABLE golden_rose.customer_order_links
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE golden_rose.customer_order_events
    ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON
    golden_rose.customer_order_links,
    golden_rose.customer_order_events
FROM PUBLIC, anon, authenticated;

ALTER TABLE golden_rose.engagement_campaigns
    ADD COLUMN order_event_id uuid UNIQUE
        REFERENCES golden_rose.customer_order_events(id)
        ON DELETE RESTRICT;

-- =====================================================
-- AUTHORITATIVE CUSTOMER ORDER PROJECTION
-- =====================================================

CREATE FUNCTION golden_rose.customer_order_snapshot(
    p_id uuid
)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $fn$

    SELECT jsonb_build_object(

        'stage',

        CASE
            WHEN e.status = 'cancelled'
                THEN 'cancelled'

            WHEN d.state = 'voided'
                THEN 'invoice_voided'

            WHEN d.id IS NULL
                THEN e.status

            WHEN p.paid = 0
                THEN 'awaiting_payment'

            WHEN p.paid < d.total_minor
                THEN 'partially_paid'

            WHEN l.fulfillment = 'awaiting'
                THEN 'paid'

            ELSE l.fulfillment
        END,

        'invoice',

        CASE
            WHEN d.id IS NULL THEN NULL

            ELSE jsonb_build_object(
                'number', d.invoice_number::text,
                'state', d.state,
                'issuedAt', d.issued_at,
                'totalMinor', d.total_minor,
                'paidMinor', p.paid,

                'balanceMinor',
                CASE
                    WHEN d.state = 'issued'
                    THEN greatest(d.total_minor - p.paid, 0)
                    ELSE NULL
                END,

                'receipts', p.receipts
            )
        END,

        'events',

        coalesce(
            (
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'stage', v.stage,
                        'at', v.created_at
                    )
                    ORDER BY v.created_at, v.id
                )
                FROM golden_rose.customer_order_events v
                WHERE v.enquiry_id = e.id
            ),
            '[]'::jsonb
        )
    )

    FROM golden_rose.whatsapp_order_enquiries e

    LEFT JOIN golden_rose.customer_order_links l
        ON l.enquiry_id = e.id

    LEFT JOIN golden_rose_billing.documents d
        ON d.id = l.invoice_id

    LEFT JOIN LATERAL (

        SELECT
            coalesce(sum(b.amount_minor), 0)::bigint AS paid,

            coalesce(
                jsonb_agg(
                    jsonb_build_object(
                        'number', s.sale_number::text,
                        'amountMinor', b.amount_minor,
                        'recordedAt', s.created_at
                    )
                    ORDER BY s.created_at, s.id
                )
                FILTER (
                    WHERE s.id IS NOT NULL
                        AND s.status = 'completed'
                ),
                '[]'::jsonb
            ) AS receipts

        FROM golden_rose_billing.payments b

        LEFT JOIN golden_rose.pos_sales s
            ON s.id = b.pos_sale_id

        WHERE b.document_id = d.id
            AND b.status = 'verified'

    ) p ON true

    WHERE e.id = p_id;

$fn$;

-- =====================================================
-- LIFECYCLE EVENTS AND PRIVATE NOTIFICATIONS
-- =====================================================

CREATE FUNCTION golden_rose.customer_order_record(
    p_id uuid
)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $fn$

DECLARE
    e golden_rose.whatsapp_order_enquiries%ROWTYPE;
    v_stage text;
    v_event uuid;
    v_title text;

BEGIN
    SELECT *
    INTO e
    FROM golden_rose.whatsapp_order_enquiries
    WHERE id = p_id;

    IF NOT FOUND THEN
        RETURN;
    END IF;

    v_stage :=
        golden_rose.customer_order_snapshot(p_id)->>'stage';

    IF v_stage IS NULL THEN
        RETURN;
    END IF;

    INSERT INTO golden_rose.customer_order_events (
        enquiry_id,
        stage
    )
    VALUES (p_id, v_stage)

    ON CONFLICT (enquiry_id, stage)
        DO NOTHING

    RETURNING id INTO v_event;

    IF v_event IS NULL OR e.customer_id IS NULL THEN
        RETURN;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM auth.users u
        WHERE u.id = e.customer_id
            AND u.email_confirmed_at IS NOT NULL
            AND NOT coalesce(u.is_anonymous, false)
            AND NOT EXISTS (
                SELECT 1
                FROM golden_rose.staff_members s
                WHERE s.user_id = u.id
            )
    ) THEN
        RETURN;
    END IF;

    v_title := CASE v_stage
        WHEN 'prepared' THEN 'Order request recorded'
        WHEN 'contacted' THEN 'Store contact recorded'
        WHEN 'confirmed' THEN 'Order request confirmed'
        WHEN 'cancelled' THEN 'Order request cancelled'
        WHEN 'awaiting_payment' THEN 'Invoice available'
        WHEN 'partially_paid' THEN 'Partial payment verified'
        WHEN 'paid' THEN 'Payment verified'
        WHEN 'preparing' THEN 'Order being prepared'
        WHEN 'dispatched' THEN 'Order dispatched'
        WHEN 'delivered' THEN 'Order delivered'
        WHEN 'invoice_voided' THEN 'Invoice voided'
    END;

    INSERT INTO golden_rose.engagement_campaigns (
        id,
        title,
        body,
        kind,
        audience,
        state,
        publish_at,
        published_at,
        push,
        order_event_id
    )
    VALUES (
        v_event,
        v_title,

        'Reference GR-WA-' ||
        lpad(
            e.reference_number::text,
            greatest(
                7,
                length(e.reference_number::text)
            ),
            '0'
        ) ||
        '. View My order requests in your account for details.',

        'general',
        'registered',
        'published',
        now(),
        now(),
        false,
        v_event
    );

    INSERT INTO golden_rose.engagement_recipients (
        campaign_id,
        customer_id
    )
    VALUES (v_event, e.customer_id);

END;
$fn$;

-- =====================================================
-- AUTOMATIC SOURCE-OF-TRUTH EVENT TRIGGERS
-- =====================================================

CREATE FUNCTION golden_rose.customer_order_enquiry_trigger()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $fn$
BEGIN
    PERFORM golden_rose.customer_order_record(NEW.id);
    RETURN NEW;
END;
$fn$;

CREATE FUNCTION golden_rose.customer_order_billing_trigger()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $fn$

DECLARE
    v_invoice uuid;
    v_enquiry uuid;

BEGIN
    IF TG_TABLE_NAME = 'payments' THEN
        v_invoice := NEW.document_id;
    ELSE
        v_invoice := NEW.id;
    END IF;

    SELECT enquiry_id
    INTO v_enquiry
    FROM golden_rose.customer_order_links
    WHERE invoice_id = v_invoice;

    IF v_enquiry IS NOT NULL THEN
        PERFORM golden_rose.customer_order_record(v_enquiry);
    END IF;

    RETURN NEW;
END;
$fn$;

CREATE TRIGGER customer_order_enquiry_event

AFTER INSERT OR UPDATE OF status

ON golden_rose.whatsapp_order_enquiries

FOR EACH ROW
EXECUTE FUNCTION golden_rose.customer_order_enquiry_trigger();

CREATE TRIGGER customer_order_payment_event

AFTER INSERT OR UPDATE OF status

ON golden_rose_billing.payments

FOR EACH ROW
EXECUTE FUNCTION golden_rose.customer_order_billing_trigger();

CREATE TRIGGER customer_order_invoice_event

AFTER UPDATE OF state

ON golden_rose_billing.documents

FOR EACH ROW
EXECUTE FUNCTION golden_rose.customer_order_billing_trigger();

-- =====================================================
-- PRIVATE CUSTOMER TRACKING API
-- =====================================================

CREATE FUNCTION public.gr_customer_order_tracking(
    p_reference text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$

DECLARE
    v_user uuid := auth.uid();
    v_session text := auth.jwt()->>'session_id';
    v_id uuid;

BEGIN
    IF v_user IS NULL

        OR coalesce(v_session, '') !~*
            '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'

    THEN
        RAISE EXCEPTION 'Verified customer session required'
            USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM auth.users u

        JOIN auth.sessions s
            ON s.user_id = u.id

        WHERE u.id = v_user
            AND s.id = v_session::uuid

            AND (
                s.not_after IS NULL
                OR s.not_after > now()
            )

            AND u.email_confirmed_at IS NOT NULL
            AND NOT coalesce(u.is_anonymous, false)

            AND (
                u.banned_until IS NULL
                OR u.banned_until <= now()
            )

            AND NOT EXISTS (
                SELECT 1
                FROM golden_rose.staff_members st
                WHERE st.user_id = u.id
            )
    ) THEN
        RAISE EXCEPTION 'Verified customer session required'
            USING ERRCODE = '42501';
    END IF;

    IF coalesce(p_reference, '') !~
        '^GR-WA-[0-9]{7,18}$'
    THEN
        RAISE EXCEPTION 'Invalid reference'
            USING ERRCODE = '22023';
    END IF;

    SELECT id
    INTO v_id
    FROM golden_rose.whatsapp_order_enquiries
    WHERE customer_id = v_user
        AND reference_number =
            substring(p_reference FROM 7)::bigint;

    IF v_id IS NULL THEN
        RAISE EXCEPTION 'Order request not found'
            USING ERRCODE = '42501';
    END IF;

    RETURN golden_rose.customer_order_snapshot(v_id);

END;
$fn$;

-- =====================================================
-- OWNER ORDER MANAGEMENT
-- =====================================================

CREATE FUNCTION public.gr_customer_order_manage(
    p_action text,
    p_input jsonb DEFAULT '{}'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$

DECLARE
    e golden_rose.whatsapp_order_enquiries%ROWTYPE;
    d golden_rose_billing.documents%ROWTYPE;
    l golden_rose.customer_order_links%ROWTYPE;

    v_id uuid;
    v_email text;
    v_stage text;
    v_list jsonb;
    v_paid bigint;
    v_next text;

BEGIN
    IF NOT coalesce(
        golden_rose.can_manage_customer_appearance(),
        false
    )

    OR NOT coalesce(
        golden_rose.whatsapp_staff_allowed(),
        false
    )

    THEN
        RAISE EXCEPTION 'Active owner session required'
            USING ERRCODE = '42501';
    END IF;

    IF p_action = 'list' THEN

        v_list :=
            public.gr_whatsapp_enquiry_staff(
                20,
                coalesce(
                    (p_input->>'offset')::integer,
                    0
                ),
                'all'
            );

        RETURN jsonb_set(
            v_list,
            '{items}',

            coalesce(
                (
                    SELECT jsonb_agg(

                        x.value ||

                        jsonb_build_object(
                            'tracking',

                            golden_rose.customer_order_snapshot(
                                (x.value->>'id')::uuid
                            )
                        )

                        ORDER BY x.ordinality
                    )

                    FROM jsonb_array_elements(
                        v_list->'items'
                    ) WITH ORDINALITY x
                ),

                '[]'::jsonb
            )
        );
    END IF;

    v_id := (p_input->>'id')::uuid;

    IF p_action = 'enquiry' THEN
        RETURN public.gr_whatsapp_enquiry_update(
            v_id,
            p_input->>'status'
        );
    END IF;

    IF p_input->'confirm'
        IS DISTINCT FROM 'true'::jsonb
    THEN
        RAISE EXCEPTION 'Explicit confirmation required'
            USING ERRCODE = '22023';
    END IF;

    SELECT *
    INTO e
    FROM golden_rose.whatsapp_order_enquiries
    WHERE id = v_id
    FOR UPDATE;

    IF NOT FOUND
        OR e.status <> 'confirmed'
        OR e.customer_id IS NULL
    THEN
        RAISE EXCEPTION
            'Select a confirmed registered customer enquiry'
            USING ERRCODE = '22023';
    END IF;

    -- LINK AN EXISTING ISSUED INVOICE

    IF p_action = 'link' THEN

        IF coalesce(
            p_input->>'invoiceNumber',
            ''
        ) !~ '^[0-9]{1,15}$'
        THEN
            RAISE EXCEPTION 'Invalid invoice number'
                USING ERRCODE = '22023';
        END IF;

        SELECT *
        INTO d
        FROM golden_rose_billing.documents

        WHERE invoice_number =
            (p_input->>'invoiceNumber')::bigint

            AND kind = 'invoice'
            AND state = 'issued'

        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Issued invoice not found'
                USING ERRCODE = '22023';
        END IF;

        SELECT lower(trim(u.email))
        INTO v_email
        FROM auth.users u

        WHERE u.id = e.customer_id
            AND u.email_confirmed_at IS NOT NULL
            AND NOT coalesce(u.is_anonymous, false)

            AND NOT EXISTS (
                SELECT 1
                FROM golden_rose.staff_members st
                WHERE st.user_id = u.id
            );

        IF coalesce(v_email, '') = ''

            OR lower(
                trim(
                    coalesce(d.customer->>'email', '')
                )
            ) <> v_email

        THEN
            RAISE EXCEPTION
                'Invoice email must match verified customer email'
                USING ERRCODE = '22023';
        END IF;

        -- Require matching product variants and quantities.

        IF EXISTS (
            SELECT
            FROM jsonb_array_elements(d.lines) x
            WHERE coalesce(x->>'variantId', '') = ''

                OR coalesce(x->>'quantity', '') !~
                    '^[1-9][0-9]{0,8}$'
        )

        OR EXISTS (
            SELECT
            FROM jsonb_array_elements(e.items) x
            WHERE coalesce(x->>'variantId', '') = ''

                OR coalesce(x->>'quantity', '') !~
                    '^[1-9][0-9]{0,8}$'
        )

        OR (
            SELECT jsonb_object_agg(variant, qty)

            FROM (
                SELECT
                    x->>'variantId' AS variant,

                    sum(
                        (x->>'quantity')::bigint
                    ) AS qty

                FROM jsonb_array_elements(d.lines) x
                GROUP BY 1
            ) t
        )

        IS DISTINCT FROM (
            SELECT jsonb_object_agg(variant, qty)

            FROM (
                SELECT
                    x->>'variantId' AS variant,

                    sum(
                        (x->>'quantity')::bigint
                    ) AS qty

                FROM jsonb_array_elements(e.items) x
                GROUP BY 1
            ) t
        )

        THEN
            RAISE EXCEPTION
                'Invoice variants and quantities must match the enquiry'
                USING ERRCODE = '22023';
        END IF;

        INSERT INTO golden_rose.customer_order_links (
            enquiry_id,
            invoice_id,
            updated_by
        )

        VALUES (
            e.id,
            d.id,
            auth.uid()
        )

        ON CONFLICT (enquiry_id)
            DO NOTHING;

        IF NOT EXISTS (
            SELECT
            FROM golden_rose.customer_order_links
            WHERE enquiry_id = e.id
                AND invoice_id = d.id
        ) THEN
            RAISE EXCEPTION
                'Enquiry already linked to another invoice'
                USING ERRCODE = '22023';
        END IF;

    -- ADVANCE VERIFIED ORDER FULFILLMENT

    ELSIF p_action = 'advance' THEN

        SELECT *
        INTO l
        FROM golden_rose.customer_order_links
        WHERE enquiry_id = e.id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Link an issued invoice first'
                USING ERRCODE = '22023';
        END IF;

        SELECT *
        INTO d
        FROM golden_rose_billing.documents
        WHERE id = l.invoice_id
        FOR UPDATE;

        SELECT coalesce(sum(amount_minor), 0)
        INTO v_paid
        FROM golden_rose_billing.payments

        WHERE document_id = d.id
            AND status = 'verified';

        IF d.state <> 'issued'
            OR v_paid < d.total_minor
        THEN
            RAISE EXCEPTION 'Verified full payment required'
                USING ERRCODE = '22023';
        END IF;

        v_next := p_input->>'status';

        IF v_next IS NULL

        OR NOT (
            (l.fulfillment = 'awaiting'
                AND v_next = 'preparing')

            OR (l.fulfillment = 'preparing'
                AND v_next = 'dispatched')

            OR (l.fulfillment = 'dispatched'
                AND v_next = 'delivered')
        )
        THEN
            RAISE EXCEPTION 'Invalid fulfillment transition'
                USING ERRCODE = '22023';
        END IF;

        UPDATE golden_rose.customer_order_links

        SET
            fulfillment = v_next,
            updated_at = now(),
            updated_by = auth.uid()

        WHERE enquiry_id = e.id;

    ELSE
        RAISE EXCEPTION 'Unsupported order operation'
            USING ERRCODE = '22023';
    END IF;

    PERFORM golden_rose.customer_order_record(e.id);

    RETURN golden_rose.customer_order_snapshot(e.id);

END;
$fn$;

-- =====================================================
-- INTEGRATE EXISTING NOTIFICATION INBOX
--
-- Preserve existing feed and owner RPC contracts.
-- Abort migration if the expected source differs.
-- =====================================================

DO $patch$

DECLARE
    v_feed text;
    v_owner text;

BEGIN
    v_feed := pg_get_functiondef(
        'public.gr_engagement_feed(text,integer)'::regprocedure
    );

    IF strpos(
        v_feed,
        'c.id,c.title,c.body,c.kind,c.published_at'
    ) = 0
    THEN
        RAISE EXCEPTION 'Unexpected engagement feed version';
    END IF;

    EXECUTE replace(
        v_feed,

        'c.id,c.title,c.body,c.kind,c.published_at',

        'c.id,c.title,c.body,CASE WHEN c.order_event_id IS NOT NULL THEN ''orders'' ELSE c.kind END AS kind,c.published_at'
    );

    v_owner := pg_get_functiondef(
        'public.gr_engagement_owner(text,jsonb)'::regprocedure
    );

    IF strpos(
        v_owner,

        'FROM golden_rose.engagement_campaigns e ORDER BY sort_at DESC,id LIMIT 50'
    ) = 0
    THEN
        RAISE EXCEPTION 'Unexpected engagement owner version';
    END IF;

    v_owner := replace(
        v_owner,

        'FROM golden_rose.engagement_campaigns e ORDER BY sort_at DESC,id LIMIT 50',

        'FROM golden_rose.engagement_campaigns e WHERE e.order_event_id IS NULL ORDER BY sort_at DESC,id LIMIT 50'
    );

    v_owner := replace(
        replace(
            v_owner,
            'to_jsonb(found)',
            'to_jsonb(matched_customer)'
        ),

        'LIMIT 15) found)',
        'LIMIT 15) matched_customer)'
    );

    EXECUTE v_owner;

END;
$patch$;

-- Protect automatically generated order notifications
-- from manual marketing edits and deletion.

CREATE FUNCTION golden_rose.protect_order_notice()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $fn$
BEGIN
    IF OLD.order_event_id IS NOT NULL THEN
        RAISE EXCEPTION
            'Automatic order notifications are immutable'
            USING ERRCODE = '42501';
    END IF;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;

    RETURN NEW;
END;
$fn$;

CREATE TRIGGER protect_order_notice

BEFORE UPDATE OR DELETE

ON golden_rose.engagement_campaigns

FOR EACH ROW
EXECUTE FUNCTION golden_rose.protect_order_notice();

-- =====================================================
-- RESTRICT PRIVATE FUNCTIONS AND PUBLIC API ACCESS
-- =====================================================

REVOKE ALL ON FUNCTION
    golden_rose.customer_order_snapshot(uuid),
    golden_rose.customer_order_record(uuid),
    golden_rose.customer_order_enquiry_trigger(),
    golden_rose.customer_order_billing_trigger(),
    golden_rose.protect_order_notice()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
    public.gr_customer_order_tracking(text),
    public.gr_customer_order_manage(text, jsonb)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.gr_customer_order_tracking(text),
    public.gr_customer_order_manage(text, jsonb)
TO authenticated;

COMMIT;