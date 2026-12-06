-- Source-controlled replacement for the hosted Amara preview gateway dependencies.
-- Keep the existing service-only admission and model capacity controls.
begin;

create table if not exists golden_rose.amara_preview_rate (
  user_id uuid primary key,
  window_start timestamptz not null,
  request_count integer not null check (request_count between 1 and 30)
);
create table if not exists golden_rose.amara_preview_model_gate (
  id integer primary key check (id = 1),
  next_allowed_at timestamptz not null
);
insert into golden_rose.amara_preview_model_gate values (1, now()) on conflict (id) do nothing;
alter table golden_rose.amara_preview_rate enable row level security;
alter table golden_rose.amara_preview_model_gate enable row level security;
revoke all on golden_rose.amara_preview_rate, golden_rose.amara_preview_model_gate from public, anon, authenticated;
grant select, insert, update, delete on golden_rose.amara_preview_rate to service_role;
grant select, insert, update on golden_rose.amara_preview_model_gate to service_role;
grant select on golden_rose_import.source_links to service_role;

CREATE OR REPLACE FUNCTION public.gr_amara_catalog_candidates(p_terms text[] DEFAULT '{}'::text[], p_min bigint DEFAULT NULL::bigint, p_max bigint DEFAULT NULL::bigint, p_limit integer DEFAULT 40)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
with candidates as (
 select p.id,p.name,p.slug,p.description,b.name brand,c.name category,
 (select count(*) from unnest(coalesce(p_terms,'{}'::text[])) t where length(t) between 2 and 80 and strpos(lower(concat_ws(' ',p.name,b.name,c.name,p.description)),lower(t))>0) score
 from golden_rose.products p
 left join golden_rose.brands b on b.id=p.brand_id
 left join golden_rose.categories c on c.id=p.category_id
 where p.is_active and p.is_published
 and coalesce(cardinality(p_terms),0)<=20
 and (p_min is null or p_min>=0)
 and (p_max is null or p_max>=coalesce(p_min,0))
 and not exists (
   select 1 from golden_rose_import.source_links l
   where l.source = 'golden-rose-qa' and l.kind = 'template' and l.target_id = p.id
 )
 and concat_ws(' ',p.name,p.description,b.name,c.name) !~* 'qa[ _-]*test|synthetic qa|training fixture|golden rose qa brand|qa (eau|citrus|floral|oud|unisex)'
 and exists(select 1 from golden_rose.product_variants v where v.product_id=p.id and v.is_active and v.currency='NGN'
   and exists (select 1 from golden_rose.stock_balances sb
     join golden_rose.locations loc on loc.id = sb.location_id and loc.is_active
     where sb.variant_id = v.id and sb.on_hand > sb.reserved) and v.price_minor>=coalesce(p_min,0) and (p_max is null or v.price_minor<=p_max))
), ranked as (
 select * from candidates where coalesce(cardinality(p_terms),0)=0 or score>0
 order by score desc,name,id limit least(greatest(coalesce(p_limit,40),1),80)
)
select jsonb_build_object('items',coalesce(jsonb_agg(jsonb_build_object(
 'id',r.id,'name',r.name,'slug',r.slug,'description',r.description,'brand',r.brand,'category',r.category,
 'variants',coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'sku',v.sku,'sizeMl',v.size_ml,'priceMinor',v.price_minor,'currency',v.currency,'available',true) order by v.price_minor,v.id)
 from golden_rose.product_variants v where v.product_id=r.id and v.is_active and v.currency='NGN'
   and exists (select 1 from golden_rose.stock_balances sb
     join golden_rose.locations loc on loc.id = sb.location_id and loc.is_active
     where sb.variant_id = v.id and sb.on_hand > sb.reserved) and v.price_minor>=coalesce(p_min,0) and (p_max is null or v.price_minor<=p_max)),'[]'::jsonb),
 'images',coalesce((select jsonb_agg(jsonb_build_object('storagePath',i.storage_path,'altText',i.alt_text) order by i.sort_order,i.created_at,i.id) from golden_rose.product_images i where i.product_id=r.id and exists(select 1 from storage.objects o where o.bucket_id='golden-rose-products' and o.name=i.storage_path)),'[]'::jsonb)
 ) order by r.score desc,r.name,r.id),'[]'::jsonb)) from ranked r;
$function$

CREATE OR REPLACE FUNCTION public.gr_amara_preview_admit(p_user_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_now timestamptz := clock_timestamp(); v_count integer;
begin
  if p_user_id is null then return false; end if;
  insert into golden_rose.amara_preview_rate as r(user_id,window_start,request_count)
    values(p_user_id,v_now,1)
    on conflict(user_id) do update set
      window_start=case when r.window_start <= v_now - interval '1 minute' then v_now else r.window_start end,
      request_count=case when r.window_start <= v_now - interval '1 minute' then 1 else r.request_count+1 end
    where r.window_start <= v_now - interval '1 minute' or r.request_count < 30
    returning request_count into v_count;
  return v_count is not null;
end;
$function$

CREATE OR REPLACE FUNCTION public.gr_amara_preview_model_slot()
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_now timestamptz := clock_timestamp(); v_id integer;
begin
  update golden_rose.amara_preview_model_gate set next_allowed_at=v_now+interval '60 seconds'
    where id=1 and next_allowed_at <= v_now returning id into v_id;
  return v_id is not null;
end;
$function$


revoke all on function public.gr_amara_preview_admit(uuid) from public, anon, authenticated;
revoke all on function public.gr_amara_preview_model_slot() from public, anon, authenticated;
revoke all on function public.gr_amara_catalog_candidates(text[], bigint, bigint, integer) from public, anon, authenticated;
grant execute on function public.gr_amara_preview_admit(uuid) to service_role;
grant execute on function public.gr_amara_preview_model_slot() to service_role;
grant execute on function public.gr_amara_catalog_candidates(text[], bigint, bigint, integer) to service_role;

commit;
