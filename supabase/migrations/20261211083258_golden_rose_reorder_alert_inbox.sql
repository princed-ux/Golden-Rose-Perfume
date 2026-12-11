
create table golden_rose_inventory.reorder_alerts(
 id uuid primary key default gen_random_uuid(),
 variant_id uuid not null references golden_rose.product_variants(id),
 location_id uuid not null references golden_rose.locations(id),
 available integer not null check(available>=0),
 minimum integer not null,
 target integer not null,
 opened_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 resolved_at timestamptz,
 acknowledged_by uuid references auth.users(id),
 acknowledged_at timestamptz
);
create unique index reorder_alert_active on golden_rose_inventory.reorder_alerts(variant_id,location_id) where resolved_at is null;
create index reorder_alert_location on golden_rose_inventory.reorder_alerts(location_id,opened_at desc);
alter table golden_rose_inventory.reorder_alerts enable row level security;
revoke all on golden_rose_inventory.reorder_alerts from public,anon,authenticated,service_role;
create function golden_rose_inventory.sync_reorder_alerts()
returns void language plpgsql security definer set search_path='' as $$
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('golden-rose-reorder-scan',0));
 insert into golden_rose_inventory.reorder_alerts as alert(variant_id,location_id,available,minimum,target)
 select rl.variant_id,rl.location_id,coalesce(b.on_hand-b.reserved,0),rl.minimum,rl.target
 from golden_rose_inventory.reorder_levels rl
 join golden_rose.product_variants v on v.id=rl.variant_id and v.is_active
 join golden_rose.products p on p.id=v.product_id and p.is_active
 join golden_rose.locations l on l.id=rl.location_id and l.is_active
 left join golden_rose.stock_balances b on b.variant_id=rl.variant_id and b.location_id=rl.location_id
 where coalesce(b.on_hand-b.reserved,0)<=rl.minimum
 on conflict (variant_id,location_id) where resolved_at is null do update
 set available=excluded.available,minimum=excluded.minimum,target=excluded.target,updated_at=clock_timestamp()
 where (alert.available,alert.minimum,alert.target) is distinct from (excluded.available,excluded.minimum,excluded.target);
 update golden_rose_inventory.reorder_alerts a set resolved_at=clock_timestamp(),updated_at=clock_timestamp()
 where a.resolved_at is null and not exists(
 select 1 from golden_rose_inventory.reorder_levels rl
 join golden_rose.product_variants v on v.id=rl.variant_id and v.is_active
 join golden_rose.products p on p.id=v.product_id and p.is_active
 join golden_rose.locations l on l.id=rl.location_id and l.is_active
 left join golden_rose.stock_balances b on b.variant_id=rl.variant_id and b.location_id=rl.location_id
 where rl.variant_id=a.variant_id and rl.location_id=a.location_id and coalesce(b.on_hand-b.reserved,0)<=rl.minimum);
end $$;
revoke all on function golden_rose_inventory.sync_reorder_alerts() from public,anon,authenticated,service_role;
create function public.gr_reorder_alerts(p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s golden_rose.staff_members%rowtype; loc uuid; r golden_rose_inventory.reorder_alerts%rowtype; v_items jsonb; v_count bigint; v_offset integer;
begin
 s:=golden_rose_employment.permission_staff_context();
 if public.gr_employee_password_state() is distinct from 'none' or s.role not in ('owner','manager','inventory_staff') or (s.role<>'owner' and exists(select 1 from golden_rose_employment.staff_module_access a where a.user_id=s.user_id and a.overrides->>'inventory'='deny')) then raise exception 'Inventory alert access denied.' using errcode='42501'; end if;
 if p_payload is null or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>8000 then raise exception 'Invalid request.' using errcode='22023'; end if;
 if p_action='locations' then return public.gr_inventory_control('locations','{}'); end if;
 loc:=(p_payload->>'locationId')::uuid;
 if loc is null or not exists(select 1 from golden_rose.locations where id=loc and is_active) or (s.role<>'owner' and loc is distinct from s.location_id) then raise exception 'Inventory location denied.' using errcode='42501'; end if;
 if p_action='list' then
  v_offset:=coalesce((p_payload->>'offset')::integer,0);
  if v_offset not between 0 and 1000000 then raise exception 'Invalid offset.' using errcode='22023'; end if;
  select count(*) into v_count from golden_rose_inventory.reorder_alerts where location_id=loc and resolved_at is null and acknowledged_at is null;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.opened_at desc,x.id),'[]'::jsonb) into v_items from (
   select a.*,p.name product_name,v.sku from golden_rose_inventory.reorder_alerts a join golden_rose.product_variants v on v.id=a.variant_id join golden_rose.products p on p.id=v.product_id
   where a.location_id=loc and (coalesce((p_payload->>'includeResolved')::boolean,false) or a.resolved_at is null)
   order by a.opened_at desc,a.id limit 50 offset v_offset
  ) x;
  return jsonb_build_object('ok',true,'items',v_items,'unacknowledged',v_count);
 end if;
 if p_action is distinct from 'acknowledge' then raise exception 'Unknown alert action.' using errcode='22023'; end if;
 update golden_rose_inventory.reorder_alerts set acknowledged_by=s.user_id,acknowledged_at=clock_timestamp()
 where id=(p_payload->>'id')::uuid and location_id=loc and resolved_at is null and acknowledged_at is null returning * into r;
 if not found then
  select * into r from golden_rose_inventory.reorder_alerts where id=(p_payload->>'id')::uuid and location_id=loc and acknowledged_at is not null;
  if not found then raise exception 'Alert unavailable.' using errcode='22023'; end if;
 end if;
 return jsonb_build_object('ok',true,'alert',to_jsonb(r));
end $$;
revoke all on function public.gr_reorder_alerts(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.gr_reorder_alerts(text,jsonb) to authenticated;
select cron.schedule('golden-rose-reorder-alerts','*/5 * * * *','select golden_rose_inventory.sync_reorder_alerts();');
select golden_rose_inventory.sync_reorder_alerts();
notify pgrst,'reload schema';