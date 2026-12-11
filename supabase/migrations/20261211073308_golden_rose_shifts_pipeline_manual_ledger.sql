
create schema golden_rose_retail;
create schema golden_rose_ledger;
revoke all on schema golden_rose_retail,golden_rose_ledger from public,anon,authenticated;

create table golden_rose_retail.shifts(
 id uuid primary key,
 location_id uuid not null references golden_rose.locations(id),
 cashier_id uuid not null references auth.users(id),
 opening_minor bigint not null check(opening_minor between 0 and 100000000000),
 opened_at timestamptz not null default clock_timestamp(),
 status text not null default 'open' check(status in ('open','closed','reviewed')),
 counted_minor bigint,
 expected_minor bigint,
 variance_minor bigint,
 closed_at timestamptz,
 close_note text,
 reviewed_by uuid references auth.users(id),
 reviewed_at timestamptz,
 review_note text,
 check((status='open' and closed_at is null and counted_minor is null and expected_minor is null and variance_minor is null)
 or (status in ('closed','reviewed') and closed_at is not null and counted_minor>=0 and expected_minor is not null and variance_minor=counted_minor-expected_minor)),
 check((status='reviewed')=(reviewed_at is not null and reviewed_by is not null))
);
create unique index shifts_one_open on golden_rose_retail.shifts(cashier_id,location_id) where status='open';
create index shifts_location_idx on golden_rose_retail.shifts(location_id,opened_at desc);
create table golden_rose_retail.sale_shifts(
 sale_id uuid primary key references golden_rose.pos_sales(id),
 shift_id uuid not null references golden_rose_retail.shifts(id)
);
create index sale_shifts_shift_idx on golden_rose_retail.sale_shifts(shift_id);
create table golden_rose_retail.cash_moves(
 id uuid primary key,
 shift_id uuid not null references golden_rose_retail.shifts(id),
 actor_id uuid not null references auth.users(id),
 delta_minor bigint not null check(delta_minor between -100000000000 and 100000000000 and delta_minor<>0),
 reason text not null check(length(btrim(reason)) between 3 and 500),
 created_at timestamptz not null default clock_timestamp()
);
create index cash_moves_shift_idx on golden_rose_retail.cash_moves(shift_id,created_at);
alter table golden_rose_retail.shifts enable row level security;
alter table golden_rose_retail.sale_shifts enable row level security;
alter table golden_rose_retail.cash_moves enable row level security;
revoke all on all tables in schema golden_rose_retail from public,anon,authenticated,service_role;
create trigger cash_moves_immutable before update or delete on golden_rose_retail.cash_moves for each row execute function golden_rose.block_movement_rewrite();
create trigger sale_shifts_immutable before update or delete on golden_rose_retail.sale_shifts for each row execute function golden_rose.block_movement_rewrite();

create function golden_rose_retail.link_sale() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_shift uuid;
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('gr-shift:'||new.performed_by::text||':'||new.location_id::text,0));
 select id into v_shift from golden_rose_retail.shifts
 where cashier_id=new.performed_by and location_id=new.location_id and status='open';
 if v_shift is not null then
  insert into golden_rose_retail.sale_shifts(sale_id,shift_id) values(new.id,v_shift);
 end if;
 return new;
end $$;
revoke all on function golden_rose_retail.link_sale() from public,anon,authenticated,service_role;
create trigger gr_attach_optional_cashier_shift after insert on golden_rose.pos_sales
for each row execute function golden_rose_retail.link_sale();

create function public.gr_cashier_shifts(p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s golden_rose.staff_members%rowtype; sh golden_rose_retail.shifts%rowtype;
 cm golden_rose_retail.cash_moves%rowtype; v_location uuid; v_id uuid; v_shift uuid;
 v_amount bigint; v_expected bigint; v_cash bigint; v_transfer bigint; v_card bigint; v_moves bigint;
 v_count bigint; v_note text; v_items jsonb; v_locations jsonb; v_offset integer; v_unassigned bigint;
begin
 s:=golden_rose_employment.permission_staff_context();
 if s.role not in ('owner','manager','cashier')
 or (s.role<>'owner' and exists(select 1 from golden_rose_employment.staff_module_access a where a.user_id=s.user_id and a.overrides->>'pos'='deny'))
 then raise exception 'Register access denied.' using errcode='42501'; end if;
 if p_action is null or p_payload is null or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>16000 then raise exception 'Invalid shift request.' using errcode='22023'; end if;
 if p_action='locations' then
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) order by name,id),'[]'::jsonb) into v_locations from golden_rose.locations
  where is_active and location_type='store' and (s.role='owner' or id=s.location_id);
  return jsonb_build_object('ok',true,'locations',v_locations,'role',s.role);
 end if;
 if p_action in ('open','list') then
  v_location:=(p_payload->>'locationId')::uuid;
  if v_location is null or not exists(select 1 from golden_rose.locations where id=v_location and is_active and location_type='store')
  or (s.role<>'owner' and v_location is distinct from s.location_id) then raise exception 'Store access denied.' using errcode='42501'; end if;
 end if;
 if p_action='list' then
  v_offset:=coalesce((p_payload->>'offset')::integer,0);
  if v_offset not between 0 and 1000000 then raise exception 'Invalid offset.' using errcode='22023'; end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.opened_at desc,x.id),'[]'::jsonb) into v_items from (
   select shf.* from golden_rose_retail.shifts shf where location_id=v_location and (s.role in ('owner','manager') or cashier_id=s.user_id)
   order by opened_at desc,id limit 50 offset v_offset
  ) x;
  select count(*) into v_unassigned from golden_rose.pos_sales ps
   where ps.location_id=v_location and (s.role in ('owner','manager') or ps.performed_by=s.user_id)
   and (ps.created_at at time zone 'Africa/Lagos')::date=(now() at time zone 'Africa/Lagos')::date
   and not exists(select 1 from golden_rose_retail.sale_shifts ss where ss.sale_id=ps.id);
  return jsonb_build_object('ok',true,'items',v_items,'unassignedToday',v_unassigned);
 end if;
 if p_action='open' then
  v_id:=(p_payload->>'id')::uuid; v_amount:=(p_payload->>'openingMinor')::bigint;
  if v_id is null or v_amount is null or v_amount not between 0 and 100000000000 then raise exception 'Valid opening cash required.' using errcode='22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('gr-shift:'||s.user_id::text||':'||v_location::text,0));
  select * into sh from golden_rose_retail.shifts where id=v_id;
  if found then
   if sh.cashier_id<>s.user_id or sh.location_id<>v_location or sh.opening_minor<>v_amount then raise exception 'Opening reference already used.' using errcode='22023'; end if;
   return jsonb_build_object('ok',true,'shift',to_jsonb(sh));
  end if;
  insert into golden_rose_retail.shifts(id,location_id,cashier_id,opening_minor) values(v_id,v_location,s.user_id,v_amount) returning * into sh;
  return jsonb_build_object('ok',true,'shift',to_jsonb(sh));
 end if;
 if p_action not in ('detail','cash_move','close','review') then raise exception 'Unknown shift operation.' using errcode='22023'; end if;
 v_shift:=(p_payload->>'shiftId')::uuid;
 select * into sh from golden_rose_retail.shifts where id=v_shift;
 if not found or (s.role<>'owner' and sh.location_id is distinct from s.location_id)
 or (s.role='cashier' and sh.cashier_id<>s.user_id) then raise exception 'Shift unavailable.' using errcode='42501'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('gr-shift:'||sh.cashier_id::text||':'||sh.location_id::text,0));
 select * into strict sh from golden_rose_retail.shifts where id=v_shift for update;
 select count(*),coalesce(sum(ps.cash_tendered_minor-ps.change_minor),0),coalesce(sum(ps.bank_transfer_minor),0),coalesce(sum(ps.card_minor),0)
 into v_count,v_cash,v_transfer,v_card from golden_rose_retail.sale_shifts ss join golden_rose.pos_sales ps on ps.id=ss.sale_id where ss.shift_id=sh.id;
 select coalesce(sum(delta_minor),0) into v_moves from golden_rose_retail.cash_moves where shift_id=sh.id;
 v_expected:=sh.opening_minor+v_cash+v_moves;
 if p_action='detail' then
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]'::jsonb) into v_items from (
   select * from golden_rose_retail.cash_moves where shift_id=sh.id order by created_at desc,id limit 100
  ) x;
  return jsonb_build_object('ok',true,'shift',to_jsonb(sh),'cashSalesMinor',v_cash,'transferSalesMinor',v_transfer,'cardSalesMinor',v_card,'saleCount',v_count,'cashMovesMinor',v_moves,'expectedMinor',v_expected,'moves',v_items);
 end if;
 v_note:=btrim(coalesce(p_payload->>'note',''));
 if length(v_note)>500 then raise exception 'Note too long.' using errcode='22023'; end if;
 if p_action='review' then
  if s.role not in ('owner','manager') or (s.role<>'owner' and sh.cashier_id=s.user_id) then raise exception 'Independent reconciliation approval required.' using errcode='42501'; end if;
  if sh.status='reviewed' then return jsonb_build_object('ok',true,'shift',to_jsonb(sh)); end if;
  if sh.status<>'closed' or (sh.variance_minor<>0 and length(v_note)<3) or (p_payload->>'confirm') is distinct from 'true'
  then raise exception 'Confirm the closed shift and explain any discrepancy.' using errcode='22023'; end if;
  update golden_rose_retail.shifts set status='reviewed',reviewed_by=s.user_id,reviewed_at=clock_timestamp(),review_note=v_note where id=sh.id returning * into sh;
  return jsonb_build_object('ok',true,'shift',to_jsonb(sh));
 end if;
 if sh.cashier_id<>s.user_id then raise exception 'Only the shift cashier can record or close the drawer.' using errcode='42501'; end if;
 if p_action='cash_move' then
  v_id:=(p_payload->>'id')::uuid; v_amount:=(p_payload->>'deltaMinor')::bigint;
  if v_id is null or v_amount is null or v_amount=0 or abs(v_amount)>100000000000 or length(v_note)<3 then raise exception 'Amount and cash movement reason required.' using errcode='22023'; end if;
  select * into cm from golden_rose_retail.cash_moves where id=v_id;
  if found then
   if cm.shift_id<>sh.id or cm.actor_id<>s.user_id or cm.delta_minor<>v_amount or cm.reason<>v_note then raise exception 'Cash movement reference already used.' using errcode='22023'; end if;
   return jsonb_build_object('ok',true,'movement',to_jsonb(cm));
  end if;
  if sh.status<>'open' or v_expected+v_amount<0 then raise exception 'Drawer is closed or insufficient recorded cash.' using errcode='23514'; end if;
  insert into golden_rose_retail.cash_moves(id,shift_id,actor_id,delta_minor,reason) values(v_id,sh.id,s.user_id,v_amount,v_note) returning * into cm;
  return jsonb_build_object('ok',true,'movement',to_jsonb(cm));
 end if;
 v_amount:=(p_payload->>'countedMinor')::bigint;
 if sh.status in ('closed','reviewed') then
  if sh.counted_minor is distinct from v_amount then raise exception 'Shift already closed with a different count.' using errcode='22023'; end if;
  return jsonb_build_object('ok',true,'shift',to_jsonb(sh));
 end if;
 if v_amount is null or v_amount not between 0 and 100000000000000 or (p_payload->>'confirm') is distinct from 'true'
 or (v_amount<>v_expected and length(v_note)<3) then raise exception 'Confirm counted cash and explain any variance.' using errcode='22023'; end if;
 update golden_rose_retail.shifts set status='closed',counted_minor=v_amount,expected_minor=v_expected,
 variance_minor=v_amount-v_expected,closed_at=clock_timestamp(),close_note=v_note where id=sh.id returning * into sh;
 return jsonb_build_object('ok',true,'shift',to_jsonb(sh));
end $$;
revoke all on function public.gr_cashier_shifts(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.gr_cashier_shifts(text,jsonb) to authenticated;

create table golden_rose_crm.opportunities(
 id uuid primary key,
 location_id uuid not null references golden_rose.locations(id),
 customer_id uuid references golden_rose_crm.customers(id),
 contact_name text not null check(length(btrim(contact_name)) between 2 and 160),
 contact_phone text check(length(contact_phone)<=60),
 title text not null check(length(btrim(title)) between 3 and 160),
 stage text not null check(stage in ('new','qualified','proposal','negotiation','won','lost')),
 expected_minor bigint not null check(expected_minor between 0 and 100000000000000),
 probability integer not null check(probability between 0 and 100),
 expected_close date,
 assigned_to uuid not null references auth.users(id),
 notes text not null default '' check(length(notes)<=4000),
 quote_id uuid references golden_rose_billing.documents(id),
 revision integer not null default 1 check(revision>0),
 created_by uuid not null references auth.users(id),
 updated_by uuid not null references auth.users(id),
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 check((stage<>'won' or probability=100) and (stage<>'lost' or probability=0))
);
create index opportunities_location_idx on golden_rose_crm.opportunities(location_id,stage,updated_at desc);
create table golden_rose_crm.opportunity_activities(
 id uuid primary key,
 opportunity_id uuid not null references golden_rose_crm.opportunities(id),
 kind text not null check(kind in ('call','message','meeting','task')),
 subject text not null check(length(btrim(subject)) between 3 and 200),
 due_at timestamptz not null,
 state text not null default 'open' check(state in ('open','done','cancelled')),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default clock_timestamp(),
 resolved_by uuid references auth.users(id),
 resolved_at timestamptz,
 check((state='open')=(resolved_at is null and resolved_by is null))
);
create index opportunity_activities_idx on golden_rose_crm.opportunity_activities(opportunity_id,state,due_at);
create table golden_rose_crm.pipeline_events(
 id bigint generated always as identity primary key,
 opportunity_id uuid not null references golden_rose_crm.opportunities(id),
 action text not null,
 actor_id uuid not null references auth.users(id),
 details jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default clock_timestamp()
);
create index pipeline_events_idx on golden_rose_crm.pipeline_events(opportunity_id,id);
alter table golden_rose_crm.opportunities enable row level security;
alter table golden_rose_crm.opportunity_activities enable row level security;
alter table golden_rose_crm.pipeline_events enable row level security;
revoke all on golden_rose_crm.opportunities,golden_rose_crm.opportunity_activities,golden_rose_crm.pipeline_events from public,anon,authenticated,service_role;
revoke all on sequence golden_rose_crm.pipeline_events_id_seq from public,anon,authenticated,service_role;
create trigger pipeline_events_immutable before update or delete on golden_rose_crm.pipeline_events for each row execute function golden_rose.block_movement_rewrite();

create function public.gr_sales_pipeline(p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s golden_rose.staff_members%rowtype; o golden_rose_crm.opportunities%rowtype; a golden_rose_crm.opportunity_activities%rowtype;
 v_location uuid; v_id uuid; v_customer uuid; v_assigned uuid; v_quote uuid; v_contact text; v_phone text; v_title text; v_stage text; v_notes text;
 v_expected bigint; v_probability integer; v_close date; v_revision integer; v_offset integer; v_items jsonb; v_locations jsonb; v_activities jsonb; v_events jsonb; v_kind text; v_subject text; v_due timestamptz; v_state text; v_forecast jsonb;
begin
 s:=golden_rose_employment.permission_staff_context();
 if s.role not in ('owner','manager','sales_staff') or (s.role<>'owner' and exists(select 1 from golden_rose_employment.staff_module_access x where x.user_id=s.user_id and x.overrides->>'customers'='deny')) then raise exception 'CRM access denied.' using errcode='42501'; end if;
 if p_action is null or p_payload is null or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>30000 then raise exception 'Invalid pipeline request.' using errcode='22023'; end if;
 if p_action='locations' then
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) order by name,id),'[]'::jsonb) into v_locations from golden_rose.locations where is_active and location_type='store' and (s.role='owner' or id=s.location_id);
  return jsonb_build_object('ok',true,'locations',v_locations,'role',s.role,'actorId',s.user_id);
 end if;
 if p_action in ('list','save','choices') then
  v_location:=(p_payload->>'locationId')::uuid;
  if v_location is null or not exists(select 1 from golden_rose.locations where id=v_location and is_active and location_type='store') or (s.role<>'owner' and v_location is distinct from s.location_id) then raise exception 'CRM location denied.' using errcode='42501'; end if;
 end if;
 if p_action='list' then
  v_offset:=coalesce((p_payload->>'offset')::integer,0);
  if v_offset not between 0 and 1000000 then raise exception 'Invalid offset.' using errcode='22023'; end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.updated_at desc,x.id),'[]'::jsonb) into v_items from (
   select op.*,(select min(due_at) from golden_rose_crm.opportunity_activities where opportunity_id=op.id and state='open') next_activity
   from golden_rose_crm.opportunities op where location_id=v_location and (s.role in ('owner','manager') or assigned_to=s.user_id)
   and (p_payload->>'stage' is null or stage=p_payload->>'stage')
   order by updated_at desc,id limit 50 offset v_offset
  ) x;
  select jsonb_build_object('openCount',count(*) filter(where stage not in ('won','lost')),
   'openExpectedMinor',coalesce(sum(expected_minor) filter(where stage not in ('won','lost')),0),
   'weightedExpectedMinor',coalesce(sum(round(expected_minor::numeric*probability/100)) filter(where stage not in ('won','lost')),0),
   'wonExpectedMinor',coalesce(sum(expected_minor) filter(where stage='won'),0),
   'lostCount',count(*) filter(where stage='lost')) into v_forecast from golden_rose_crm.opportunities
   where location_id=v_location and (s.role in ('owner','manager') or assigned_to=s.user_id);
  return jsonb_build_object('ok',true,'items',v_items,'forecast',v_forecast);
 end if;
 if p_action='choices' then
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',full_name) order by full_name,id),'[]'::jsonb) into v_items from (
   select id,full_name from golden_rose_crm.customers where location_id=v_location and status='active'
   and strpos(lower(full_name),lower(left(coalesce(p_payload->>'search',''),80)))>0
   order by full_name,id limit 50) x;
  select coalesce(jsonb_agg(jsonb_build_object('id',user_id,'role',role) order by role,user_id),'[]'::jsonb) into v_locations from golden_rose.staff_members
   where status='active' and revoked_at is null and role in ('owner','manager','sales_staff') and (role='owner' or location_id=v_location) and (s.role in ('owner','manager') or user_id=s.user_id);
  return jsonb_build_object('ok',true,'customers',v_items,'assignees',v_locations);
 end if;
 if p_action='save' then
  v_id:=(p_payload->>'id')::uuid; v_customer:=(p_payload->>'customerId')::uuid;
  v_assigned:=coalesce((p_payload->>'assignedTo')::uuid,s.user_id); v_quote:=(p_payload->>'quoteId')::uuid;
  v_contact:=btrim(coalesce(p_payload->>'contactName','')); v_phone:=nullif(btrim(coalesce(p_payload->>'contactPhone','')),'');
  v_title:=btrim(coalesce(p_payload->>'title','')); v_stage:=p_payload->>'stage'; v_notes:=coalesce(p_payload->>'notes','');
  v_expected:=(p_payload->>'expectedMinor')::bigint; v_probability:=(p_payload->>'probability')::integer;
  v_close:=(p_payload->>'expectedClose')::date; v_revision:=(p_payload->>'expectedRevision')::integer;
  if v_id is null or v_revision is null or v_revision<0 or length(v_contact) not between 2 and 160 or coalesce(length(v_phone),0)>60
  or length(v_title) not between 3 and 160 or v_stage is null or v_stage not in ('new','qualified','proposal','negotiation','won','lost')
  or v_expected is null or v_expected not between 0 and 100000000000000 or v_probability is null or v_probability not between 0 and 100
  or length(v_notes)>4000 or (v_stage='won' and v_probability<>100) or (v_stage='lost' and v_probability<>0)
  then raise exception 'Invalid opportunity fields.' using errcode='22023'; end if;
  if not exists(select 1 from golden_rose.staff_members where user_id=v_assigned and status='active' and revoked_at is null and role in ('owner','manager','sales_staff') and (role='owner' or location_id=v_location))
  or (s.role='sales_staff' and v_assigned<>s.user_id) then raise exception 'Invalid opportunity assignee.' using errcode='42501'; end if;
  if v_customer is not null and not exists(select 1 from golden_rose_crm.customers where id=v_customer and location_id=v_location and status='active') then raise exception 'Customer unavailable.' using errcode='42501'; end if;
  if v_quote is not null and (s.role not in ('owner','manager') or v_customer is null or not exists(select 1 from golden_rose_billing.documents where id=v_quote and kind='quotation' and location_id=v_location and customer_id=v_customer))
  then raise exception 'Quotation must belong to the selected customer and store.' using errcode='42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('gr-pipeline:'||v_id::text,0));
  select * into o from golden_rose_crm.opportunities where id=v_id for update;
  if found then
   if o.location_id<>v_location or (s.role='sales_staff' and o.assigned_to<>s.user_id) then raise exception 'Opportunity unavailable.' using errcode='42501'; end if;
   if o.revision<>v_revision then raise exception 'Opportunity changed. Refresh before saving.' using errcode='40001'; end if;
   update golden_rose_crm.opportunities set customer_id=v_customer,contact_name=v_contact,contact_phone=v_phone,title=v_title,stage=v_stage,expected_minor=v_expected,probability=v_probability,expected_close=v_close,assigned_to=v_assigned,notes=v_notes,quote_id=v_quote,revision=revision+1,updated_by=s.user_id,updated_at=clock_timestamp() where id=v_id returning * into o;
  else
   if v_revision<>0 then raise exception 'Opportunity not found.' using errcode='22023'; end if;
   insert into golden_rose_crm.opportunities(id,location_id,customer_id,contact_name,contact_phone,title,stage,expected_minor,probability,expected_close,assigned_to,notes,quote_id,created_by,updated_by)
   values(v_id,v_location,v_customer,v_contact,v_phone,v_title,v_stage,v_expected,v_probability,v_close,v_assigned,v_notes,v_quote,s.user_id,s.user_id) returning * into o;
  end if;
  insert into golden_rose_crm.pipeline_events(opportunity_id,action,actor_id,details) values(o.id,case when v_revision=0 then 'created' else 'updated' end,s.user_id,jsonb_build_object('stage',o.stage,'revision',o.revision,'expectedMinor',o.expected_minor));
  return jsonb_build_object('ok',true,'opportunity',to_jsonb(o));
 end if;
 if p_action not in ('detail','activity_add','activity_resolve') then raise exception 'Unknown pipeline operation.' using errcode='22023'; end if;
 v_id:=(p_payload->>'opportunityId')::uuid;
 select * into o from golden_rose_crm.opportunities where id=v_id for update;
 if not found or (s.role<>'owner' and o.location_id is distinct from s.location_id) or (s.role='sales_staff' and o.assigned_to<>s.user_id) then raise exception 'Opportunity unavailable.' using errcode='42501'; end if;
 if p_action='detail' then
  select coalesce(jsonb_agg(to_jsonb(x) order by x.due_at,x.id),'[]'::jsonb) into v_activities from (select * from golden_rose_crm.opportunity_activities where opportunity_id=o.id order by due_at,id limit 100) x;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.id desc),'[]'::jsonb) into v_events from (select * from golden_rose_crm.pipeline_events where opportunity_id=o.id order by id desc limit 100) x;
  return jsonb_build_object('ok',true,'opportunity',to_jsonb(o),'activities',v_activities,'events',v_events);
 end if;
 v_id:=(p_payload->>'id')::uuid;
 if v_id is null then raise exception 'Activity reference required.' using errcode='22023'; end if;
 if p_action='activity_add' then
  v_kind:=p_payload->>'kind'; v_subject:=btrim(coalesce(p_payload->>'subject','')); v_due:=(p_payload->>'dueAt')::timestamptz;
  if v_kind is null or v_kind not in ('call','message','meeting','task') or length(v_subject) not between 3 and 200 or v_due is null then raise exception 'Activity subject and due time required.' using errcode='22023'; end if;
  select * into a from golden_rose_crm.opportunity_activities where id=v_id;
  if found then
   if a.opportunity_id<>o.id or a.kind<>v_kind or a.subject<>v_subject or a.due_at<>v_due or a.created_by<>s.user_id then raise exception 'Activity reference used.' using errcode='22023'; end if;
   return jsonb_build_object('ok',true,'activity',to_jsonb(a));
  end if;
  insert into golden_rose_crm.opportunity_activities(id,opportunity_id,kind,subject,due_at,created_by) values(v_id,o.id,v_kind,v_subject,v_due,s.user_id) returning * into a;
 else
  v_state:=p_payload->>'state';
  if v_state is null or v_state not in ('done','cancelled') then raise exception 'Choose a resolution.' using errcode='22023'; end if;
  select * into a from golden_rose_crm.opportunity_activities where id=v_id and opportunity_id=o.id for update;
  if not found then raise exception 'Activity unavailable.' using errcode='42501'; end if;
  if a.state=v_state then return jsonb_build_object('ok',true,'activity',to_jsonb(a)); end if;
  if a.state<>'open' then raise exception 'Activity already resolved.' using errcode='22023'; end if;
  update golden_rose_crm.opportunity_activities set state=v_state,resolved_by=s.user_id,resolved_at=clock_timestamp() where id=v_id returning * into a;
 end if;
 insert into golden_rose_crm.pipeline_events(opportunity_id,action,actor_id,details) values(o.id,p_action,s.user_id,jsonb_build_object('activityId',a.id,'state',a.state));
 return jsonb_build_object('ok',true,'activity',to_jsonb(a));
end $$;
revoke all on function public.gr_sales_pipeline(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.gr_sales_pipeline(text,jsonb) to authenticated;

create table golden_rose_ledger.accounts(
 code text primary key check(code~'^[0-9]{4,8}$'),
 name text not null check(length(btrim(name)) between 2 and 120),
 kind text not null check(kind in ('asset','liability','equity','income','expense'))
);
insert into golden_rose_ledger.accounts(code,name,kind) values
 ('1000','Cash on hand','asset'),('1010','Bank and payment clearing','asset'),('1200','Accounts receivable','asset'),('1300','Inventory','asset'),
 ('2000','Accounts payable','liability'),('2100','Tax payable','liability'),('3000','Opening equity','equity'),
 ('4000','Retail sales','income'),('4010','Wholesale sales','income'),('4090','Sales returns and allowances','income'),
 ('5000','Cost of goods sold','expense'),('6000','Operating expenses','expense'),('6010','Inventory loss','expense');
create table golden_rose_ledger.entries(
 id uuid primary key,
 location_id uuid not null references golden_rose.locations(id),
 entry_date date not null,
 reference text not null check(length(btrim(reference)) between 3 and 160),
 memo text not null check(length(btrim(memo)) between 3 and 500),
 reverses_id uuid unique references golden_rose_ledger.entries(id),
 request_payload jsonb not null,
 posted_by uuid not null references auth.users(id),
 posted_at timestamptz not null default clock_timestamp()
);
create unique index entries_manual_reference_idx on golden_rose_ledger.entries(location_id,lower(reference)) where reverses_id is null;
create index entries_location_date_idx on golden_rose_ledger.entries(location_id,entry_date,id);
create table golden_rose_ledger.lines(
 entry_id uuid not null references golden_rose_ledger.entries(id),
 line_number integer not null check(line_number between 1 and 100),
 account_code text not null references golden_rose_ledger.accounts(code),
 debit_minor bigint not null check(debit_minor between 0 and 100000000000000),
 credit_minor bigint not null check(credit_minor between 0 and 100000000000000),
 primary key(entry_id,line_number),
 check((debit_minor>0 and credit_minor=0) or (credit_minor>0 and debit_minor=0))
);
alter table golden_rose_ledger.accounts enable row level security;
alter table golden_rose_ledger.entries enable row level security;
alter table golden_rose_ledger.lines enable row level security;
revoke all on all tables in schema golden_rose_ledger from public,anon,authenticated,service_role;
create trigger journal_entries_immutable before update or delete on golden_rose_ledger.entries for each row execute function golden_rose.block_movement_rewrite();
create trigger journal_lines_immutable before update or delete on golden_rose_ledger.lines for each row execute function golden_rose.block_movement_rewrite();
create function golden_rose_ledger.check_balance() returns trigger language plpgsql set search_path='' as $$
declare v_id uuid; v_count bigint; v_balance numeric;
begin
 v_id:=case when tg_table_name='entries' then new.id else new.entry_id end;
 select count(*),coalesce(sum(debit_minor::numeric-credit_minor),0) into v_count,v_balance from golden_rose_ledger.lines where entry_id=v_id;
 if v_count<2 or v_balance<>0 then raise exception 'Journal entry is not balanced.' using errcode='23514'; end if;
 return null;
end $$;
revoke all on function golden_rose_ledger.check_balance() from public,anon,authenticated,service_role;
create constraint trigger ledger_entry_balance after insert on golden_rose_ledger.entries deferrable initially deferred for each row execute function golden_rose_ledger.check_balance();
create constraint trigger ledger_line_balance after insert on golden_rose_ledger.lines deferrable initially deferred for each row execute function golden_rose_ledger.check_balance();

create function public.gr_manual_ledger(p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s golden_rose.staff_members%rowtype; e golden_rose_ledger.entries%rowtype; original golden_rose_ledger.entries%rowtype;
 v_location uuid; v_id uuid; v_date date; v_from date; v_to date; v_reference text; v_memo text; v_rows jsonb; v_item jsonb; v_code text; v_debit bigint; v_credit bigint;
 v_debits numeric:=0; v_credits numeric:=0; v_n integer:=0; v_items jsonb; v_locations jsonb; v_offset integer; v_name text; v_kind text;
begin
 s:=golden_rose_employment.permission_staff_context();
 if s.role not in ('owner','accountant') or (s.role<>'owner' and exists(select 1 from golden_rose_employment.staff_module_access a where a.user_id=s.user_id and a.overrides->>'reports'='deny')) then raise exception 'Accounting access denied.' using errcode='42501'; end if;
 if p_action is null or p_payload is null or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>50000 then raise exception 'Invalid journal request.' using errcode='22023'; end if;
 if p_action='locations' then
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) order by name,id),'[]'::jsonb) into v_locations from golden_rose.locations where is_active and (s.role='owner' or id=s.location_id);
  select coalesce(jsonb_agg(to_jsonb(a) order by code),'[]'::jsonb) into v_items from golden_rose_ledger.accounts a;
  return jsonb_build_object('ok',true,'locations',v_locations,'accounts',v_items,'scope','manual_journal_only');
 end if;
 if p_action='account_create' then
  if s.role<>'owner' then raise exception 'Owner access required.' using errcode='42501'; end if;
  v_code:=p_payload->>'code'; v_name:=btrim(coalesce(p_payload->>'name','')); v_kind:=p_payload->>'kind';
  if v_code is null or v_code!~'^[0-9]{4,8}$' or length(v_name) not between 2 and 120 or v_kind is null or v_kind not in ('asset','liability','equity','income','expense') then raise exception 'Invalid account.' using errcode='22023'; end if;
  insert into golden_rose_ledger.accounts(code,name,kind) values(v_code,v_name,v_kind);
  return jsonb_build_object('ok',true);
 end if;
 v_location:=(p_payload->>'locationId')::uuid;
 if v_location is null or not exists(select 1 from golden_rose.locations where id=v_location and is_active) or (s.role<>'owner' and v_location is distinct from s.location_id) then raise exception 'Accounting location denied.' using errcode='42501'; end if;
 if p_action in ('trial_balance','entries') then
  v_from:=(p_payload->>'from')::date; v_to:=(p_payload->>'to')::date;
  if v_from is null or v_to is null or v_from>v_to or v_to-v_from>3660 then raise exception 'Valid reporting dates required.' using errcode='22023'; end if;
  if p_action='entries' then
   v_offset:=coalesce((p_payload->>'offset')::integer,0);
   if v_offset not between 0 and 1000000 then raise exception 'Invalid offset.' using errcode='22023'; end if;
   select coalesce(jsonb_agg(to_jsonb(x) order by x.entry_date desc,x.posted_at desc,x.id),'[]'::jsonb) into v_items from (
    select j.id,j.location_id,j.entry_date,j.reference,j.memo,j.reverses_id,j.posted_at,j.posted_by,(select sum(debit_minor) from golden_rose_ledger.lines where entry_id=j.id) total_minor
    from golden_rose_ledger.entries j where location_id=v_location and entry_date between v_from and v_to order by entry_date desc,posted_at desc,id limit 50 offset v_offset
   ) x;
  else
   select coalesce(jsonb_agg(to_jsonb(x) order by x.code),'[]'::jsonb) into v_items from (
    select a.code,a.name,a.kind,coalesce(sum(l.debit_minor) filter(where j.entry_date<v_from),0)-coalesce(sum(l.credit_minor) filter(where j.entry_date<v_from),0) opening_net_minor,
    coalesce(sum(l.debit_minor) filter(where j.entry_date between v_from and v_to),0) debit_minor,
    coalesce(sum(l.credit_minor) filter(where j.entry_date between v_from and v_to),0) credit_minor,
    coalesce(sum(l.debit_minor),0)-coalesce(sum(l.credit_minor),0) closing_net_minor
    from golden_rose_ledger.accounts a left join (
     golden_rose_ledger.lines l join golden_rose_ledger.entries j on j.id=l.entry_id and j.location_id=v_location and j.entry_date<=v_to
    ) on l.account_code=a.code group by a.code,a.name,a.kind
   ) x;
  end if;
  return jsonb_build_object('ok',true,'items',v_items,'scope','manual_journal_only','operationalProfitAvailable',false);
 end if;
 v_id:=(p_payload->>'id')::uuid;
 if v_id is null then raise exception 'Journal reference required.' using errcode='22023'; end if;
 if p_action='detail' then
  select * into e from golden_rose_ledger.entries where id=v_id and location_id=v_location;
  if not found then raise exception 'Entry unavailable.' using errcode='42501'; end if;
  select coalesce(jsonb_agg(to_jsonb(l) order by line_number),'[]'::jsonb) into v_items from golden_rose_ledger.lines l where entry_id=e.id;
  return jsonb_build_object('ok',true,'entry',to_jsonb(e)-'request_payload','lines',v_items);
 end if;
 if p_action not in ('post','reverse') or (p_payload->>'confirm') is distinct from 'true' then raise exception 'Confirm the journal operation.' using errcode='22023'; end if;
 v_date:=(p_payload->>'entryDate')::date; v_reference:=btrim(coalesce(p_payload->>'reference','')); v_memo:=btrim(coalesce(p_payload->>'memo',''));
 if v_date is null or v_date>(now() at time zone 'Africa/Lagos')::date or length(v_reference) not between 3 and 160 or length(v_memo) not between 3 and 500 then raise exception 'Journal date, reference and memo required.' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('gr-journal:'||v_id::text,0));
 select * into e from golden_rose_ledger.entries where id=v_id;
 if found then
  if e.location_id<>v_location or e.posted_by<>s.user_id or e.request_payload<>p_payload then raise exception 'Journal reference used.' using errcode='22023'; end if;
  return jsonb_build_object('ok',true,'entry',to_jsonb(e)-'request_payload');
 end if;
 if p_action='reverse' then
  select * into original from golden_rose_ledger.entries where id=(p_payload->>'originalId')::uuid and location_id=v_location for update;
  if not found or original.reverses_id is not null or v_date<original.entry_date then raise exception 'Original entry unavailable for reversal.' using errcode='22023'; end if;
  insert into golden_rose_ledger.entries(id,location_id,entry_date,reference,memo,reverses_id,request_payload,posted_by)
  values(v_id,v_location,v_date,v_reference,v_memo,original.id,p_payload,s.user_id) returning * into e;
  insert into golden_rose_ledger.lines(entry_id,line_number,account_code,debit_minor,credit_minor)
  select e.id,line_number,account_code,credit_minor,debit_minor from golden_rose_ledger.lines where entry_id=original.id;
 else
  v_rows:=p_payload->'lines';
  if v_rows is null or jsonb_typeof(v_rows)<>'array' or jsonb_array_length(v_rows) not between 2 and 100 then raise exception 'Provide 2 to 100 journal lines.' using errcode='22023'; end if;
  insert into golden_rose_ledger.entries(id,location_id,entry_date,reference,memo,request_payload,posted_by)
  values(v_id,v_location,v_date,v_reference,v_memo,p_payload,s.user_id) returning * into e;
  for v_item in select value from jsonb_array_elements(v_rows) loop
   v_code:=v_item->>'accountCode'; v_debit:=(v_item->>'debitMinor')::bigint; v_credit:=(v_item->>'creditMinor')::bigint;
   if v_code is null or v_debit is null or v_credit is null or v_debit not between 0 and 100000000000000 or v_credit not between 0 and 100000000000000 or not ((v_debit>0 and v_credit=0) or (v_credit>0 and v_debit=0)) then raise exception 'Each journal line requires one positive debit or credit.' using errcode='22023'; end if;
   v_n:=v_n+1; v_debits:=v_debits+v_debit; v_credits:=v_credits+v_credit;
   insert into golden_rose_ledger.lines(entry_id,line_number,account_code,debit_minor,credit_minor) values(e.id,v_n,v_code,v_debit,v_credit);
  end loop;
  if v_debits<>v_credits then raise exception 'Debits and credits must balance.' using errcode='23514'; end if;
 end if;
 return jsonb_build_object('ok',true,'entry',to_jsonb(e)-'request_payload');
end $$;
revoke all on function public.gr_manual_ledger(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.gr_manual_ledger(text,jsonb) to authenticated;
notify pgrst,'reload schema';
