
BEGIN;

-- GOLDEN ROSE — REVIEWED WHATSAPP ORDERS

CREATE TABLE golden_rose.whatsapp_order_reviews (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    enquiry_id uuid NOT NULL
        REFERENCES golden_rose.whatsapp_order_enquiries(id)
        ON DELETE RESTRICT,
    revision integer NOT NULL CHECK (revision > 0),
    location_id uuid NOT NULL
        REFERENCES golden_rose.locations(id),
    original_items jsonb NOT NULL
        CHECK (jsonb_typeof(original_items) = 'array'),
    original_total_minor bigint NOT NULL
        CHECK (original_total_minor >= 0),
    approved_items jsonb NOT NULL CHECK (
        jsonb_typeof(approved_items) = 'array'
        AND jsonb_array_length(approved_items) BETWEEN 1 AND 30
    ),
    approved_total_minor bigint NOT NULL
        CHECK (approved_total_minor > 0),
    review_note text NOT NULL DEFAULT ''
        CHECK (char_length(review_note) <= 500),
    share_token text NOT NULL UNIQUE
        CHECK (share_token ~ '^[a-f0-9]{64}$'),
    expires_at timestamptz NOT NULL
        DEFAULT (now() + interval '30 days'),
    reviewed_by uuid REFERENCES auth.users(id)
        ON DELETE SET NULL,
    reviewed_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (enquiry_id, revision)
);

CREATE TABLE golden_rose.whatsapp_order_stock (
    enquiry_id uuid NOT NULL
        REFERENCES golden_rose.customer_order_links(enquiry_id)
        ON DELETE RESTRICT,
    variant_id uuid NOT NULL,
    location_id uuid NOT NULL,
    quantity integer NOT NULL CHECK (quantity > 0),
    state text NOT NULL DEFAULT 'reserved'
        CHECK (state IN ('reserved', 'consumed', 'released')),
    PRIMARY KEY (enquiry_id, variant_id),
    FOREIGN KEY (variant_id, location_id)
        REFERENCES golden_rose.stock_balances(variant_id, location_id)
        ON DELETE RESTRICT
);

ALTER TABLE golden_rose.whatsapp_order_reviews
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE golden_rose.whatsapp_order_stock
    ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON
    golden_rose.whatsapp_order_reviews,
    golden_rose.whatsapp_order_stock
FROM PUBLIC, anon, authenticated;


-- =====================================================
-- RESERVE INVENTORY WHEN AN INVOICE IS LINKED
-- =====================================================

CREATE FUNCTION golden_rose.whatsapp_order_reserve()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $fn$
DECLARE
    r golden_rose.whatsapp_order_reviews%ROWTYPE;
    d golden_rose_billing.documents%ROWTYPE;
    e golden_rose.whatsapp_order_enquiries%ROWTYPE;
    x record;
BEGIN
    SELECT * INTO e
    FROM golden_rose.whatsapp_order_enquiries
    WHERE id = NEW.enquiry_id
    FOR UPDATE;

    SELECT * INTO r
    FROM golden_rose.whatsapp_order_reviews
    WHERE enquiry_id = e.id
    ORDER BY revision DESC
    LIMIT 1;

    IF NOT FOUND
        OR e.status <> 'confirmed'
        OR r.expires_at <= now()
        OR e.items IS DISTINCT FROM r.approved_items
    THEN
        RAISE EXCEPTION
            'Review this order before linking its invoice.'
            USING ERRCODE = '22023';
    END IF;

    SELECT * INTO d
    FROM golden_rose_billing.documents
    WHERE id = NEW.invoice_id
    FOR UPDATE;

    IF NOT FOUND
        OR d.kind <> 'invoice'
        OR d.state <> 'issued'
        OR d.location_id <> r.location_id
        OR d.subtotal_minor <> r.approved_total_minor
        OR d.discount_minor <> 0
        OR EXISTS (
            SELECT 1
            FROM golden_rose_billing.payments
            WHERE document_id = d.id
        )
        OR (
            SELECT jsonb_agg(
                jsonb_build_object(
                    'variantId', j->>'variantId',
                    'quantity', j->'quantity',
                    'priceMinor', j->'unitPriceMinor'
                )
                ORDER BY j->>'variantId'
            )
            FROM jsonb_array_elements(d.lines) j
        ) IS DISTINCT FROM (
            SELECT jsonb_agg(
                jsonb_build_object(
                    'variantId', j->>'variantId',
                    'quantity', j->'quantity',
                    'priceMinor', j->'priceMinor'
                )
                ORDER BY j->>'variantId'
            )
            FROM jsonb_array_elements(r.approved_items) j
        )
    THEN
        RAISE EXCEPTION
            'Invoice must match the reviewed order and have no existing payments.'
            USING ERRCODE = '22023';
    END IF;

    FOR x IN
        SELECT
            (v->>'variantId')::uuid AS variant_id,
            (v->>'quantity')::integer AS qty
        FROM jsonb_array_elements(r.approved_items) v
        ORDER BY 1
    LOOP
        UPDATE golden_rose.stock_balances
        SET reserved = reserved + x.qty,
            updated_at = now()
        WHERE variant_id = x.variant_id
            AND location_id = r.location_id
            AND on_hand - reserved >= x.qty;

        IF NOT FOUND THEN
            RAISE EXCEPTION
                'Insufficient stock to reserve this order.'
                USING ERRCODE = '22023';
        END IF;

        INSERT INTO golden_rose.whatsapp_order_stock (
            enquiry_id,
            variant_id,
            location_id,
            quantity
        )
        VALUES (
            e.id,
            x.variant_id,
            r.location_id,
            x.qty
        );
    END LOOP;

    RETURN NEW;
END;
$fn$;

CREATE TRIGGER whatsapp_order_reserve
AFTER INSERT ON golden_rose.customer_order_links
FOR EACH ROW
EXECUTE FUNCTION golden_rose.whatsapp_order_reserve();


-- =====================================================
-- CONSUME RESERVED STOCK ONCE AFTER PAYMENT
-- =====================================================

CREATE FUNCTION golden_rose.whatsapp_order_consume()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $fn$
DECLARE
    x golden_rose.whatsapp_order_stock%ROWTYPE;
    d golden_rose_billing.documents%ROWTYPE;
BEGIN
    IF OLD.fulfillment <> 'awaiting'
        OR NEW.fulfillment <> 'preparing'
    THEN
        RETURN NEW;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM golden_rose.whatsapp_order_reviews
        WHERE enquiry_id = NEW.enquiry_id
    ) THEN
        RETURN NEW;
    END IF;

    SELECT * INTO d
    FROM golden_rose_billing.documents
    WHERE id = NEW.invoice_id
    FOR UPDATE;

    IF d.state <> 'issued'
        OR (
            SELECT coalesce(sum(amount_minor), 0)
            FROM golden_rose_billing.payments
            WHERE document_id = d.id
                AND status = 'verified'
        ) < d.total_minor
    THEN
        RAISE EXCEPTION
            'Verified full payment required.'
            USING ERRCODE = '22023';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM golden_rose.whatsapp_order_stock
        WHERE enquiry_id = NEW.enquiry_id
            AND state = 'reserved'
    ) THEN
        RAISE EXCEPTION
            'Order stock reservation unavailable.'
            USING ERRCODE = '22023';
    END IF;

    FOR x IN
        SELECT *
        FROM golden_rose.whatsapp_order_stock
        WHERE enquiry_id = NEW.enquiry_id
            AND state = 'reserved'
        ORDER BY variant_id
        FOR UPDATE
    LOOP
        UPDATE golden_rose.stock_balances
        SET reserved = reserved - x.quantity,
            updated_at = now()
        WHERE variant_id = x.variant_id
            AND location_id = x.location_id
            AND reserved >= x.quantity;

        IF NOT FOUND THEN
            RAISE EXCEPTION
                'Order stock reservation is inconsistent.'
                USING ERRCODE = '22023';
        END IF;

        PERFORM golden_rose.sell_stock(
            auth.uid(),
            x.variant_id,
            x.location_id,
            x.quantity,
            'wa-order:' || x.enquiry_id::text
                || ':' || x.variant_id::text,
            'whatsapp_order',
            x.enquiry_id::text
        );

        UPDATE golden_rose.whatsapp_order_stock
        SET state = 'consumed'
        WHERE enquiry_id = x.enquiry_id
            AND variant_id = x.variant_id;
    END LOOP;

    RETURN NEW;
END;
$fn$;

CREATE TRIGGER whatsapp_order_consume
AFTER UPDATE OF fulfillment
ON golden_rose.customer_order_links
FOR EACH ROW
EXECUTE FUNCTION golden_rose.whatsapp_order_consume();


-- =====================================================
-- RELEASE STOCK IF AN UNPAID INVOICE IS VOIDED
-- =====================================================

CREATE FUNCTION golden_rose.whatsapp_order_release()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $fn$
DECLARE
    x golden_rose.whatsapp_order_stock%ROWTYPE;
BEGIN
    IF OLD.state <> 'issued'
        OR NEW.state <> 'voided'
    THEN
        RETURN NEW;
    END IF;

    FOR x IN
        SELECT s.*
        FROM golden_rose.whatsapp_order_stock s
        JOIN golden_rose.customer_order_links l
            ON l.enquiry_id = s.enquiry_id
        WHERE l.invoice_id = NEW.id
            AND s.state = 'reserved'
        ORDER BY s.variant_id
        FOR UPDATE OF s
    LOOP
        UPDATE golden_rose.stock_balances
        SET reserved = reserved - x.quantity,
            updated_at = now()
        WHERE variant_id = x.variant_id
            AND location_id = x.location_id
            AND reserved >= x.quantity;

        IF NOT FOUND THEN
            RAISE EXCEPTION
                'Order stock reservation is inconsistent.'
                USING ERRCODE = '22023';
        END IF;

        UPDATE golden_rose.whatsapp_order_stock
        SET state = 'released'
        WHERE enquiry_id = x.enquiry_id
            AND variant_id = x.variant_id;
    END LOOP;

    RETURN NEW;
END;
$fn$;

CREATE TRIGGER whatsapp_order_release
AFTER UPDATE OF state
ON golden_rose_billing.documents
FOR EACH ROW
EXECUTE FUNCTION golden_rose.whatsapp_order_release();


-- =====================================================
-- PREVENT DOUBLE RECORDING AS A POS TRANSACTION
-- =====================================================

CREATE FUNCTION golden_rose.whatsapp_order_payment_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $fn$
BEGIN
    IF NEW.source <> 'offline'
        AND EXISTS (
            SELECT 1
            FROM golden_rose.customer_order_links l
            JOIN golden_rose.whatsapp_order_reviews r
                ON r.enquiry_id = l.enquiry_id
            WHERE l.invoice_id = NEW.document_id
        )
    THEN
        RAISE EXCEPTION
            'WhatsApp order payments must be recorded as offline bank transfers, not POS receipts.'
            USING ERRCODE = '22023';
    END IF;

    RETURN NEW;
END;
$fn$;

CREATE TRIGGER whatsapp_order_payment_guard
BEFORE INSERT OR UPDATE OF source, document_id
ON golden_rose_billing.payments
FOR EACH ROW
EXECUTE FUNCTION golden_rose.whatsapp_order_payment_guard();

REVOKE ALL ON FUNCTION
    golden_rose.whatsapp_order_reserve(),
    golden_rose.whatsapp_order_consume(),
    golden_rose.whatsapp_order_release(),
    golden_rose.whatsapp_order_payment_guard()
FROM PUBLIC, anon, authenticated;


-- =====================================================
-- OWNER ORDER REVIEW AND FULFILMENT SERVICE
-- =====================================================

CREATE FUNCTION public.gr_whatsapp_order_review(
    p_reference text,
    p_action text DEFAULT 'get',
    p_input jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
    e golden_rose.whatsapp_order_enquiries%ROWTYPE;
    r golden_rose.whatsapp_order_reviews%ROWTYPE;
    l golden_rose.customer_order_links%ROWTYPE;
    d golden_rose_billing.documents%ROWTYPE;

    actor uuid := auth.uid();
    location uuid;

    original jsonb;
    original_total bigint;

    approved jsonb := '[]';
    lines jsonb := '[]';
    total bigint := 0;

    item jsonb;
    original_item jsonb;

    variant uuid;
    qty integer;

    seen uuid[] := ARRAY[]::uuid[];

    product record;
    doc jsonb;

    email_address text;
    today date;
    next_stage text;
    paid bigint;
BEGIN
    IF actor IS NULL
        OR NOT coalesce(
            golden_rose.whatsapp_staff_allowed(),
            false
        )
        OR NOT EXISTS (
            SELECT 1
            FROM golden_rose.staff_members
            WHERE user_id = actor
                AND role = 'owner'
                AND status = 'active'
                AND revoked_at IS NULL
        )
    THEN
        RAISE EXCEPTION
            'Authorized owner access required.'
            USING ERRCODE = '42501';
    END IF;

    IF coalesce(p_reference, '') !~ '^GR-WA-[0-9]{7,18}$'
        OR p_action IS NULL
        OR p_action NOT IN (
            'get',
            'review',
            'issue',
            'advance',
            'cancel'
        )
        OR jsonb_typeof(p_input) IS DISTINCT FROM 'object'
        OR octet_length(p_input::text) > 30000
    THEN
        RAISE EXCEPTION
            'Invalid order request.'
            USING ERRCODE = '22023';
    END IF;

    IF p_action = 'get' THEN
        SELECT * INTO e
        FROM golden_rose.whatsapp_order_enquiries
        WHERE reference_number =
            substring(p_reference FROM 7)::bigint;
    ELSE
        SELECT * INTO e
        FROM golden_rose.whatsapp_order_enquiries
        WHERE reference_number =
            substring(p_reference FROM 7)::bigint
        FOR UPDATE;
    END IF;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Order request not found.'
            USING ERRCODE = '22023';
    END IF;

    SELECT * INTO r
    FROM golden_rose.whatsapp_order_reviews
    WHERE enquiry_id = e.id
    ORDER BY revision DESC
    LIMIT 1;

    SELECT * INTO l
    FROM golden_rose.customer_order_links
    WHERE enquiry_id = e.id;

    IF p_action <> 'get' THEN
        IF p_input->'confirm'
            IS DISTINCT FROM 'true'::jsonb
            OR e.updated_at IS DISTINCT FROM
                (p_input->>'expectedUpdatedAt')::timestamptz
        THEN
            RAISE EXCEPTION
                'This order changed. Refresh it before continuing.'
                USING ERRCODE = '22023';
        END IF;

        IF e.status = 'cancelled' THEN
            RAISE EXCEPTION
                'This order has been cancelled.'
                USING ERRCODE = '22023';
        END IF;
    END IF;


    -- REVIEW AND REMOVE UNAVAILABLE PRODUCTS

    IF p_action = 'review' THEN
        IF l.invoice_id IS NOT NULL THEN
            RAISE EXCEPTION
                'An issued invoice cannot be changed here.'
                USING ERRCODE = '22023';
        END IF;

        location := (p_input->>'storeId')::uuid;

        IF NOT EXISTS (
            SELECT 1
            FROM golden_rose.locations
            WHERE id = location
                AND is_active
                AND location_type = 'store'
        ) THEN
            RAISE EXCEPTION
                'Select an active store.'
                USING ERRCODE = '22023';
        END IF;

        original := coalesce(r.original_items, e.items);
        original_total := coalesce(
            r.original_total_minor,
            e.total_minor
        );

        IF jsonb_typeof(p_input->'items')
            IS DISTINCT FROM 'array'
            OR jsonb_array_length(p_input->'items')
                NOT BETWEEN 1 AND 50
        THEN
            RAISE EXCEPTION
                'Invalid order items.'
                USING ERRCODE = '22023';
        END IF;

        FOR item IN
            SELECT value
            FROM jsonb_array_elements(p_input->'items')
            ORDER BY value->>'variantId'
        LOOP
            IF jsonb_typeof(item) <> 'object'
                OR coalesce(item->>'variantId', '') !~*
                    '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
                OR coalesce(item->>'quantity', '') !~
                    '^(0|[1-9][0-9]?)$'
            THEN
                RAISE EXCEPTION
                    'Invalid product or quantity.'
                    USING ERRCODE = '22023';
            END IF;

            variant := (item->>'variantId')::uuid;
            qty := (item->>'quantity')::integer;

            IF variant = ANY(seen) THEN
                RAISE EXCEPTION
                    'Duplicate order item.'
                    USING ERRCODE = '22023';
            END IF;

            seen := array_append(seen, variant);

            SELECT value INTO original_item
            FROM jsonb_array_elements(original)
            WHERE value->>'variantId' = variant::text;

            IF NOT FOUND
                OR qty > (original_item->>'quantity')::integer
                OR qty > 20
            THEN
                RAISE EXCEPTION
                    'Reviewed quantities cannot exceed the original request.'
                    USING ERRCODE = '22023';
            END IF;

            IF qty = 0 THEN
                CONTINUE;
            END IF;

            SELECT
                p.name,
                p.slug,
                v.sku,
                v.size_ml,
                v.price_minor,
                s.on_hand - s.reserved AS available
            INTO product
            FROM golden_rose.product_variants v
            JOIN golden_rose.products p
                ON p.id = v.product_id
            JOIN golden_rose.stock_balances s
                ON s.variant_id = v.id
                AND s.location_id = location
            WHERE v.id = variant
                AND p.is_active
                AND v.is_active
                AND v.currency = 'NGN'
                AND v.price_minor BETWEEN 1 AND 100000000000
            FOR SHARE OF p, v, s;

            IF NOT FOUND OR product.available < qty THEN
                RAISE EXCEPTION
                    'Insufficient available stock for a selected product.'
                    USING ERRCODE = '22023';
            END IF;

            approved := approved || jsonb_build_array(
                jsonb_build_object(
                    'variantId', variant,
                    'name', product.name,
                    'slug', product.slug,
                    'sku', product.sku,
                    'sizeMl', product.size_ml,
                    'quantity', qty,
                    'priceMinor', product.price_minor
                )
            );

            total := total + qty * product.price_minor;
        END LOOP;

        IF jsonb_array_length(approved) NOT BETWEEN 1 AND 30
            OR total <= 0
        THEN
            RAISE EXCEPTION
                'Keep between one and thirty available products.'
                USING ERRCODE = '22023';
        END IF;

        INSERT INTO golden_rose.whatsapp_order_reviews (
            enquiry_id,
            revision,
            location_id,
            original_items,
            original_total_minor,
            approved_items,
            approved_total_minor,
            review_note,
            share_token,
            reviewed_by
        )
        VALUES (
            e.id,
            coalesce(r.revision, 0) + 1,
            location,
            original,
            original_total,
            approved,
            total,
            left(coalesce(p_input->>'note', ''), 500),
            replace(gen_random_uuid()::text, '-', '')
                || replace(gen_random_uuid()::text, '-', ''),
            actor
        );

        UPDATE golden_rose.whatsapp_order_enquiries
        SET items = approved,
            total_minor = total,
            status = 'confirmed',
            updated_at = clock_timestamp(),
            updated_by = actor
        WHERE id = e.id;


    -- ISSUE THE INVOICE AND RESERVE STOCK

    ELSIF p_action = 'issue' THEN
        IF r.id IS NULL
            OR e.status <> 'confirmed'
            OR r.expires_at <= now()
        THEN
            RAISE EXCEPTION
                'Review the order first.'
                USING ERRCODE = '22023';
        END IF;

        IF l.invoice_id IS NOT NULL THEN
            RAISE EXCEPTION
                'An invoice already exists.'
                USING ERRCODE = '22023';
        END IF;

        IF NOT EXISTS (
            SELECT 1
            FROM golden_rose_billing.issuer_profiles
            WHERE location_id = r.location_id
        ) THEN
            RAISE EXCEPTION
                'Configure the store invoice issuer and tax settings first.'
                USING ERRCODE = '22023';
        END IF;

        FOR item IN
            SELECT value
            FROM jsonb_array_elements(e.items)
            ORDER BY value->>'variantId'
        LOOP
            variant := (item->>'variantId')::uuid;
            qty := (item->>'quantity')::integer;

            SELECT
                v.price_minor,
                s.on_hand - s.reserved AS available
            INTO product
            FROM golden_rose.product_variants v
            JOIN golden_rose.products p
                ON p.id = v.product_id
            JOIN golden_rose.stock_balances s
                ON s.variant_id = v.id
                AND s.location_id = r.location_id
            WHERE v.id = variant
                AND v.is_active
                AND p.is_active
                AND v.currency = 'NGN'
            FOR SHARE OF p, v;

            IF NOT FOUND
                OR product.available < qty
                OR product.price_minor IS DISTINCT FROM
                    (item->>'priceMinor')::bigint
            THEN
                RAISE EXCEPTION
                    'Stock or prices changed. Review the order again.'
                    USING ERRCODE = '22023';
            END IF;

            lines := lines || jsonb_build_array(
                jsonb_build_object(
                    'variantId', variant,
                    'quantity', qty
                )
            );
        END LOOP;

        email_address := coalesce(e.customer_email, '');

        IF e.customer_id IS NOT NULL THEN
            SELECT lower(trim(u.email))
            INTO email_address
            FROM auth.users u
            WHERE u.id = e.customer_id
                AND u.email_confirmed_at IS NOT NULL
                AND NOT coalesce(u.is_anonymous, false)
                AND NOT EXISTS (
                    SELECT 1
                    FROM golden_rose.staff_members s
                    WHERE s.user_id = u.id
                );

            IF coalesce(email_address, '') = '' THEN
                RAISE EXCEPTION
                    'The registered customer identity could not be verified.'
                    USING ERRCODE = '22023';
            END IF;
        END IF;

        today := (now() AT TIME ZONE 'Africa/Lagos')::date;

        doc := public.gr_billing(
            'save',
            jsonb_build_object(
                'requestKey', gen_random_uuid(),
                'storeId', r.location_id,
                'kind', 'invoice',
                'recipient', e.customer_name,
                'email', email_address,
                'phone', e.customer_phone,
                'company', '',
                'address', e.delivery_details,
                'issueDate', today,
                'dueDate', today + 7,
                'discountMinor', 0,
                'terms',
                    'Payment by bank transfer, subject to verification.',
                'notes', 'WhatsApp order ' || p_reference,
                'lines', lines
            )
        );

        SELECT * INTO d
        FROM golden_rose_billing.documents
        WHERE id = (doc->>'id')::uuid
        FOR UPDATE;

        IF NOT FOUND
            OR d.subtotal_minor <> r.approved_total_minor
        THEN
            RAISE EXCEPTION
                'Invoice subtotal does not match the reviewed order.'
                USING ERRCODE = '22023';
        END IF;

        doc := public.gr_billing(
            'issue',
            jsonb_build_object(
                'requestKey', gen_random_uuid(),
                'id', d.id,
                'revision', d.revision
            )
        );

        INSERT INTO golden_rose.customer_order_links (
            enquiry_id,
            invoice_id,
            updated_by
        )
        VALUES (
            e.id,
            d.id,
            actor
        );

        UPDATE golden_rose.whatsapp_order_enquiries
        SET updated_at = clock_timestamp(),
            updated_by = actor
        WHERE id = e.id;


    -- ADVANCE FULFILMENT ONLY AFTER VERIFIED PAYMENT

    ELSIF p_action = 'advance' THEN
        SELECT * INTO l
        FROM golden_rose.customer_order_links
        WHERE enquiry_id = e.id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION
                'Issue an invoice first.'
                USING ERRCODE = '22023';
        END IF;

        SELECT * INTO d
        FROM golden_rose_billing.documents
        WHERE id = l.invoice_id
        FOR UPDATE;

        SELECT coalesce(sum(amount_minor), 0)
        INTO paid
        FROM golden_rose_billing.payments
        WHERE document_id = d.id
            AND status = 'verified';

        IF d.state <> 'issued' OR paid < d.total_minor THEN
            RAISE EXCEPTION
                'Verified full payment required.'
                USING ERRCODE = '22023';
        END IF;

        next_stage := p_input->>'status';

        IF NOT coalesce(
            (
                l.fulfillment = 'awaiting'
                AND next_stage = 'preparing'
            )
            OR (
                l.fulfillment = 'preparing'
                AND next_stage = 'dispatched'
            )
            OR (
                l.fulfillment = 'dispatched'
                AND next_stage = 'delivered'
            ),
            false
        ) THEN
            RAISE EXCEPTION
                'Invalid fulfilment transition.'
                USING ERRCODE = '22023';
        END IF;

        UPDATE golden_rose.customer_order_links
        SET fulfillment = next_stage,
            updated_at = clock_timestamp(),
            updated_by = actor
        WHERE enquiry_id = e.id;

        UPDATE golden_rose.whatsapp_order_enquiries
        SET updated_at = clock_timestamp(),
            updated_by = actor
        WHERE id = e.id;


    -- CANCEL AN ORDER THAT HAS NO LINKED INVOICE

    ELSIF p_action = 'cancel' THEN
        IF l.invoice_id IS NOT NULL THEN
            RAISE EXCEPTION
                'Resolve the linked invoice in Invoice Studio first.'
                USING ERRCODE = '22023';
        END IF;

        UPDATE golden_rose.whatsapp_order_enquiries
        SET status = 'cancelled',
            updated_at = clock_timestamp(),
            updated_by = actor
        WHERE id = e.id;
    END IF;


    -- RETURN THE LATEST AUTHORITATIVE ORDER

    IF p_action <> 'get' THEN
        PERFORM golden_rose.customer_order_record(e.id);
    END IF;

    SELECT * INTO e
    FROM golden_rose.whatsapp_order_enquiries
    WHERE id = e.id;

    SELECT * INTO r
    FROM golden_rose.whatsapp_order_reviews
    WHERE enquiry_id = e.id
    ORDER BY revision DESC
    LIMIT 1;

    SELECT * INTO l
    FROM golden_rose.customer_order_links
    WHERE enquiry_id = e.id;

    RETURN jsonb_build_object(
        'reference', p_reference,
        'customerName', e.customer_name,
        'phone', e.customer_phone,
        'email', e.customer_email,
        'delivery', e.delivery_details,
        'status', e.status,
        'updatedAt', e.updated_at,
        'items', e.items,
        'totalMinor', e.total_minor,
        'originalItems', coalesce(r.original_items, e.items),
        'originalTotalMinor',
            coalesce(r.original_total_minor, e.total_minor),
        'revision', coalesce(r.revision, 0),
        'storeId', r.location_id,
        'shareToken', r.share_token,
        'expiresAt', r.expires_at,
        'invoiceId', l.invoice_id,
        'tracking', golden_rose.customer_order_snapshot(e.id),
        'stores', (
            SELECT coalesce(
                jsonb_agg(
                    jsonb_build_object(
                        'id', s.id,
                        'name', s.name,
                        'billingConfigured', EXISTS (
                            SELECT 1
                            FROM golden_rose_billing.issuer_profiles i
                            WHERE i.location_id = s.id
                        )
                    )
                    ORDER BY s.name
                ),
                '[]'
            )
            FROM golden_rose.locations s
            WHERE s.is_active
                AND s.location_type = 'store'
        )
    );

EXCEPTION
    WHEN invalid_text_representation
        OR invalid_datetime_format
        OR numeric_value_out_of_range
    THEN
        RAISE EXCEPTION
            'Invalid order details.'
            USING ERRCODE = '22023';
END;
$fn$;

REVOKE ALL ON FUNCTION
    public.gr_whatsapp_order_review(text, text, jsonb)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.gr_whatsapp_order_review(text, text, jsonb)
TO authenticated;


-- =====================================================
-- PRIVATE CUSTOMER-FACING ORDER SUMMARY
-- =====================================================

CREATE FUNCTION public.gr_whatsapp_order_quote(
    p_token text
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
    SELECT jsonb_build_object(
        'reference',
            'GR-WA-' || lpad(
                e.reference_number::text,
                greatest(
                    7,
                    length(e.reference_number::text)
                ),
                '0'
            ),
        'revision', r.revision,
        'items', r.approved_items,
        'totalMinor', r.approved_total_minor,
        'stage', t.snapshot->>'stage',
        'invoice', CASE
            WHEN t.snapshot->'invoice' IS NULL
                OR t.snapshot->'invoice' = 'null'::jsonb
            THEN NULL
            ELSE jsonb_build_object(
                'number', t.snapshot->'invoice'->>'number',
                'state', t.snapshot->'invoice'->>'state',
                'totalMinor',
                    t.snapshot->'invoice'->'totalMinor',
                'paidMinor',
                    t.snapshot->'invoice'->'paidMinor',
                'balanceMinor',
                    t.snapshot->'invoice'->'balanceMinor'
            )
        END,
        'expiresAt', r.expires_at
    )
    FROM golden_rose.whatsapp_order_reviews r
    JOIN golden_rose.whatsapp_order_enquiries e
        ON e.id = r.enquiry_id
    CROSS JOIN LATERAL (
        SELECT golden_rose.customer_order_snapshot(e.id)
            AS snapshot
    ) t
    WHERE coalesce(p_token, '') ~ '^[a-f0-9]{64}$'
        AND r.share_token = p_token
        AND r.expires_at > now()
        AND NOT EXISTS (
            SELECT 1
            FROM golden_rose.whatsapp_order_reviews n
            WHERE n.enquiry_id = r.enquiry_id
                AND n.revision > r.revision
        );
$fn$;

REVOKE ALL ON FUNCTION
    public.gr_whatsapp_order_quote(text)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.gr_whatsapp_order_quote(text)
TO anon, authenticated;

COMMIT;
