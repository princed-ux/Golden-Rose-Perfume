
SET LOCAL lock_timeout = '5s';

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

  SELECT coalesce(
    max(greatest(s.on_hand - s.reserved, 0)),
    0
  )::integer

  FROM golden_rose.stock_balances s

  JOIN golden_rose.locations l
    ON l.id = s.location_id

  WHERE s.variant_id = p_variant_id
    AND l.is_active
    AND l.location_type = 'store';

$function$;

REVOKE ALL ON FUNCTION
golden_rose.gr_online_available_quantity(uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
golden_rose.gr_online_available_quantity(uuid)
TO service_role;


/*
 * Preserve the actual deployed catalogue
 * and enquiry contracts.
 *
 * Fail the migration if either expected
 * source anchor has changed.
 */

DO $migration$

DECLARE

  catalogue_definition text :=
    pg_get_functiondef(
      'public.gr_public_catalog(integer,integer,text)'::regprocedure
    );

  enquiry_definition text :=
    pg_get_functiondef(
      'public.gr_whatsapp_enquiry_create(jsonb)'::regprocedure
    );

  catalogue_anchor text :=
    '''priceMinor'', v.price_minor, ''currency'', v.currency)';

  stock_anchor text :=
    '    IF v_product.price_minor >';

BEGIN

  IF strpos(
       catalogue_definition,
       catalogue_anchor
     ) = 0

     OR strpos(
       catalogue_definition,
       'availableQuantity'
     ) > 0

  THEN

    RAISE EXCEPTION
      'Unexpected catalogue definition; review before migration.';

  END IF;


  IF strpos(
       enquiry_definition,
       stock_anchor
     ) = 0

     OR strpos(
       enquiry_definition,
       'gr_online_available_quantity'
     ) > 0

  THEN

    RAISE EXCEPTION
      'Unexpected enquiry definition; review before migration.';

  END IF;


  EXECUTE replace(
    catalogue_definition,
    catalogue_anchor,

    '''priceMinor'', v.price_minor, ''currency'', v.currency, ''availableQuantity'', golden_rose.gr_online_available_quantity(v.id), ''available'', (v.currency = ''NGN'' AND golden_rose.gr_online_available_quantity(v.id) > 0))'
  );


  EXECUTE replace(
    enquiry_definition,
    stock_anchor,

    '    IF v_quantity > golden_rose.gr_online_available_quantity(v_variant_id) THEN
      RAISE EXCEPTION ''Requested quantity exceeds currently available stock.'' USING ERRCODE = ''23514'';
    END IF;

' || stock_anchor
  );

END;

$migration$;


/*
 * Authoritative inventory enforcement.
 *
 * Protect direct database enquiry creation
 * as well as the website and mobile app.
 */

CREATE OR REPLACE FUNCTION
golden_rose.gr_validate_online_enquiry_stock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$

DECLARE

  item jsonb;

  variant_id uuid;

  quantity integer;

  seen uuid[] := ARRAY[]::uuid[];

BEGIN

  IF jsonb_typeof(NEW.items)
       IS DISTINCT FROM 'array'

     OR jsonb_array_length(NEW.items)
       NOT BETWEEN 1 AND 50

  THEN

    RAISE EXCEPTION
      'Invalid online order selections.'
      USING ERRCODE = '22023';

  END IF;


  FOR item IN

    SELECT value
    FROM jsonb_array_elements(NEW.items)

  LOOP

    IF jsonb_typeof(item)
         IS DISTINCT FROM 'object'

       OR coalesce(item->>'variantId','')
         !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'

       OR coalesce(item->>'quantity','')
         !~ '^(?:[1-9]|1[0-9]|20)$'

    THEN

      RAISE EXCEPTION
        'Invalid online order quantity.'
        USING ERRCODE = '22023';

    END IF;


    variant_id :=
      (item->>'variantId')::uuid;

    quantity :=
      (item->>'quantity')::integer;


    IF variant_id = ANY(seen) THEN

      RAISE EXCEPTION
        'Repeated product selection.'
        USING ERRCODE = '22023';

    END IF;


    seen :=
      array_append(seen, variant_id);


    IF quantity >
       golden_rose.gr_online_available_quantity(
         variant_id
       )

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


CREATE TRIGGER gr_validate_online_enquiry_stock

BEFORE INSERT

ON golden_rose.whatsapp_order_enquiries

FOR EACH ROW

EXECUTE FUNCTION
golden_rose.gr_validate_online_enquiry_stock();


/*
 * Verify existing catalogue and checkout
 * access permissions remain unchanged.
 */

DO $verify$

BEGIN

  IF has_function_privilege(
      'anon',
      'public.gr_public_catalog(integer,integer,text)',
      'execute'
    )

    OR has_function_privilege(
      'authenticated',
      'public.gr_public_catalog(integer,integer,text)',
      'execute'
    )

    OR has_function_privilege(
      'anon',
      'golden_rose.gr_online_available_quantity(uuid)',
      'execute'
    )

    OR has_function_privilege(
      'authenticated',
      'golden_rose.gr_online_available_quantity(uuid)',
      'execute'
    )

    OR NOT has_function_privilege(
      'service_role',
      'public.gr_public_catalog(integer,integer,text)',
      'execute'
    )

    OR NOT has_function_privilege(
      'anon',
      'public.gr_whatsapp_enquiry_create(jsonb)',
      'execute'
    )

    OR NOT has_function_privilege(
      'authenticated',
      'public.gr_whatsapp_enquiry_create(jsonb)',
      'execute'
    )

  THEN

    RAISE EXCEPTION
      'Unexpected catalogue or enquiry privileges.';

  END IF;

END;

$verify$;
