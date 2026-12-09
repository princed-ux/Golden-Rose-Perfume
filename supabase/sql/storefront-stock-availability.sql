
BEGIN;

/* =========================================================
   GOLDEN ROSE PERFUME
   STOREFRONT STOCK AVAILABILITY

   Availability = Physical stock - Reserved stock.

   Only active retail stores participate in online
   availability.

   An order enquiry does not reserve or deduct stock.
   Stock reservation continues through the existing
   owner invoice and order-review workflow.
========================================================= */


/* =========================================================
   1. SHARED INVENTORY AVAILABILITY FUNCTION

   The existing order-review workflow selects one
   fulfilment store.

   Therefore, do not combine stock from multiple
   stores into an artificially large order quantity.

   Return the maximum available quantity at an
   eligible individual retail store.
========================================================= */

CREATE OR REPLACE FUNCTION
golden_rose.gr_online_available_quantity(
    p_variant_id uuid
)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$

    SELECT COALESCE(
        MAX(
            GREATEST(
                s.on_hand - s.reserved,
                0
            )
        ),
        0
    )::integer

    FROM golden_rose.stock_balances s

    INNER JOIN golden_rose.locations l
        ON l.id = s.location_id

    WHERE s.variant_id = p_variant_id

        AND l.is_active = true

        AND l.location_type = 'store';

$function$;


/* =========================================================
   RESTRICT THE INTERNAL AVAILABILITY FUNCTION

   Public customers receive availability through
   the existing public catalogue gateway.

   They do not receive direct access to internal
   stock balances or location-level records.
========================================================= */

REVOKE ALL ON FUNCTION
golden_rose.gr_online_available_quantity(uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
golden_rose.gr_online_available_quantity(uuid)
TO service_role;


/* =========================================================
   2. UPDATE THE EXISTING PUBLIC CATALOGUE

   Preserve:
   - Publication and active-product filtering
   - Product descriptions
   - Brands and categories
   - Search
   - Pagination
   - New arrivals
   - Existing variant prices
   - Product images

   Add:
   - availableQuantity
   - available
========================================================= */

CREATE OR REPLACE FUNCTION public.gr_public_catalog(
    p_limit integer DEFAULT 30,

    p_offset integer DEFAULT 0,

    p_search text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$

WITH published AS (

    SELECT
        p.id,
        p.name,
        p.slug,
        p.description,
        p.created_at,

        b.name AS brand,

        c.name AS category

    FROM golden_rose.products p

    LEFT JOIN golden_rose.brands b
        ON b.id = p.brand_id

    LEFT JOIN golden_rose.categories c
        ON c.id = p.category_id

    WHERE p.is_active

        AND p.is_published

        AND EXISTS (

            SELECT 1

            FROM golden_rose.product_variants v

            WHERE v.product_id = p.id

                AND v.is_active

        )

),

filtered AS (

    SELECT *

    FROM published

    WHERE NULLIF(TRIM(p_search), '') IS NULL

        OR STRPOS(

            LOWER(
                CONCAT_WS(
                    ' ',
                    name,
                    brand,
                    category
                )
            ),

            LOWER(
                LEFT(
                    TRIM(p_search),
                    120
                )
            )

        ) > 0

),

page AS (

    SELECT
        *,
        false AS is_arrival

    FROM filtered

    ORDER BY name, id

    LIMIT LEAST(
        GREATEST(
            COALESCE(p_limit, 30),
            1
        ),
        100
    )

    OFFSET LEAST(
        GREATEST(
            COALESCE(p_offset, 0),
            0
        ),
        1000000
    )

),

arrivals AS (

    SELECT
        *,
        true AS is_arrival

    FROM published

    WHERE COALESCE(p_offset, 0) = 0

        AND NULLIF(TRIM(p_search), '') IS NULL

    ORDER BY created_at DESC, id

    LIMIT 6

),

selected AS (

    SELECT * FROM page

    UNION ALL

    SELECT * FROM arrivals

),

assembled AS (

    SELECT

        s.name,

        s.id,

        s.created_at,

        s.is_arrival,

        JSONB_BUILD_OBJECT(

            'id', s.id,

            'name', s.name,

            'slug', s.slug,

            'brand', s.brand,

            'category', s.category,

            'description', s.description,

            'createdAt', s.created_at,

            'variants',

                COALESCE(

                    (

                        SELECT JSONB_AGG(

                            JSONB_BUILD_OBJECT(

                                'id',
                                v.id,

                                'sku',
                                v.sku,

                                'sizeMl',
                                v.size_ml,

                                'priceMinor',
                                v.price_minor,

                                'currency',
                                v.currency,

                                'availableQuantity',
                                stock.available_quantity,

                                'available',
                                (
                                    stock.available_quantity > 0

                                    AND v.currency = 'NGN'
                                )

                            )

                            ORDER BY
                                v.price_minor,
                                v.id

                        )

                        FROM golden_rose.product_variants v

                        CROSS JOIN LATERAL (

                            SELECT

                                golden_rose.gr_online_available_quantity(
                                    v.id
                                )

                                AS available_quantity

                        ) stock

                        WHERE v.product_id = s.id

                            AND v.is_active

                    ),

                    '[]'::jsonb

                ),

            'images',

                COALESCE(

                    (

                        SELECT JSONB_AGG(

                            JSONB_BUILD_OBJECT(

                                'storagePath',
                                i.storage_path,

                                'altText',
                                i.alt_text

                            )

                            ORDER BY

                                i.sort_order,

                                i.created_at,

                                i.id

                        )

                        FROM golden_rose.product_images i

                        WHERE i.product_id = s.id

                            AND EXISTS (

                                SELECT 1

                                FROM storage.objects o

                                WHERE o.bucket_id =
                                    'golden-rose-products'

                                    AND o.name =
                                        i.storage_path

                            )

                    ),

                    '[]'::jsonb

                )

        ) AS item

    FROM selected s

)

SELECT JSONB_BUILD_OBJECT(

    'items',

        COALESCE(

            JSONB_AGG(

                item

                ORDER BY name, id

            ) FILTER (

                WHERE NOT is_arrival

            ),

            '[]'::jsonb

        ),

    'newArrivals',

        COALESCE(

            JSONB_AGG(

                item

                ORDER BY created_at DESC, id

            ) FILTER (

                WHERE is_arrival

            ),

            '[]'::jsonb

        ),

    'categories',

        CASE

            WHEN COALESCE(p_offset, 0) = 0

            THEN (

                SELECT COALESCE(

                    JSONB_AGG(

                        category

                        ORDER BY category

                    ),

                    '[]'::jsonb

                )

                FROM (

                    SELECT DISTINCT category

                    FROM filtered

                    WHERE category IS NOT NULL

                ) categories

            )

            ELSE '[]'::jsonb

        END

)

FROM assembled;

$function$;


/* =========================================================
   PRESERVE EXISTING CATALOGUE SECURITY

   Only the server-side catalogue gateway can
   execute the underlying database function.
========================================================= */

REVOKE ALL ON FUNCTION
public.gr_public_catalog(integer, integer, text)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
public.gr_public_catalog(integer, integer, text)
TO service_role;


/* =========================================================
   3. AUTHORITATIVE ORDER STOCK VALIDATION

   Reject excessive quantities before a new order
   enquiry is inserted.

   This protects:
   - Website checkout
   - Android checkout
   - iPhone checkout
   - Direct API requests

   Do not trust browser-provided stock values.

   Existing idempotent order retries continue to
   use the existing enquiry reference.

   Existing saved enquiries are not changed.
========================================================= */

CREATE OR REPLACE FUNCTION
golden_rose.gr_validate_online_enquiry_stock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$

DECLARE

    v_item jsonb;

    v_variant_id uuid;

    v_quantity integer;

    v_available integer;

BEGIN

    IF jsonb_typeof(NEW.items)
        IS DISTINCT FROM 'array'

    THEN

        RAISE EXCEPTION
            'Invalid online order selections.'

        USING ERRCODE = '22023';

    END IF;


    FOR v_item IN

        SELECT value

        FROM jsonb_array_elements(
            NEW.items
        )

    LOOP

        v_variant_id :=
            (v_item->>'variantId')::uuid;

        v_quantity :=
            (v_item->>'quantity')::integer;


        IF v_variant_id IS NULL

            OR v_quantity IS NULL

            OR v_quantity < 1

            OR v_quantity > 20

        THEN

            RAISE EXCEPTION
                'Invalid online order quantity.'

            USING ERRCODE = '22023';

        END IF;


        v_available :=

            golden_rose.gr_online_available_quantity(
                v_variant_id
            );


        IF v_quantity > v_available

        THEN

            RAISE EXCEPTION

                'Requested quantity exceeds currently available stock.'

            USING ERRCODE = '23514';

        END IF;

    END LOOP;


    RETURN NEW;

END;

$function$;


REVOKE ALL ON FUNCTION
golden_rose.gr_validate_online_enquiry_stock()
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
golden_rose.gr_validate_online_enquiry_stock()
TO service_role;


/* =========================================================
   4. INSTALL STOCK VALIDATION

   Only new enquiry inserts are affected.

   Existing enquiries, reviewed orders, invoices,
   reservations and payment records are preserved.
========================================================= */

DROP TRIGGER IF EXISTS

    gr_validate_online_enquiry_stock

ON golden_rose.whatsapp_order_enquiries;


CREATE TRIGGER

    gr_validate_online_enquiry_stock

BEFORE INSERT

ON golden_rose.whatsapp_order_enquiries

FOR EACH ROW

EXECUTE FUNCTION

    golden_rose.gr_validate_online_enquiry_stock();


COMMIT;
