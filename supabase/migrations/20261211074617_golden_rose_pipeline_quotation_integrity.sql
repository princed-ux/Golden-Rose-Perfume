CREATE OR REPLACE FUNCTION public.gr_sales_pipeline(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
   if s.role='sales_staff' and o.quote_id is not null then
    if v_customer is distinct from o.customer_id then raise exception 'Owner or manager must change the customer of a linked quotation.' using errcode='42501'; end if;
    v_quote:=o.quote_id;
   end if;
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
end $function$

;
notify pgrst,'reload schema';