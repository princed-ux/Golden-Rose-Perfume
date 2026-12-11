
create table golden_rose_inventory.count_sessions(
 id uuid primary key,
 location_id uuid not null references golden_rose.locations(id),
 title text not null check(length(btrim(title)) between 3 and 160),
 note text not null check(length(note)<=500),
 status text not null default 'submitted' check(status in ('submitted','applied','rejected')),
 submitted_by uuid not null references auth.users(id),
 submitted_at timestamptz not null default clock_timestamp(),
 reviewed_by uuid references auth.users(id),
 reviewed_at timestamptz,
 review_note text,
 payload jsonb not null,
 check((status='submitted')=(reviewed_by is null and reviewed_at is null))
);
create table golden_rose_inventory.count_lines(
 id uuid primary key,
 session_id uuid not null references golden_rose_inventory.count_sessions(id),
 variant_id uuid not null references golden_rose.product_variants(id),
 quantity integer not null check(quantity between 0 and 1000000),
 expected_on_hand integer not null check(expected_on_hand>=0),
 expected_reserved integer not null check(expected_reserved between 0 and expected_on_hand),
 expected_updated_at timestamptz,
 unique(session_id,variant_id)
);
create index count_sessions_location on golden_rose_inventory.count_sessions(location_id,submitted_at desc);
alter table golden_rose_inventory.count_sessions enable row level security;
alter table golden_rose_inventory.count_lines enable row level security;
revoke all on golden_rose_inventory.count_sessions,golden_rose_inventory.count_lines from public,anon,authenticated,service_role;
create trigger count_lines_immutable before update or delete on golden_rose_inventory.count_lines for each row execute function golden_rose.block_movement_rewrite();
create function public.gr_stocktake_sessions(p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s golden_rose.staff_members%rowtype; c golden_rose_inventory.count_sessions%rowtype;
 l golden_rose_inventory.count_lines%rowtype; b golden_rose.stock_balances%rowtype;
 v_location uuid; v_id uuid; v_variant uuid; v_line uuid; v_qty integer; v_on integer; v_reserved integer; v_time timestamptz;
 v_title text; v_note text; v_rows jsonb; v_item jsonb; v_items jsonb; v_offset integer;
begin
 s:=golden_rose_employment.permission_staff_context();
 if public.gr_employee_password_state() is distinct from 'none' or s.role not in ('owner','manager','inventory_staff') or (s.role<>'owner' and exists(select 1 from golden_rose_employment.staff_module_access a where a.user_id=s.user_id and a.overrides->>'inventory'='deny')) then raise exception 'Stocktake access denied.' using errcode='42501'; end if;
 if p_action is null or p_payload is null or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>100000 then raise exception 'Invalid stocktake payload.' using errcode='22023'; end if;
 if p_action='locations' then return public.gr_inventory_control('locations','{}'); end if;
 if p_action in ('list','submit','stock') then
  v_location:=(p_payload->>'locationId')::uuid;
  if v_location is null or not exists(select 1 from golden_rose.locations where id=v_location and is_active) or (s.role<>'owner' and v_location is distinct from s.location_id) then raise exception 'Stocktake location denied.' using errcode='42501'; end if;
 end if;
 if p_action='stock' then return public.gr_inventory_control('stock',p_payload); end if;
 if p_action='list' then
  v_offset:=coalesce((p_payload->>'offset')::integer,0);
  if v_offset not between 0 and 1000000 then raise exception 'Invalid offset.' using errcode='22023'; end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.submitted_at desc,x.id),'[]'::jsonb) into v_items from (
   select c1.id,c1.title,c1.note,c1.status,c1.submitted_by,c1.submitted_at,c1.reviewed_by,c1.reviewed_at,c1.review_note,
    (select count(*) from golden_rose_inventory.count_lines cl where cl.session_id=c1.id) line_count
    from golden_rose_inventory.count_sessions c1 where c1.location_id=v_location order by submitted_at desc,id limit 50 offset v_offset
  ) x;
  return jsonb_build_object('ok',true,'items',v_items);
 end if;
 v_id:=(p_payload->>'id')::uuid;
 if v_id is null then raise exception 'Stocktake reference required.' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('gr-stocktake:'||v_id::text,0));
 select * into c from golden_rose_inventory.count_sessions where id=v_id for update;
 if p_action='submit' then
  if c.id is not null then
   if c.submitted_by<>s.user_id or c.payload<>p_payload then raise exception 'Stocktake reference already used.' using errcode='22023'; end if;
   return jsonb_build_object('ok',true,'session',to_jsonb(c)-'payload');
  end if;
  v_title:=btrim(coalesce(p_payload->>'title','')); v_note:=btrim(coalesce(p_payload->>'note','')); v_rows:=p_payload->'lines';
  if length(v_title) not between 3 and 160 or length(v_note)>500 or v_rows is null or jsonb_typeof(v_rows)<>'array' or jsonb_array_length(v_rows) not between 1 and 100 then raise exception 'Provide a title and 1–100 counted variants.' using errcode='22023'; end if;
  insert into golden_rose_inventory.count_sessions(id,location_id,title,note,submitted_by,payload) values(v_id,v_location,v_title,v_note,s.user_id,p_payload) returning * into c;
  for v_item in select value from jsonb_array_elements(v_rows) loop
   v_line:=(v_item->>'id')::uuid; v_variant:=(v_item->>'variantId')::uuid; v_qty:=(v_item->>'quantity')::integer;
   v_on:=(v_item->>'expectedOnHand')::integer; v_reserved:=(v_item->>'expectedReserved')::integer; v_time:=(v_item->>'expectedUpdatedAt')::timestamptz;
   if v_line is null or v_variant is null or v_qty is null or v_on is null or v_reserved is null or v_qty not between 0 and 1000000 or v_reserved<0 or v_on<v_reserved or v_qty<v_reserved then raise exception 'Invalid count or reserved stock conflict.' using errcode='23514'; end if;
   if not exists(select 1 from golden_rose.product_variants v join golden_rose.products p on p.id=v.product_id where v.id=v_variant and v.is_active and p.is_active) then raise exception 'Active variant required.' using errcode='22023'; end if;
   select * into b from golden_rose.stock_balances where variant_id=v_variant and location_id=v_location;
   if coalesce(b.on_hand,0)<>v_on or coalesce(b.reserved,0)<>v_reserved or b.updated_at is distinct from v_time then raise exception 'Stock changed. Refresh and recount.' using errcode='40001'; end if;
   insert into golden_rose_inventory.count_lines(id,session_id,variant_id,quantity,expected_on_hand,expected_reserved,expected_updated_at) values(v_line,c.id,v_variant,v_qty,v_on,v_reserved,v_time);
  end loop;
  return jsonb_build_object('ok',true,'session',to_jsonb(c)-'payload');
 end if;
 if c.id is null or (s.role<>'owner' and c.location_id is distinct from s.location_id) then raise exception 'Stocktake unavailable.' using errcode='42501'; end if;
 if p_action='detail' then
  select coalesce(jsonb_agg(to_jsonb(x) order by x.product_name,x.sku,x.id),'[]'::jsonb) into v_items from (
   select cl.*,p.name product_name,v.sku from golden_rose_inventory.count_lines cl join golden_rose.product_variants v on v.id=cl.variant_id join golden_rose.products p on p.id=v.product_id where cl.session_id=c.id
  ) x;
  return jsonb_build_object('ok',true,'session',to_jsonb(c)-'payload','lines',v_items);
 end if;
 if p_action not in ('approve','reject') or s.role<>'owner' then raise exception 'Owner stocktake approval required.' using errcode='42501'; end if;
 v_note:=btrim(coalesce(p_payload->>'note',''));
 if length(v_note)>500 or p_payload->'confirm' is distinct from 'true'::jsonb then raise exception 'Confirm stocktake review.' using errcode='22023'; end if;
 if (p_action='approve' and c.status='applied') or (p_action='reject' and c.status='rejected') then return jsonb_build_object('ok',true,'session',to_jsonb(c)-'payload'); end if;
 if c.status<>'submitted' then raise exception 'Stocktake already resolved.' using errcode='22023'; end if;
 if p_action='approve' then
  -- All lines are applied in a single transaction; any stale line rolls back the entire session.
  for l in select * from golden_rose_inventory.count_lines where session_id=c.id order by variant_id loop
   perform public.gr_inventory_control('create',jsonb_build_object('id',l.id,'kind','count','locationId',c.location_id,'variantId',l.variant_id,'quantity',l.quantity,'expectedOnHand',l.expected_on_hand,'expectedReserved',l.expected_reserved,'expectedUpdatedAt',l.expected_updated_at,'reason','Stocktake '||c.id::text));
   perform public.gr_inventory_control('approve',jsonb_build_object('id',l.id,'note','Approved stocktake '||c.id::text));
  end loop;
 else
  if length(v_note)<3 then raise exception 'Enter rejection reason.' using errcode='22023'; end if;
 end if;
 update golden_rose_inventory.count_sessions set status=case when p_action='approve' then 'applied' else 'rejected' end,reviewed_by=s.user_id,reviewed_at=clock_timestamp(),review_note=v_note where id=c.id returning * into c;
 return jsonb_build_object('ok',true,'session',to_jsonb(c)-'payload');
end $$;
revoke all on function public.gr_stocktake_sessions(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.gr_stocktake_sessions(text,jsonb) to authenticated;
notify pgrst,'reload schema';
