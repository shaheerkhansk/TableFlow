set local search_path = tableflow, public;

-- Only the platform owner adds or removes tables. Restaurants can still rename, switch off and re-code them.
alter table dining_tables add column removed boolean not null default false;
alter table dining_tables add constraint removed_table_is_off check (not (removed and active));
revoke insert, update on dining_tables from tableflow_staff;
grant update (label, active, qr_token) on dining_tables to tableflow_staff;

-- First 6 tables are free, then Rs 800 per table per month.
create function table_fee_minor(p_tables bigint) returns bigint
language sql immutable as $$ select greatest(p_tables - 6, 0) * 80000 $$;

create or replace function platform_overview() returns jsonb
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
        'tables', (select count(*) from dining_tables t where t.restaurant_id = r.id and not t.removed),
        'tableFeeMinor', table_fee_minor((select count(*) from dining_tables t where t.restaurant_id = r.id and not t.removed)),
        'orders30d', (select count(*) from orders o where o.restaurant_id = r.id and o.created_at > now() - interval '30 days'),
        'payments', coalesce((select jsonb_agg(to_jsonb(p)) from (select months, amount_minor, method, note, paid_at from subscription_payments p
              where p.restaurant_id = r.id order by paid_at desc limit 5) p), '[]'::jsonb)
      ) order by r.created_at) from restaurants r join subscriptions s on s.restaurant_id = r.id), '[]'::jsonb));
end $$;

create function platform_set_tables(p_restaurant uuid, p_count int) returns void
language plpgsql security definer set search_path = tableflow as $$
declare v_now int; v_ids uuid[]; v_n int := 0;
begin
  perform require_platform_admin();
  if p_count is null or p_count < 0 or p_count > 100 then raise exception 'TF_BAD_REQUEST'; end if;
  perform 1 from subscriptions where restaurant_id = p_restaurant for update;
  if not found then raise exception 'TF_RESTAURANT_MISSING'; end if;
  select count(*) into v_now from dining_tables where restaurant_id = p_restaurant and not removed;
  if p_count > v_now then
    -- bring back removed tables first, so their printed QR codes work again
    update dining_tables set removed = false, active = true where id in (
      select id from dining_tables where restaurant_id = p_restaurant and removed order by length(label), label limit p_count - v_now);
    select count(*) into v_now from dining_tables where restaurant_id = p_restaurant and not removed;
    while v_now < p_count loop
      v_n := v_n + 1;
      insert into dining_tables (restaurant_id, label) values (p_restaurant, 'Table ' || v_n) on conflict (restaurant_id, label) do nothing;
      if found then v_now := v_now + 1; end if;
    end loop;
  elsif p_count < v_now then
    select array_agg(id) into v_ids from (
      select t.id from dining_tables t where t.restaurant_id = p_restaurant and not t.removed
        and not exists (select 1 from orders o where o.table_id = t.id and o.bill_id is null and o.status <> 'rejected')
      order by t.created_at desc, length(t.label) desc, t.label desc limit v_now - p_count) x;
    if coalesce(array_length(v_ids, 1), 0) < v_now - p_count then raise exception 'TF_TABLE_BUSY'; end if;
    update dining_tables set removed = true, active = false where id = any(v_ids);
  end if;
end $$;

revoke all on function table_fee_minor(bigint), platform_set_tables(uuid,int) from public;
grant execute on function table_fee_minor(bigint) to tableflow_staff;
grant execute on function platform_set_tables(uuid,int) to tableflow_staff;
