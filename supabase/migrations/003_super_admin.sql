set local search_path = tableflow, public;

-- The people who run the whole platform. Rows are added only by the database owner.
create table platform_admins (user_id uuid primary key references auth.users(id) on delete cascade);
alter table platform_admins enable row level security;

alter table subscriptions
  add column monthly_fee_minor bigint not null default 0 check (monthly_fee_minor between 0 and 100000000),
  add column on_hold boolean not null default false,
  add column hold_reason text not null default '' check (length(hold_reason) <= 200);

create table subscription_payments (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  months int not null check (months between 1 and 24),
  amount_minor bigint not null check (amount_minor between 0 and 1000000000),
  method text not null check (method in ('cash','bank','online')),
  note text not null default '' check (length(note) <= 200),
  paid_until timestamptz not null,
  recorded_by uuid not null,
  paid_at timestamptz not null default now()
);
create index on subscription_payments (restaurant_id, paid_at desc);
alter table subscription_payments enable row level security;

-- 'ok' = paid, 'due' = up to 5 days late (still works, with a warning), 'hold' = stopped.
create function restaurant_access(p_restaurant uuid) returns text
language sql stable security definer set search_path = tableflow as $$
  select case
    when s.on_hold or s.status = 'canceled' or s.current_period_end + interval '5 days' < now() then 'hold'
    when s.current_period_end < now() or s.status = 'past_due' then 'due'
    else 'ok' end
  from subscriptions s where s.restaurant_id = p_restaurant
$$;

-- A held restaurant has no "current restaurant", so row level security shuts off all of its data.
create or replace function current_restaurant_id() returns uuid
language sql stable security definer set search_path = tableflow as $$
  select restaurant_id from users
  where id = nullif(current_setting('tableflow.user_id', true),'')::uuid and restaurant_access(restaurant_id) <> 'hold'
$$;

create function is_platform_admin() returns boolean
language sql stable security definer set search_path = tableflow as $$
  select exists (select 1 from platform_admins where user_id = nullif(current_setting('tableflow.user_id', true),'')::uuid)
$$;

create function my_account() returns jsonb
language sql stable security definer set search_path = tableflow as $$
  select jsonb_build_object('platformAdmin', is_platform_admin(), 'restaurant', (
    select jsonb_build_object('name', r.name, 'role', u.role, 'access', restaurant_access(r.id),
      'paidUntil', s.current_period_end, 'holdReason', s.hold_reason, 'monthlyFeeMinor', s.monthly_fee_minor)
    from users u join restaurants r on r.id = u.restaurant_id join subscriptions s on s.restaurant_id = r.id
    where u.id = nullif(current_setting('tableflow.user_id', true),'')::uuid))
$$;

create function require_platform_admin() returns void
language plpgsql stable security definer set search_path = tableflow as
$$ begin if not is_platform_admin() then raise exception 'TF_NOT_ADMIN'; end if; end $$;

create function platform_overview() returns jsonb
language plpgsql stable security definer set search_path = tableflow as $$
begin
  perform require_platform_admin();
  return jsonb_build_object(
    'receivedThisMonthMinor', (select coalesce(sum(amount_minor),0) from subscription_payments
        where date_trunc('month', paid_at at time zone 'Asia/Karachi') = date_trunc('month', now() at time zone 'Asia/Karachi')),
    'restaurants', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'name', r.name, 'access', restaurant_access(r.id), 'onHold', s.on_hold, 'holdReason', s.hold_reason,
        'paidUntil', s.current_period_end, 'monthlyFeeMinor', s.monthly_fee_minor,
        'owner', (select a.email from users u join auth.users a on a.id = u.id where u.restaurant_id = r.id and u.role = 'owner' order by u.created_at limit 1),
        'tables', (select count(*) from dining_tables t where t.restaurant_id = r.id),
        'orders30d', (select count(*) from orders o where o.restaurant_id = r.id and o.created_at > now() - interval '30 days'),
        'payments', coalesce((select jsonb_agg(to_jsonb(p)) from (select months, amount_minor, method, note, paid_at from subscription_payments p
              where p.restaurant_id = r.id order by paid_at desc limit 5) p), '[]'::jsonb)
      ) order by r.created_at) from restaurants r join subscriptions s on s.restaurant_id = r.id), '[]'::jsonb));
end $$;

create function platform_set_hold(p_restaurant uuid, p_hold boolean, p_reason text) returns void
language plpgsql security definer set search_path = tableflow as $$
begin
  perform require_platform_admin();
  update subscriptions set on_hold = p_hold, hold_reason = case when p_hold then coalesce(p_reason,'') else '' end where restaurant_id = p_restaurant;
  if not found then raise exception 'TF_RESTAURANT_MISSING'; end if;
end $$;

create function platform_set_billing(p_restaurant uuid, p_fee bigint, p_paid_until date) returns void
language plpgsql security definer set search_path = tableflow as $$
begin
  perform require_platform_admin();
  update subscriptions set monthly_fee_minor = p_fee,
    current_period_end = case when p_paid_until is null then current_period_end
      else ((p_paid_until + 1)::timestamp at time zone 'Asia/Karachi') - interval '1 second' end,
    status = case when p_paid_until is null then status else 'active' end
  where restaurant_id = p_restaurant;
  if not found then raise exception 'TF_RESTAURANT_MISSING'; end if;
end $$;

-- Extends the paid period and releases any hold. A restaurant that was already stopped starts afresh from today.
create function platform_record_payment(p_restaurant uuid, p_months int, p_amount bigint, p_method text, p_note text) returns void
language plpgsql security definer set search_path = tableflow as $$
declare v_end timestamptz;
begin
  perform require_platform_admin();
  select current_period_end into v_end from subscriptions where restaurant_id = p_restaurant for update;
  if not found then raise exception 'TF_RESTAURANT_MISSING'; end if;
  if v_end + interval '5 days' < now() then v_end := now(); end if;
  v_end := v_end + make_interval(months => p_months);
  update subscriptions set current_period_end = v_end, status = 'active', plan = 'monthly', on_hold = false, hold_reason = '' where restaurant_id = p_restaurant;
  insert into subscription_payments (restaurant_id, months, amount_minor, method, note, paid_until, recorded_by)
    values (p_restaurant, p_months, p_amount, p_method, coalesce(p_note,''), v_end, current_setting('tableflow.user_id')::uuid);
end $$;

-- Creates a restaurant for a login that already exists and has a confirmed email.
create function platform_create_restaurant(p_name text, p_email text, p_tables int, p_fee bigint) returns uuid
language plpgsql security definer set search_path = tableflow as $$
declare v_user uuid; v_id uuid; v_slug text;
begin
  perform require_platform_admin();
  select id into v_user from auth.users where lower(email) = lower(p_email) and email_confirmed_at is not null;
  if not found then raise exception 'TF_NO_LOGIN'; end if;
  if exists (select 1 from users where id = v_user) then raise exception 'TF_HAS_RESTAURANT'; end if;
  v_slug := coalesce(nullif(trim(both '-' from regexp_replace(lower(p_name), '[^a-z0-9]+', '-', 'g')), ''), 'restaurant');
  if exists (select 1 from restaurants where slug = v_slug) then v_slug := v_slug || '-' || substr(gen_random_uuid()::text, 1, 6); end if;
  insert into restaurants (name, slug) values (p_name, v_slug) returning id into v_id;
  insert into users (id, restaurant_id, role) values (v_user, v_id, 'owner');
  insert into subscriptions (restaurant_id, monthly_fee_minor) values (v_id, p_fee);  -- 30 day trial
  insert into dining_tables (restaurant_id, label) select v_id, 'Table ' || n from generate_series(1, p_tables) n;
  return v_id;
end $$;

create or replace function guest_menu(p_token text) returns jsonb
language sql stable security definer set search_path = tableflow as $$
  select jsonb_build_object(
    'restaurant', jsonb_build_object('name',r.name,'currency',r.currency,'language',r.language,'taxBps',r.tax_bps,
       'serviceBps',r.service_charge_bps,'theme',r.theme,'brandColor',r.brand_color,'logoUrl',r.logo_url,'coverUrl',r.cover_url,
       'acceptingOrders', r.accepting_orders and restaurant_access(r.id) <> 'hold'),
    'table', jsonb_build_object('label', t.label),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'items',
        (select jsonb_agg(jsonb_build_object('id',m.id,'name',m.name,'description',m.description,'priceMinor',m.price_minor,'imageUrl',m.image_url,'available',m.available) order by m.sort_order, m.name)
           from menu_items m where m.category_id=c.id and not m.archived)) order by c.sort_order, c.name)
      from categories c where c.restaurant_id=r.id and exists (select 1 from menu_items m where m.category_id=c.id and not m.archived)), '[]'::jsonb))
  from dining_tables t join restaurants r on r.id=t.restaurant_id
  where t.qr_token=p_token and t.active
$$;

-- place_order: only the "is this restaurant open" test changes.
do $$ declare src text; begin
  src := pg_get_functiondef('tableflow.place_order(text,uuid,jsonb,text,bigint)'::regprocedure);
  src := replace(src, 'not exists (select 1 from subscriptions where restaurant_id=r.id and status in (''trialing'',''active'') and current_period_end > now())', 'restaurant_access(r.id) = ''hold''');
  if position('restaurant_access' in src) = 0 then raise exception 'place_order was not updated'; end if;
  execute src;
end $$;

revoke all on function restaurant_access(uuid), is_platform_admin(), my_account(), require_platform_admin(), platform_overview(),
  platform_set_hold(uuid,boolean,text), platform_set_billing(uuid,bigint,date), platform_record_payment(uuid,int,bigint,text,text),
  platform_create_restaurant(text,text,int,bigint) from public;
grant execute on function my_account(), platform_overview(), platform_set_hold(uuid,boolean,text), platform_set_billing(uuid,bigint,date),
  platform_record_payment(uuid,int,bigint,text,text), platform_create_restaurant(text,text,int,bigint) to tableflow_staff;
