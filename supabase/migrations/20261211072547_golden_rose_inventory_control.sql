
create schema golden_rose_inventory;
revoke all on schema golden_rose_inventory from public, anon, authenticated;
create table golden_rose_inventory.requests (
 id uuid primary key,
 kind text not null check(kind in ('count','adjustment','loss','transfer')),
 variant_id uuid not null references golden_rose.product_variants(id),
 source_id uuid not null references golden_rose.locations(id),
 destination_id uuid references golden_rose.locations(id),
 quantity integer not null check(quantity between 0 and 1000000),
 expected_on_hand integer not null check(expected_on_hand>=0),
 expected_reserved integer not null check(expected_reserved between 0 and expected_on_hand),
 expected_updated_at timestamptz,
 reason text not null check(length(btrim(reason)) between 3 and 500),
 status text not null default 'submitted' check(status in ('submitted','approved','applied','dispatched','received','rejected')),
 requested_by uuid not null references auth.users(id),
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 applied_balance_revision timestamptz,
 check((kind='transfer' and destination_id is not null and destination_id<>source_id and quantity>0)
 or (kind<>'transfer' and destination_id is null and (kind<>'loss' or quantity>0)))
);
create index requests_source_idx on golden_rose_inventory.requests(source_id,created_at desc);
create index requests_destination_idx on golden_rose_inventory.requests(destination_id,created_at desc);
create index requests_count_idx on golden_rose_inventory.requests(variant_id,source_id,updated_at desc) where kind='count' and status='applied';
create table golden_rose_inventory.events (
 id bigint generated always as identity primary key,
 request_id uuid not null references golden_rose_inventory.requests(id),
 action text not null,
 actor_id uuid not null references auth.users(id),
 note text not null default '',
 created_at timestamptz not null default clock_timestamp()
);
create index events_request_idx on golden_rose_inventory.events(request_id,id);
create table golden_rose_inventory.reorder_levels (
 variant_id uuid not null references golden_rose.product_variants(id),
 location_id uuid not null references golden_rose.locations(id),
 minimum integer not null check(minimum between 0 and 1000000),
 target integer not null check(target between minimum and 1000000),
 updated_by uuid not null references auth.users(id),
 updated_at timestamptz not null default clock_timestamp(),
 primary key(variant_id,location_id)
);
alter table golden_rose_inventory.requests enable row level security;
alter table golden_rose_inventory.events enable row level security;
alter table golden_rose_inventory.reorder_levels enable row level security;
revoke all on all tables in schema golden_rose_inventory from public, anon, authenticated, service_role;
revoke all on all sequences in schema golden_rose_inventory from public, anon, authenticated, service_role;
create trigger inventory_events_immutable before update or delete on golden_rose_inventory.events
 for each row execute function golden_rose.block_movement_rewrite();
create function golden_rose_inventory.apply_delta(
 p_actor uuid,p_variant uuid,p_location uuid,p_delta integer,p_type text,p_request uuid,p_note text
) returns timestamptz language plpgsql set search_path='' as $$
declare v_after integer; v_revision timestamptz;
begin
 if p_delta=0 then
  select updated_at into strict v_revision from golden_rose.stock_balances where variant_id=p_variant and location_id=p_location;
  return v_revision;
 end if;
 insert into golden_rose.stock_balances(variant_id,location_id,on_hand,reserved)
 values(p_variant,p_location,0,0) on conflict do nothing;
 update golden_rose.stock_balances set on_hand=on_hand+p_delta,updated_at=clock_timestamp()
 where variant_id=p_variant and location_id=p_location
 and on_hand::bigint+p_delta between reserved and 2147483647
 returning on_hand,updated_at into v_after,v_revision;
 if not found then raise exception 'Insufficient unreserved stock or quantity exceeds capacity.' using errcode='23514'; end if;
 insert into golden_rose.stock_movements(variant_id,location_id,movement_type,quantity_delta,balance_after,reference_type,reference_id,idempotency_key,performed_by,notes)
 values(p_variant,p_location,p_type,p_delta,v_after,'inventory_control',p_request::text,'inventory-control:'||p_request::text||':'||p_type,p_actor,p_note);
 return v_revision;
end $$;
revoke all on function golden_rose_inventory.apply_delta(uuid,uuid,uuid,integer,text,uuid,text) from public,anon,authenticated,service_role;
create function public.gr_inventory_control(p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 s golden_rose.staff_members%rowtype;
 r golden_rose_inventory.requests%rowtype;
 b golden_rose.stock_balances%rowtype;
 v_id uuid; v_variant uuid; v_location uuid; v_dest uuid;
 v_kind text; v_note text; v_reason text; v_status text;
 v_qty integer; v_expected integer; v_reserved integer; v_revision timestamptz;
 v_offset integer; v_search text; v_items jsonb; v_locations jsonb;
 v_min integer; v_target integer; v_delta integer; v_inserted integer;
 v_recorded boolean; v_applied timestamptz;
begin
 s:=golden_rose_employment.permission_staff_context();
 if s.role not in ('owner','manager','inventory_staff')
 or (s.role<>'owner' and exists(select 1 from golden_rose_employment.staff_module_access a where a.user_id=s.user_id and a.overrides->>'inventory'='deny'))
 then raise exception 'Inventory access denied.' using errcode='42501'; end if;
 if p_payload is null or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>20000 then raise exception 'Invalid inventory request.' using errcode='22023'; end if;
 v_offset:=coalesce((p_payload->>'offset')::integer,0);
 if v_offset not between 0 and 1000000 then raise exception 'Invalid offset.' using errcode='22023'; end if;
 if p_action='locations' then
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'code',code) order by name,id),'[]'::jsonb)
  into v_locations from golden_rose.locations where is_active and (s.role='owner' or id=s.location_id);
  return jsonb_build_object('ok',true,'locations',v_locations,'role',s.role);
 end if;
 if p_action in ('stock','requests','movements','reorder','create') then
  v_location:=(p_payload->>'locationId')::uuid;
  if v_location is null or not exists(select 1 from golden_rose.locations where id=v_location and is_active)
   or (s.role<>'owner' and v_location is distinct from s.location_id)
  then raise exception 'Location access denied.' using errcode='42501'; end if;
 end if;
 if p_action='stock' then
  v_search:=lower(left(btrim(coalesce(p_payload->>'search','')),80));
  select coalesce(jsonb_agg(to_jsonb(x) order by x.name,x.sku,x."variantId"),'[]'::jsonb) into v_items from (
   select v.id as "variantId",p.name,v.sku,v.barcode,coalesce(sb.on_hand,0) as "onHand",
   coalesce(sb.reserved,0) as reserved,coalesce(sb.on_hand-sb.reserved,0) as available,
   sb.updated_at as "updatedAt",(sb.variant_id is not null) as "balanceRecorded",
   coalesce(c.applied_balance_revision=sb.updated_at,false) as "countVerified",
   rl.minimum,rl.target,
   (rl.minimum is not null and coalesce(sb.on_hand-sb.reserved,0)<=rl.minimum) as "reorderNeeded"
   from golden_rose.product_variants v join golden_rose.products p on p.id=v.product_id
   left join golden_rose.stock_balances sb on sb.variant_id=v.id and sb.location_id=v_location
   left join golden_rose_inventory.reorder_levels rl on rl.variant_id=v.id and rl.location_id=v_location
   left join lateral (select applied_balance_revision from golden_rose_inventory.requests
    where variant_id=v.id and source_id=v_location and kind='count' and status='applied'
    order by updated_at desc,id desc limit 1) c on true
   where p.is_active and v.is_active
   and (v_search='' or strpos(lower(p.name||' '||v.sku||' '||coalesce(v.barcode,'')),v_search)>0)
   and (coalesce((p_payload->>'alertsOnly')::boolean,false)=false or (rl.minimum is not null and coalesce(sb.on_hand-sb.reserved,0)<=rl.minimum))
   order by p.name,v.sku,v.id limit 50 offset v_offset
  ) x;
  return jsonb_build_object('ok',true,'items',v_items);
 end if;
 if p_action='requests' then
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]'::jsonb) into v_items from (
   select a.*,p.name as product_name,v.sku,l.name as source_name,d.name as destination_name
   from golden_rose_inventory.requests a join golden_rose.product_variants v on v.id=a.variant_id
   join golden_rose.products p on p.id=v.product_id join golden_rose.locations l on l.id=a.source_id
   left join golden_rose.locations d on d.id=a.destination_id
   where (a.source_id=v_location or a.destination_id=v_location)
   order by a.created_at desc,a.id limit 50 offset v_offset
  ) x;
  return jsonb_build_object('ok',true,'items',v_items);
 end if;
 if p_action='movements' then
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]'::jsonb) into v_items from (
   select m.id,m.variant_id,p.name as product_name,v.sku,m.movement_type,m.quantity_delta,m.balance_after,
   m.reference_type,m.reference_id,m.performed_by,m.notes,m.created_at
   from golden_rose.stock_movements m join golden_rose.product_variants v on v.id=m.variant_id
   join golden_rose.products p on p.id=v.product_id
   where m.location_id=v_location and (p_payload->>'variantId' is null or m.variant_id=(p_payload->>'variantId')::uuid)
   order by m.created_at desc,m.id limit 50 offset v_offset
  ) x;
  return jsonb_build_object('ok',true,'items',v_items);
 end if;
 if p_action='reorder' then
  if s.role not in ('owner','manager') then raise exception 'Approval role required.' using errcode='42501'; end if;
  v_variant:=(p_payload->>'variantId')::uuid;
  v_min:=(p_payload->>'minimum')::integer; v_target:=(p_payload->>'target')::integer;
  if v_variant is null or v_min is null or v_target is null or v_min<0 or v_target<v_min or v_target>1000000 then raise exception 'Invalid reorder quantities.' using errcode='22023'; end if;
  insert into golden_rose_inventory.reorder_levels(variant_id,location_id,minimum,target,updated_by)
  values(v_variant,v_location,v_min,v_target,s.user_id)
  on conflict(variant_id,location_id) do update set minimum=excluded.minimum,target=excluded.target,updated_by=excluded.updated_by,updated_at=clock_timestamp();
  return jsonb_build_object('ok',true);
 end if;
 if p_action='create' then
  v_id:=(p_payload->>'id')::uuid; v_variant:=(p_payload->>'variantId')::uuid;
  v_dest:=(p_payload->>'destinationId')::uuid;
  v_kind:=p_payload->>'kind'; v_qty:=(p_payload->>'quantity')::integer;
  v_expected:=(p_payload->>'expectedOnHand')::integer; v_reserved:=(p_payload->>'expectedReserved')::integer;
  v_revision:=(p_payload->>'expectedUpdatedAt')::timestamptz;
  v_reason:=btrim(coalesce(p_payload->>'reason',''));
  if v_id is null or v_variant is null or v_kind is null or v_kind not in ('count','adjustment','loss','transfer')
   or v_qty is null or v_qty not between 0 and 1000000 or v_expected is null or v_reserved is null
   or v_expected<0 or v_reserved not between 0 and v_expected or length(v_reason) not between 3 and 500
   or (v_kind='transfer' and (v_dest is null or v_dest=v_location or v_qty=0 or not exists(select 1 from golden_rose.locations where id=v_dest and is_active)))
   or (v_kind<>'transfer' and v_dest is not null) or (v_kind='loss' and v_qty=0)
  then raise exception 'Invalid inventory request details.' using errcode='22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory-control:'||v_id::text,0));
  select * into r from golden_rose_inventory.requests where id=v_id;
  if found then
   if r.requested_by<>s.user_id or r.variant_id<>v_variant or r.source_id<>v_location or r.destination_id is distinct from v_dest
    or r.kind<>v_kind or r.quantity<>v_qty or r.expected_on_hand<>v_expected or r.expected_reserved<>v_reserved
    or r.expected_updated_at is distinct from v_revision or r.reason<>v_reason
   then raise exception 'Request reference already used.' using errcode='22023'; end if;
   return jsonb_build_object('ok',true,'request',to_jsonb(r));
  end if;
  if not exists(select 1 from golden_rose.product_variants v join golden_rose.products p on p.id=v.product_id where v.id=v_variant and v.is_active and p.is_active)
  then raise exception 'Active product variant required.' using errcode='22023'; end if;
  select * into b from golden_rose.stock_balances where variant_id=v_variant and location_id=v_location;
  if coalesce(b.on_hand,0)<>v_expected or coalesce(b.reserved,0)<>v_reserved or b.updated_at is distinct from v_revision
  then raise exception 'Stock changed. Refresh and recount before submitting.' using errcode='40001'; end if;
  if (v_kind in ('count','adjustment') and v_qty<v_reserved) or (v_kind in ('loss','transfer') and v_qty>v_expected-v_reserved)
  then raise exception 'Request conflicts with reserved or unavailable stock.' using errcode='23514'; end if;
  insert into golden_rose_inventory.requests(id,kind,variant_id,source_id,destination_id,quantity,expected_on_hand,expected_reserved,expected_updated_at,reason,requested_by)
  values(v_id,v_kind,v_variant,v_location,v_dest,v_qty,v_expected,v_reserved,v_revision,v_reason,s.user_id) returning * into r;
  insert into golden_rose_inventory.events(request_id,action,actor_id,note) values(r.id,'submitted',s.user_id,v_reason);
  return jsonb_build_object('ok',true,'request',to_jsonb(r));
 end if;
 if p_action not in ('detail','approve','reject','dispatch','receive') then raise exception 'Unknown inventory action.' using errcode='22023'; end if;
 v_id:=(p_payload->>'id')::uuid;
 select * into r from golden_rose_inventory.requests where id=v_id for update;
 if not found or (s.role<>'owner' and s.location_id is distinct from r.source_id and s.location_id is distinct from r.destination_id)
 then raise exception 'Inventory request unavailable.' using errcode='42501'; end if;
 if p_action='detail' then
  select coalesce(jsonb_agg(to_jsonb(e) order by e.id),'[]'::jsonb) into v_items from golden_rose_inventory.events e where e.request_id=r.id;
  return jsonb_build_object('ok',true,'request',to_jsonb(r),'events',v_items);
 end if;
 v_note:=btrim(coalesce(p_payload->>'note',''));
 if length(v_note)>500 then raise exception 'Note too long.' using errcode='22023'; end if;
 if p_action in ('approve','reject','dispatch') and (s.role not in ('owner','manager') or (s.role<>'owner' and s.location_id is distinct from r.source_id))
 then raise exception 'Source approval role required.' using errcode='42501'; end if;
 if p_action='receive' and (r.kind<>'transfer' or (s.role<>'owner' and s.location_id is distinct from r.destination_id))
 then raise exception 'Destination receipt access denied.' using errcode='42501'; end if;
 if p_action='approve' and r.status in ('approved','applied','dispatched','received') or p_action='reject' and r.status='rejected'
 or p_action='dispatch' and r.status in ('dispatched','received') or p_action='receive' and r.status='received'
 then return jsonb_build_object('ok',true,'request',to_jsonb(r)); end if;
 if p_action='reject' then
  if r.status not in ('submitted','approved') or length(v_note)<3 then raise exception 'Only an undispatched request can be rejected with a reason.' using errcode='22023'; end if;
  v_status:='rejected';
 elsif p_action='approve' then
  if r.status<>'submitted' or (s.role<>'owner' and r.requested_by=s.user_id)
  then raise exception 'Independent approval required for a submitted request.' using errcode='42501'; end if;
  if not exists(select 1 from golden_rose.locations where id=r.source_id and is_active) then raise exception 'Source is inactive.' using errcode='22023'; end if;
  if r.kind='transfer' then
   if not exists(select 1 from golden_rose.locations where id=r.destination_id and is_active) then raise exception 'Destination is inactive.' using errcode='22023'; end if;
   v_status:='approved';
  else
   insert into golden_rose.stock_balances(variant_id,location_id,on_hand,reserved)
   values(r.variant_id,r.source_id,0,0) on conflict do nothing;
   get diagnostics v_inserted=row_count;
   select * into strict b from golden_rose.stock_balances where variant_id=r.variant_id and location_id=r.source_id for update;
   if b.on_hand<>r.expected_on_hand or b.reserved<>r.expected_reserved
    or (r.expected_updated_at is null and v_inserted<>1)
    or (r.expected_updated_at is not null and (v_inserted<>0 or b.updated_at is distinct from r.expected_updated_at))
   then raise exception 'Stock changed after review. Reject and recount.' using errcode='40001'; end if;
   v_delta:=case when r.kind='loss' then -r.quantity else r.quantity-b.on_hand end;
   v_applied:=golden_rose_inventory.apply_delta(s.user_id,r.variant_id,r.source_id,v_delta,
    case when r.kind='count' and v_inserted=1 then 'opening' else 'adjustment' end,r.id,r.reason);
   v_status:='applied';
  end if;
 elsif p_action='dispatch' then
  if r.kind<>'transfer' or r.status<>'approved' then raise exception 'Approve the transfer first.' using errcode='22023'; end if;
  if not exists(select 1 from golden_rose.locations where id=r.source_id and is_active) or not exists(select 1 from golden_rose.locations where id=r.destination_id and is_active)
  then raise exception 'Transfer locations must be active.' using errcode='22023'; end if;
  perform golden_rose_inventory.apply_delta(s.user_id,r.variant_id,r.source_id,-r.quantity,'transfer_out',r.id,r.reason);
  v_status:='dispatched';
 else
  if r.kind<>'transfer' or r.status<>'dispatched' or (p_payload->>'receivedQuantity')::integer is distinct from r.quantity
  then raise exception 'Confirm the exact dispatched quantity. A discrepancy must remain unresolved.' using errcode='22023'; end if;
  if not exists(select 1 from golden_rose.locations where id=r.destination_id and is_active) then raise exception 'Destination is inactive.' using errcode='22023'; end if;
  perform golden_rose_inventory.apply_delta(s.user_id,r.variant_id,r.destination_id,r.quantity,'transfer_in',r.id,r.reason);
  v_status:='received';
 end if;
 update golden_rose_inventory.requests set status=v_status,updated_at=clock_timestamp(),applied_balance_revision=v_applied
 where id=r.id returning * into r;
 insert into golden_rose_inventory.events(request_id,action,actor_id,note) values(r.id,v_status,s.user_id,v_note);
 return jsonb_build_object('ok',true,'request',to_jsonb(r));
end $$;
revoke all on function public.gr_inventory_control(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.gr_inventory_control(text,jsonb) to authenticated;
notify pgrst,'reload schema';
