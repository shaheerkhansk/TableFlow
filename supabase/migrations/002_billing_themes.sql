set local search_path = tableflow, public;

alter table restaurants
  add column theme text not null default 'classic' check (theme in ('classic','dark','cafe')),
  add column brand_color text not null default '#0071e3' check (brand_color ~ '^#[0-9a-fA-F]{6}$'),
  add column logo_url text,
  add column cover_url text,
  add column address text not null default '' check (length(address) <= 200),
  add column phone text not null default '' check (length(phone) <= 30),
  add column service_charge_bps int not null default 0 check (service_charge_bps between 0 and 3000),
  add column next_bill_number int not null default 5001;

create table bills (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  table_id uuid not null,
  table_label text not null,
  bill_number int not null,
  currency text not null,
  subtotal_minor bigint not null,
  discount_minor bigint not null,
  service_minor bigint not null,
  tax_minor bigint not null,
  total_minor bigint not null,
  payment_method text not null check (payment_method in ('cash','card','online')),
  paid_at timestamptz not null default now(),
  voided_at timestamptz,
  items jsonb not null,  -- snapshot printed on the receipt
  unique (restaurant_id, id),
  unique (restaurant_id, bill_number),
  foreign key (restaurant_id, table_id) references dining_tables (restaurant_id, id)
);
create index on bills (restaurant_id, paid_at desc);
alter table orders add column bill_id uuid;
alter table orders add foreign key (restaurant_id, bill_id) references bills (restaurant_id, id);

alter table bills enable row level security;
create policy b_read on bills for select to tableflow_staff using (restaurant_id = current_restaurant_id());
grant select on bills to tableflow_staff;
grant update (theme, brand_color, logo_url, cover_url, address, phone, service_charge_bps) on restaurants to tableflow_staff;

-- Everything still owed by one table. Amounts come only from stored order snapshots.
create function open_bill(p_table uuid, p_discount bigint) returns jsonb
language plpgsql stable security definer set search_path = tableflow as $$
declare
  rid uuid := current_restaurant_id(); r restaurants; t dining_tables;
  v_sub bigint; v_tax bigint; v_disc bigint := coalesce(p_discount,0); v_service bigint; v_orders jsonb; v_items jsonb;
begin
  select * into t from dining_tables where id=p_table and restaurant_id=rid;
  if not found then raise exception 'TF_TABLE_MISSING'; end if;
  select * into r from restaurants where id=rid;
  select coalesce(sum(subtotal_minor),0), coalesce(sum(tax_minor),0),
         coalesce(jsonb_agg(jsonb_build_object('id',id,'orderNumber',order_number,'status',status,'createdAt',created_at) order by created_at),'[]')
    into v_sub, v_tax, v_orders
    from orders where restaurant_id=rid and table_id=p_table and bill_id is null and status in ('accepted','preparing','ready','served');
  if v_disc < 0 or v_disc > v_sub then raise exception 'TF_BAD_DISCOUNT'; end if;
  if v_disc > 0 and current_user_role() = 'staff' then raise exception 'TF_DISCOUNT_ROLE'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('name',name,'quantity',q,'unitPriceMinor',price,'lineTotalMinor',amount) order by name, price),'[]') into v_items
    from (select i.item_name name, i.unit_price_minor price, sum(i.quantity) q, sum(i.line_total_minor) amount
          from order_items i join orders o on o.id=i.order_id
          where o.restaurant_id=rid and o.table_id=p_table and o.bill_id is null and o.status in ('accepted','preparing','ready','served')
          group by 1,2) x;
  v_service := round((v_sub - v_disc) * r.service_charge_bps / 10000.0);
  if v_sub > 0 then v_tax := round(v_tax * (v_sub - v_disc)::numeric / v_sub); end if;
  return jsonb_build_object('tableId',t.id,'tableLabel',t.label,'currency',r.currency,'orders',v_orders,'items',v_items,
    'pending',(select count(*) from orders where restaurant_id=rid and table_id=p_table and status='pending'),
    'subtotalMinor',v_sub,'discountMinor',v_disc,'serviceMinor',v_service,'taxMinor',v_tax,'totalMinor',v_sub - v_disc + v_service + v_tax);
end $$;

create function pay_bill(p_table uuid, p_discount bigint, p_method text, p_expected_total bigint) returns uuid
language plpgsql security definer set search_path = tableflow as $$
declare rid uuid := current_restaurant_id(); b jsonb; v_num int; v_id uuid;
begin
  if rid is null then raise exception 'TF_TABLE_MISSING'; end if;
  perform 1 from restaurants where id=rid for update;  -- same lock as place_order
  b := open_bill(p_table, p_discount);
  if jsonb_array_length(b->'orders') = 0 then raise exception 'TF_NOTHING_TO_BILL'; end if;
  if (b->>'pending')::int > 0 then raise exception 'TF_PENDING_ORDERS'; end if;
  if p_expected_total is distinct from (b->>'totalMinor')::bigint then raise exception 'TF_BILL_CHANGED'; end if;
  update restaurants set next_bill_number = next_bill_number + 1 where id=rid returning next_bill_number - 1 into v_num;
  insert into bills (restaurant_id,table_id,table_label,bill_number,currency,subtotal_minor,discount_minor,service_minor,tax_minor,total_minor,payment_method,items)
    values (rid,p_table,b->>'tableLabel',v_num,b->>'currency',(b->>'subtotalMinor')::bigint,(b->>'discountMinor')::bigint,
            (b->>'serviceMinor')::bigint,(b->>'taxMinor')::bigint,(b->>'totalMinor')::bigint,p_method,b->'items')
    returning id into v_id;
  update orders set bill_id=v_id where restaurant_id=rid and id in (select (x->>'id')::uuid from jsonb_array_elements(b->'orders') x);
  return v_id;
end $$;

-- Mistakes are voided, never deleted; the orders become billable again.
create function void_bill(p_bill uuid) returns void
language plpgsql security definer set search_path = tableflow as $$
declare rid uuid := current_restaurant_id();
begin
  if current_user_role() is distinct from 'owner' and current_user_role() is distinct from 'manager' then raise exception 'TF_DISCOUNT_ROLE'; end if;
  update bills set voided_at=now() where id=p_bill and restaurant_id=rid and voided_at is null;
  if not found then raise exception 'TF_BILL_MISSING'; end if;
  update orders set bill_id=null where restaurant_id=rid and bill_id=p_bill;
end $$;

revoke all on function open_bill(uuid,bigint), pay_bill(uuid,bigint,text,bigint), void_bill(uuid) from public;
grant execute on function open_bill(uuid,bigint), pay_bill(uuid,bigint,text,bigint), void_bill(uuid) to tableflow_staff;

create or replace function guest_menu(p_token text) returns jsonb
language sql stable security definer set search_path = tableflow as $$
  select jsonb_build_object(
    'restaurant', jsonb_build_object('name',r.name,'currency',r.currency,'language',r.language,'taxBps',r.tax_bps,
       'serviceBps',r.service_charge_bps,'theme',r.theme,'brandColor',r.brand_color,'logoUrl',r.logo_url,'coverUrl',r.cover_url,
       'acceptingOrders', r.accepting_orders and s.status in ('trialing','active') and s.current_period_end > now()),
    'table', jsonb_build_object('label', t.label),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'items',
        (select jsonb_agg(jsonb_build_object('id',m.id,'name',m.name,'description',m.description,'priceMinor',m.price_minor,'imageUrl',m.image_url,'available',m.available) order by m.sort_order, m.name)
           from menu_items m where m.category_id=c.id and not m.archived)) order by c.sort_order, c.name)
      from categories c where c.restaurant_id=r.id and exists (select 1 from menu_items m where m.category_id=c.id and not m.archived)), '[]'::jsonb))
  from dining_tables t join restaurants r on r.id=t.restaurant_id join subscriptions s on s.restaurant_id=r.id
  where t.qr_token=p_token and t.active
$$;

create or replace function guest_order(p_public_token text) returns jsonb
language sql stable security definer set search_path = tableflow as $$
  select jsonb_build_object('orderNumber',o.order_number,'status',o.status,'tableLabel',o.table_label,'restaurant',r.name,
    'theme',r.theme,'brandColor',r.brand_color,'paid',o.bill_id is not null,
    'currency',o.currency,'subtotalMinor',o.subtotal_minor,'taxMinor',o.tax_minor,'totalMinor',o.total_minor,'note',o.note,'createdAt',o.created_at,
    'menuToken',t.qr_token,
    'items',(select jsonb_agg(jsonb_build_object('name',i.item_name,'quantity',i.quantity,'unitPriceMinor',i.unit_price_minor,'lineTotalMinor',i.line_total_minor,'note',i.note) order by i.item_name) from order_items i where i.order_id=o.id))
  from orders o join restaurants r on r.id=o.restaurant_id join dining_tables t on t.id=o.table_id
  where o.public_token=p_public_token
$$;
