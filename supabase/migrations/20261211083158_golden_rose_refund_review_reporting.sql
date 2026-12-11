alter table golden_rose_retail.refunds add column rejected_by uuid references auth.users(id),add column rejected_at timestamptz;
CREATE OR REPLACE FUNCTION public.gr_pos_refunds(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 s golden_rose.staff_members%rowtype; ps golden_rose.pos_sales%rowtype;
 r golden_rose_retail.refunds%rowtype; ln golden_rose.pos_sale_lines%rowtype;
 sh golden_rose_retail.shifts%rowtype;
 v_id uuid; v_sale uuid; v_location uuid; v_line integer; v_qty integer; v_returned bigint;
 v_prior_subtotal numeric; v_prior_refund numeric; v_refund bigint;
 v_cash bigint; v_transfer bigint; v_card bigint; v_used_cash numeric; v_used_transfer numeric; v_used_card numeric;
 v_expected numeric; v_restock boolean; v_reason text; v_note text; v_evidence text; v_items jsonb;
 v_offset integer; v_number bigint;
begin
 s:=golden_rose_employment.permission_staff_context();
 if public.gr_employee_password_state() is distinct from 'none' or s.role not in ('owner','manager','cashier')
 or (s.role<>'owner' and exists(select 1 from golden_rose_employment.staff_module_access a where a.user_id=s.user_id and (a.overrides->>'pos'='deny' or a.overrides->>'orders'='deny')))
 then raise exception 'Refund access denied.' using errcode='42501'; end if;
 if p_action is null or p_payload is null or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>16000
 then raise exception 'Invalid refund request.' using errcode='22023'; end if;
 if p_action='locations' then
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) order by name,id),'[]'::jsonb) into v_items
  from golden_rose.locations where is_active and location_type='store' and (s.role='owner' or id=s.location_id);
  return jsonb_build_object('ok',true,'locations',v_items);
 end if;
 if p_action in ('list','lookup') then
  v_location:=(p_payload->>'locationId')::uuid;
  if v_location is null or not exists(select 1 from golden_rose.locations where id=v_location and is_active and location_type='store')
   or (s.role<>'owner' and v_location is distinct from s.location_id) then raise exception 'Store access denied.' using errcode='42501'; end if;
 end if;
 if p_action='list' then
  v_offset:=coalesce((p_payload->>'offset')::integer,0);
  if v_offset not between 0 and 1000000 then raise exception 'Invalid offset.' using errcode='22023'; end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]'::jsonb) into v_items from (
   select rr.*,p.sale_number,l.product_name,l.sku,
    case when s.role='owner' then p.cash_tendered_minor-p.change_minor-coalesce((select sum(x.cash_minor) from golden_rose_retail.refunds x where x.sale_id=p.id and x.status='completed'),0) end as cash_remaining_minor,
    case when s.role='owner' then p.bank_transfer_minor-coalesce((select sum(x.transfer_minor) from golden_rose_retail.refunds x where x.sale_id=p.id and x.status='completed'),0) end as transfer_remaining_minor,
    case when s.role='owner' then p.card_minor-coalesce((select sum(x.card_minor) from golden_rose_retail.refunds x where x.sale_id=p.id and x.status='completed'),0) end as card_remaining_minor
    from golden_rose_retail.refunds rr
   join golden_rose.pos_sales p on p.id=rr.sale_id join golden_rose.pos_sale_lines l on l.sale_id=rr.sale_id and l.line_number=rr.line_number
   where p.location_id=v_location and (s.role in ('owner','manager') or rr.requested_by=s.user_id)
   order by rr.created_at desc,rr.id limit 50 offset v_offset
  ) x;
  return jsonb_build_object('ok',true,'items',v_items);
 end if;
 if p_action='lookup' then
  v_number:=(p_payload->>'saleNumber')::bigint;
  select * into ps from golden_rose.pos_sales where sale_number=v_number and location_id=v_location;
  if not found then raise exception 'Receipt not found at this store.' using errcode='22023'; end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.line_number),'[]'::jsonb) into v_items from (
   select l.line_number,l.product_name,l.sku,l.quantity,l.unit_price_minor,l.line_subtotal_minor,
   l.quantity-coalesce((select sum(rr.quantity) from golden_rose_retail.refunds rr where rr.sale_id=l.sale_id and rr.line_number=l.line_number and rr.status in ('submitted','approved','completed')),0) as remaining_quantity
   from golden_rose.pos_sale_lines l where l.sale_id=ps.id
  ) x;
  return jsonb_build_object('ok',true,'sale',jsonb_build_object('id',ps.id,'sale_number',ps.sale_number,'total_minor',ps.total_minor,'discount_minor',ps.discount_minor,'created_at',ps.created_at),'lines',v_items);
 end if;
 if p_action not in ('create','approve','reject','complete') then raise exception 'Unknown refund action.' using errcode='22023'; end if;
 v_id:=(p_payload->>'id')::uuid;
 if v_id is null then raise exception 'Refund reference required.' using errcode='22023'; end if;
 if p_action='create' then v_sale:=(p_payload->>'saleId')::uuid; else
  select sale_id into v_sale from golden_rose_retail.refunds where id=v_id;
 end if;
 select * into ps from golden_rose.pos_sales where id=v_sale;
 if not found or (s.role<>'owner' and s.location_id is distinct from ps.location_id) then raise exception 'Receipt unavailable.' using errcode='42501'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('gr-refund:'||ps.id::text,0));
 select * into r from golden_rose_retail.refunds where id=v_id for update;
 if p_action='create' then
  v_line:=(p_payload->>'lineNumber')::integer; v_qty:=(p_payload->>'quantity')::integer;
  v_restock:=(p_payload->>'restock')::boolean; v_reason:=btrim(coalesce(p_payload->>'reason',''));
  if v_line is null or v_qty is null or v_qty not between 1 and 100 or v_restock is null or length(v_reason) not between 3 and 500 then raise exception 'Quantity, condition and reason required.' using errcode='22023'; end if;
  if r.id is not null then
   if r.sale_id<>ps.id or r.requested_by<>s.user_id or r.line_number<>v_line or r.quantity<>v_qty or r.restock<>v_restock or r.reason<>v_reason then raise exception 'Refund reference already used.' using errcode='22023'; end if;
   return jsonb_build_object('ok',true,'refund',to_jsonb(r));
  end if;
  if exists(select 1 from golden_rose_retail.refunds where sale_id=ps.id and status in ('submitted','approved')) then raise exception 'Resolve the pending refund for this receipt first.' using errcode='22023'; end if;
  select * into ln from golden_rose.pos_sale_lines where sale_id=ps.id and line_number=v_line;
  if not found then raise exception 'Receipt line unavailable.' using errcode='22023'; end if;
  select coalesce(sum(quantity),0) into v_returned from golden_rose_retail.refunds where sale_id=ps.id and line_number=v_line and status='completed';
  if v_returned+v_qty>ln.quantity then raise exception 'Returned quantity exceeds original purchase.' using errcode='23514'; end if;
  select coalesce(sum(rr.quantity::numeric*l.unit_price_minor),0),coalesce(sum(rr.refund_minor),0)
   into v_prior_subtotal,v_prior_refund from golden_rose_retail.refunds rr join golden_rose.pos_sale_lines l on l.sale_id=rr.sale_id and l.line_number=rr.line_number where rr.sale_id=ps.id and rr.status='completed';
  if (select coalesce(sum(line_subtotal_minor),0) from golden_rose.pos_sale_lines where sale_id=ps.id)<>ps.subtotal_minor then raise exception 'Receipt totals must be reconciled first.' using errcode='23514'; end if;
  v_refund:=(floor((v_prior_subtotal+v_qty::numeric*ln.unit_price_minor)*ps.total_minor/ps.subtotal_minor)-v_prior_refund)::bigint;
  if v_refund<0 or v_prior_refund+v_refund>ps.total_minor then raise exception 'Refund exceeds original net payment.' using errcode='23514'; end if;
  insert into golden_rose_retail.refunds(id,sale_id,line_number,quantity,refund_minor,restock,reason,requested_by)
   values(v_id,ps.id,v_line,v_qty,v_refund,v_restock,v_reason,s.user_id) returning * into r;
  return jsonb_build_object('ok',true,'refund',to_jsonb(r));
 end if;
 if r.id is null or r.sale_id<>ps.id then raise exception 'Refund unavailable.' using errcode='42501'; end if;
 if s.role<>'owner' then raise exception 'Only the owner can approve, reject or record a refund payment.' using errcode='42501'; end if;
 v_note:=btrim(coalesce(p_payload->>'note',''));
 if length(v_note)>500 then raise exception 'Review note too long.' using errcode='22023'; end if;
 if p_action='approve' then
  if r.status in ('approved','completed') then return jsonb_build_object('ok',true,'refund',to_jsonb(r)); end if;
  if r.status<>'submitted' or p_payload->'confirm' is distinct from 'true'::jsonb then raise exception 'Confirm the submitted refund.' using errcode='22023'; end if;
  update golden_rose_retail.refunds set status='approved',approved_by=s.user_id,approved_at=clock_timestamp(),review_note=v_note where id=r.id returning * into r;
 elsif p_action='reject' then
  if r.status='rejected' then return jsonb_build_object('ok',true,'refund',to_jsonb(r)); end if;
  if r.status not in ('submitted','approved') or length(v_note)<3 or p_payload->'confirmNoPayment' is distinct from 'true'::jsonb then raise exception 'Confirm that no refund payment was made and enter a rejection reason.' using errcode='22023'; end if;
  update golden_rose_retail.refunds set status='rejected',review_note=v_note,rejected_by=s.user_id,rejected_at=clock_timestamp() where id=r.id returning * into r;
 else
  v_cash:=(p_payload->>'cashMinor')::bigint; v_transfer:=(p_payload->>'transferMinor')::bigint; v_card:=(p_payload->>'cardMinor')::bigint;
  v_evidence:=btrim(coalesce(p_payload->>'evidence',''));
  if r.status='completed' then
   if r.cash_minor is distinct from v_cash or r.transfer_minor is distinct from v_transfer or r.card_minor is distinct from v_card or r.evidence is distinct from v_evidence then raise exception 'Refund already recorded with different payment evidence.' using errcode='22023'; end if;
   return jsonb_build_object('ok',true,'refund',to_jsonb(r));
  end if;
  if r.status<>'approved' or p_payload->'confirm' is distinct from 'true'::jsonb or length(v_evidence) not between 3 and 500
   or v_cash is null or v_transfer is null or v_card is null or least(v_cash,v_transfer,v_card)<0
   or v_cash::numeric+v_transfer+v_card<>r.refund_minor then raise exception 'Confirm actual payment evidence and exact refund amount.' using errcode='22023'; end if;
  select coalesce(sum(cash_minor),0),coalesce(sum(transfer_minor),0),coalesce(sum(card_minor),0)
  into v_used_cash,v_used_transfer,v_used_card from golden_rose_retail.refunds where sale_id=ps.id and status='completed';
  if v_cash+v_used_cash>ps.cash_tendered_minor-ps.change_minor or v_transfer+v_used_transfer>ps.bank_transfer_minor or v_card+v_used_card>ps.card_minor
  then raise exception 'Refund allocation exceeds original payment method.' using errcode='23514'; end if;
  if v_cash>0 then
   perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('gr-shift:'||s.user_id::text||':'||ps.location_id::text,0));
   select * into sh from golden_rose_retail.shifts where cashier_id=s.user_id and location_id=ps.location_id and status='open' for update;
   if not found then raise exception 'An open owner cash shift is required to record a cash refund.' using errcode='23514'; end if;
   select sh.opening_minor+coalesce((select sum(p.cash_tendered_minor-p.change_minor) from golden_rose_retail.sale_shifts ss join golden_rose.pos_sales p on p.id=ss.sale_id where ss.shift_id=sh.id),0)+coalesce((select sum(delta_minor) from golden_rose_retail.cash_moves where shift_id=sh.id),0) into v_expected;
   if v_expected<v_cash then raise exception 'Insufficient recorded drawer cash.' using errcode='23514'; end if;
   insert into golden_rose_retail.cash_moves(id,shift_id,actor_id,delta_minor,reason) values(r.id,sh.id,s.user_id,-v_cash,'POS refund '||r.id::text);
  end if;
  if r.restock then
   select * into strict ln from golden_rose.pos_sale_lines where sale_id=r.sale_id and line_number=r.line_number;
   perform golden_rose_inventory.apply_delta(s.user_id,ln.variant_id,ps.location_id,r.quantity,'return',r.id,'Approved sellable POS return');
  end if;
  update golden_rose_retail.refunds set status='completed',completed_by=s.user_id,completed_at=clock_timestamp(),cash_minor=v_cash,transfer_minor=v_transfer,card_minor=v_card,evidence=v_evidence,shift_id=sh.id where id=r.id returning * into r;
 end if;
 return jsonb_build_object('ok',true,'refund',to_jsonb(r));
end $function$
;

create function public.gr_pos_refund_report(p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s golden_rose.staff_members%rowtype; loc uuid; d1 date; d2 date; v_items jsonb; v_sales numeric; v_refunds numeric; v_count bigint; v_cash numeric; v_transfer numeric; v_card numeric;
begin
 s:=golden_rose_employment.permission_staff_context();
 if public.gr_employee_password_state() is distinct from 'none' or s.role not in ('owner','manager','accountant') or (s.role<>'owner' and exists(select 1 from golden_rose_employment.staff_module_access a where a.user_id=s.user_id and a.overrides->>'reports'='deny')) then raise exception 'Reports access denied.' using errcode='42501'; end if;
 if p_payload is null or jsonb_typeof(p_payload)<>'object' then raise exception 'Invalid report.' using errcode='22023'; end if;
 if p_action='locations' then
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) order by name,id),'[]'::jsonb) into v_items from golden_rose.locations where is_active and (s.role='owner' or id=s.location_id);
 return jsonb_build_object('ok',true,'locations',v_items);
 end if;
 if p_action is distinct from 'summary' then raise exception 'Unknown report action.' using errcode='22023'; end if;
 loc:=(p_payload->>'locationId')::uuid; d1:=(p_payload->>'from')::date; d2:=(p_payload->>'to')::date;
 if loc is null or not exists(select 1 from golden_rose.locations where id=loc) or (s.role<>'owner' and loc is distinct from s.location_id) then raise exception 'Report location denied.' using errcode='42501'; end if;
 if d1 is null or d2 is null or d2<d1 or d2-d1>3660 then raise exception 'Invalid reporting period.' using errcode='22023'; end if;
 select coalesce(sum(total_minor),0) into v_sales from golden_rose.pos_sales where location_id=loc and (created_at at time zone 'Africa/Lagos')::date between d1 and d2;
 select count(*),coalesce(sum(r.refund_minor),0),coalesce(sum(r.cash_minor),0),coalesce(sum(r.transfer_minor),0),coalesce(sum(r.card_minor),0) into v_count,v_refunds,v_cash,v_transfer,v_card from golden_rose_retail.refunds r join golden_rose.pos_sales p on p.id=r.sale_id where p.location_id=loc and r.status='completed' and (r.completed_at at time zone 'Africa/Lagos')::date between d1 and d2;
 return jsonb_build_object('ok',true,'grossPosMinor',v_sales,'recordedRefundMinor',v_refunds,'netPosActivityMinor',v_sales-v_refunds,'completedRefundCount',v_count,'cashRefundMinor',v_cash,'transferRefundMinor',v_transfer,'cardRefundMinor',v_card,'profitAvailable',false);
end $$;
revoke all on function public.gr_pos_refund_report(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.gr_pos_refund_report(text,jsonb) to authenticated;
notify pgrst,'reload schema';