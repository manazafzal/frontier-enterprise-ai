-- Proposed PostgreSQL/Supabase durable ledger, not applied to a live database.
begin;
create table public.ledgertrace_accounts (
 account_id text primary key check(account_id ~ '^[A-Za-z0-9_-]{1,80}$'),
 balance_cents bigint not null default 0 check(balance_cents between -9007199254740991 and 9007199254740991),
 seq bigint not null default 0 check(seq >= 0),
 head text not null default repeat('0',64) check(head ~ '^[0-9a-f]{64}$')
);
create table public.ledgertrace_events (
 account_id text not null references public.ledgertrace_accounts(account_id),
 event_id text not null check(event_id ~ '^[A-Za-z0-9_-]{1,80}$'),
 kind text not null check(kind in ('usage','adjustment')),
 quantity bigint not null check(quantity between 0 and 9007199254740991),
 unit_price_cents bigint not null check(unit_price_cents between 0 and 9007199254740991),
 delta_cents bigint not null check(delta_cents between -9007199254740991 and 9007199254740991),
 reference_id text not null,
 seq bigint not null check(seq > 0),
 previous_hash text not null check(previous_hash ~ '^[0-9a-f]{64}$'),
 event_hash text not null check(event_hash ~ '^[0-9a-f]{64}$'),
 balance_cents bigint not null check(balance_cents between -9007199254740991 and 9007199254740991),
 primary key(account_id,event_id),
 unique(account_id,seq),
 check((kind='usage' and quantity>0 and delta_cents::numeric=quantity::numeric * unit_price_cents::numeric and reference_id='')
       or (kind='adjustment' and quantity=0 and unit_price_cents=0 and delta_cents<>0 and reference_id ~ '^[A-Za-z0-9_-]{1,80}$'))
);
alter table public.ledgertrace_accounts enable row level security;
alter table public.ledgertrace_events enable row level security;
revoke all on public.ledgertrace_accounts,public.ledgertrace_events from public,anon,authenticated,service_role;
grant select on public.ledgertrace_accounts,public.ledgertrace_events to service_role;
-- No user receives table INSERT/UPDATE/DELETE privileges. Only this definer function appends.
-- The API server must derive p_account from trusted authenticated tenant identity.
create function public.ledgertrace_append(
 p_account text,p_event text,p_kind text,p_quantity bigint default 0,
 p_unit_price bigint default 0,p_delta bigint default 0,p_reference text default ''
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 a public.ledgertrace_accounts%rowtype;
 e public.ledgertrace_events%rowtype;
 value_delta numeric;
 new_balance numeric;
 new_hash text;
 payload text;
begin
 if p_account is null or p_account !~ '^[A-Za-z0-9_-]{1,80}$'
    or p_event is null or p_event !~ '^[A-Za-z0-9_-]{1,80}$'
    or p_kind is null or p_kind not in ('usage','adjustment')
    or p_quantity is null or p_unit_price is null or p_delta is null or p_reference is null
    or p_quantity not between 0 and 9007199254740991 or p_unit_price not between 0 and 9007199254740991
    or p_delta not between -9007199254740991 and 9007199254740991 then
   raise exception 'invalid event';
 end if;
 if p_kind='usage' then
  if p_quantity<=0 or p_reference<>'' or p_delta<>0 then raise exception 'invalid usage'; end if;
  value_delta:=p_quantity::numeric*p_unit_price::numeric;
 else
  if p_quantity<>0 or p_unit_price<>0 or p_delta=0 or p_reference !~ '^[A-Za-z0-9_-]{1,80}$' then raise exception 'invalid adjustment'; end if;
  value_delta:=p_delta;
 end if;
 if value_delta not between -9007199254740991 and 9007199254740991 then raise exception 'amount out of range'; end if;
 insert into public.ledgertrace_accounts(account_id) values(p_account) on conflict(account_id) do nothing;
 select * into strict a from public.ledgertrace_accounts where account_id=p_account for update;
 -- Serialization per account: no interleaving between duplicate lookup, hash head, insert and head update.
 select * into e from public.ledgertrace_events where account_id=p_account and event_id=p_event;
 if found then
   if e.kind<>p_kind or e.quantity<>p_quantity or e.unit_price_cents<>p_unit_price or e.delta_cents<>value_delta or e.reference_id<>p_reference then
      raise exception 'event ID conflict';
   end if;
   return jsonb_build_object('status','DUPLICATE','event',to_jsonb(e));
 end if;
 if p_kind='adjustment' and not exists(select 1 from public.ledgertrace_events where account_id=p_account and event_id=p_reference and kind='usage') then
  raise exception 'reference must be existing usage in same account';
 end if;
 new_balance:=a.balance_cents::numeric+value_delta;
 if new_balance not between -9007199254740991 and 9007199254740991 then raise exception 'balance out of range'; end if;
 payload:=concat_ws('|',p_account,p_event,p_kind,p_quantity,p_unit_price,value_delta,p_reference);
 new_hash:=encode(sha256(convert_to(concat_ws('|','ledgertrace-v1',a.head,a.seq+1,payload,new_balance),'UTF8')),'hex');
 insert into public.ledgertrace_events(account_id,event_id,kind,quantity,unit_price_cents,delta_cents,reference_id,seq,previous_hash,event_hash,balance_cents)
 values(p_account,p_event,p_kind,p_quantity,p_unit_price,value_delta::bigint,p_reference,a.seq+1,a.head,new_hash,new_balance::bigint)
 returning * into e;
 update public.ledgertrace_accounts set balance_cents=new_balance::bigint,seq=e.seq,head=new_hash where account_id=p_account;
 return jsonb_build_object('status','ACCEPTED','event',to_jsonb(e));
end; $$;
revoke all on function public.ledgertrace_append(text,text,text,bigint,bigint,bigint,text) from public,anon,authenticated,service_role;
grant execute on function public.ledgertrace_append(text,text,text,bigint,bigint,bigint,text) to service_role;
commit;
