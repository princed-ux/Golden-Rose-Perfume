create or replace function golden_rose_ledger.check_balance() returns trigger language plpgsql security definer set search_path='' as $$
declare v_id uuid; v_count bigint; v_balance numeric;
begin
 if tg_table_name='entries' then v_id:=new.id; else v_id:=new.entry_id; end if;
 select count(*),coalesce(sum(debit_minor::numeric-credit_minor),0) into v_count,v_balance from golden_rose_ledger.lines where entry_id=v_id;
 if v_count<2 or v_balance<>0 then raise exception 'Journal entry is not balanced.' using errcode='23514'; end if;
 return null;
end $$;
revoke all on function golden_rose_ledger.check_balance() from public,anon,authenticated,service_role;