-- TableFlow schema. Run with `npm run db:migrate` (needs a password for the app role).
-- Everything lives in schema "tableflow", which Supabase's public Data API does not expose.
create schema tableflow;
set local search_path = tableflow, public;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'tableflow_app') then create role tableflow_app login noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'tableflow_staff') then create role tableflow_staff nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'tableflow_guest') then create role tableflow_guest nologin; end if;
end $$;
grant tableflow_staff, tableflow_guest to tableflow_app;

create table restaurants (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 100),
  slug text not null unique,
  currency text not null default 'PKR',
  language text not null default 'en',
  timezone text not null default 'Asia/Karachi',
  tax_bps int not null default 0 check (tax_bps between 0 and 5000),
  accepting_orders boolean not null default true,
  whatsapp_to text check (whatsapp_to ~ '^[0-9]{8,15}$'),
  next_order_number int not null default 1001,
  created_at timestamptz not null default now()
);

create table users (
  id uuid primary key references auth.users(id) on delete cascade,
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  role text not null default 'owner' check (role in ('owner','manager','staff')),
  full_name text not null default '',
  created_at timestamptz not null default now()
);

create table subscriptions (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null unique references restaurants(id) on delete cascade,
  plan text not null default 'trial',
  status text not null default 'trialing' check (status in ('trialing','active','past_due','canceled')),
  current_period_end timestamptz not null default now() + interval '30 days',
  created_at timestamptz not null default now()
);

create table dining_tables (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  label text not null check (length(label) between 1 and 30),
  qr_token text not null unique default replace(gen_random_uuid()::text,'-',''),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (restaurant_id, label),
  unique (restaurant_id, id)
);

create table categories (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  sort_order int not null default 0,
  unique (restaurant_id, name),
  unique (restaurant_id, id)
);

-- Uploaded food photos. Ids are random; the bytes are public (they appear on the menu).
create table menu_images (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  content_type text not null check (content_type in ('image/jpeg','image/png','image/webp')),
  bytes bytea not null check (octet_length(bytes) <= 600000),
  created_at timestamptz not null default now()
);

create table menu_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  category_id uuid not null,
  name text not null check (length(name) between 1 and 100),
  description text not null default '' check (length(description) <= 300),
  price_minor int not null check (price_minor between 0 and 100000000), -- paisa
  image_url text,
  available boolean not null default true,
  archived boolean not null default false,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  unique (restaurant_id, id),
  foreign key (restaurant_id, category_id) references categories (restaurant_id, id)
);

create table orders (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  table_id uuid not null,
  table_label text not null,
  order_number int not null,
  public_token text not null unique default replace(gen_random_uuid()::text,'-',''),
  client_request_id uuid not null,
  status text not null default 'pending' check (status in ('pending','accepted','preparing','ready','served','rejected')),
  currency text not null,
  subtotal_minor bigint not null,
  tax_minor bigint not null,
  total_minor bigint not null,
  note text not null default '',
  whatsapp_status text not null default 'not_configured',
  whatsapp_message_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, id),
  unique (restaurant_id, order_number),
  unique (restaurant_id, client_request_id),
  foreign key (restaurant_id, table_id) references dining_tables (restaurant_id, id)
);
create index on orders (restaurant_id, created_at desc);

create table order_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  order_id uuid not null,
  menu_item_id uuid not null,
  item_name text not null,          -- snapshot
  unit_price_minor int not null,    -- snapshot
  quantity int not null check (quantity between 1 and 50),
  note text not null default '' check (length(note) <= 200),
  line_total_minor bigint not null,
  foreign key (restaurant_id, order_id) references orders (restaurant_id, id) on delete cascade,
  foreign key (restaurant_id, menu_item_id) references menu_items (restaurant_id, id)
);
create index on order_items (order_id);

-- ---------- Identity helpers ----------
create function current_restaurant_id() returns uuid
language sql stable security definer set search_path = tableflow as
$$ select restaurant_id from users where id = nullif(current_setting('tableflow.user_id', true),'')::uuid $$;

create function current_user_role() returns text
language sql stable security definer set search_path = tableflow as
$$ select role from users where id = nullif(current_setting('tableflow.user_id', true),'')::uuid $$;

-- ---------- Status machine ----------
create function guard_order_status() returns trigger language plpgsql set search_path = tableflow as $$
begin
  if new.status is distinct from old.status then
    if not ((old.status='pending' and new.status in ('accepted','rejected'))
         or (old.status='accepted' and new.status='preparing')
         or (old.status='preparing' and new.status='ready')
         or (old.status='ready' and new.status='served')) then
      raise exception 'TF_BAD_TRANSITION';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger orders_status before update on orders for each row execute function guard_order_status();

-- ---------- Guest functions (the only things a guest can do) ----------
create function guest_menu(p_token text) returns jsonb
language sql stable security definer set search_path = tableflow as $$
  select jsonb_build_object(
    'restaurant', jsonb_build_object('name',r.name,'currency',r.currency,'language',r.language,'taxBps',r.tax_bps,
       'acceptingOrders', r.accepting_orders and s.status in ('trialing','active') and s.current_period_end > now()),
    'table', jsonb_build_object('label', t.label),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'items',
        (select jsonb_agg(jsonb_build_object('id',m.id,'name',m.name,'description',m.description,'priceMinor',m.price_minor,'imageUrl',m.image_url,'available',m.available) order by m.sort_order, m.name)
           from menu_items m where m.category_id=c.id and not m.archived)) order by c.sort_order, c.name)
      from categories c where c.restaurant_id=r.id and exists (select 1 from menu_items m where m.category_id=c.id and not m.archived)), '[]'::jsonb))
  from dining_tables t join restaurants r on r.id=t.restaurant_id join subscriptions s on s.restaurant_id=r.id
  where t.qr_token=p_token and t.active
$$;

-- Prices, names, tax and totals are all taken from the database, never from the caller.
create function place_order(p_token text, p_request_id uuid, p_items jsonb, p_note text, p_expected_total bigint)
returns jsonb language plpgsql security definer set search_path = tableflow as $$
declare
  t dining_tables; r restaurants; o orders; m menu_items;
  line jsonb; v_qty int; v_note text; v_sub bigint := 0; v_tax bigint; v_num int;
  v_lines jsonb := '[]';
begin
  select * into t from dining_tables where qr_token=p_token and active;
  if not found then raise exception 'TF_TABLE_NOT_FOUND'; end if;
  -- Row lock serialises orders per restaurant: safe numbering, idempotency and flood limit.
  select * into r from restaurants where id=t.restaurant_id for update;

  select * into o from orders where restaurant_id=r.id and client_request_id=p_request_id;
  if found then
    if o.table_id <> t.id then raise exception 'TF_BAD_REQUEST'; end if;
    return jsonb_build_object('publicToken',o.public_token,'orderNumber',o.order_number,'totalMinor',o.total_minor,'duplicate',true);
  end if;

  if not r.accepting_orders or not exists (select 1 from subscriptions where restaurant_id=r.id and status in ('trialing','active') and current_period_end > now())
    then raise exception 'TF_CLOSED'; end if;
  if (select count(*) from orders where table_id=t.id and created_at > now() - interval '10 minutes') >= 10
    then raise exception 'TF_TOO_MANY'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 50
    then raise exception 'TF_BAD_REQUEST'; end if;
  if length(coalesce(p_note,'')) > 300 then raise exception 'TF_BAD_REQUEST'; end if;

  for line in select * from jsonb_array_elements(p_items) loop
    v_qty := (line->>'quantity')::int;
    v_note := btrim(coalesce(line->>'note',''));
    if v_qty is null or v_qty not between 1 and 50 or length(v_note) > 200 then raise exception 'TF_BAD_REQUEST'; end if;
    select * into m from menu_items where id=(line->>'itemId')::uuid and restaurant_id=r.id and available and not archived;
    if not found then raise exception 'TF_ITEM_UNAVAILABLE'; end if;
    v_sub := v_sub + m.price_minor::bigint * v_qty;
    v_lines := v_lines || jsonb_build_object('id',m.id,'name',m.name,'price',m.price_minor,'qty',v_qty,'note',v_note);
  end loop;

  v_tax := round(v_sub * r.tax_bps / 10000.0);
  if p_expected_total is distinct from v_sub + v_tax then raise exception 'TF_PRICE_CHANGED'; end if;

  update restaurants set next_order_number = next_order_number + 1 where id=r.id returning next_order_number - 1 into v_num;
  insert into orders (restaurant_id,table_id,table_label,order_number,client_request_id,currency,subtotal_minor,tax_minor,total_minor,note)
    values (r.id,t.id,t.label,v_num,p_request_id,r.currency,v_sub,v_tax,v_sub+v_tax,btrim(coalesce(p_note,''))) returning * into o;
  insert into order_items (restaurant_id,order_id,menu_item_id,item_name,unit_price_minor,quantity,note,line_total_minor)
    select r.id, o.id, (x->>'id')::uuid, x->>'name', (x->>'price')::int, (x->>'qty')::int, x->>'note', (x->>'price')::bigint*(x->>'qty')::int
    from jsonb_array_elements(v_lines) x;
  return jsonb_build_object('publicToken',o.public_token,'orderNumber',o.order_number,'totalMinor',o.total_minor,'duplicate',false,'orderId',o.id);
end $$;

create function guest_order(p_public_token text) returns jsonb
language sql stable security definer set search_path = tableflow as $$
  select jsonb_build_object('orderNumber',o.order_number,'status',o.status,'tableLabel',o.table_label,'restaurant',r.name,
    'currency',o.currency,'subtotalMinor',o.subtotal_minor,'taxMinor',o.tax_minor,'totalMinor',o.total_minor,'note',o.note,'createdAt',o.created_at,
    'menuToken',t.qr_token,
    'items',(select jsonb_agg(jsonb_build_object('name',i.item_name,'quantity',i.quantity,'unitPriceMinor',i.unit_price_minor,'lineTotalMinor',i.line_total_minor,'note',i.note) order by i.item_name) from order_items i where i.order_id=o.id))
  from orders o join restaurants r on r.id=o.restaurant_id join dining_tables t on t.id=o.table_id
  where o.public_token=p_public_token
$$;

create function public_image(p_id uuid) returns table (content_type text, bytes bytea)
language sql stable security definer set search_path = tableflow as
$$ select content_type, bytes from menu_images where id=p_id $$;

-- Server-only: record what Meta told us about a WhatsApp notification.
create function set_whatsapp_status(p_order uuid, p_status text, p_message_id text) returns void
language sql security definer set search_path = tableflow as
$$ update orders set whatsapp_status=p_status, whatsapp_message_id=coalesce(p_message_id, whatsapp_message_id) where id=p_order $$;
create function whatsapp_delivery_update(p_message_id text, p_status text) returns void
language sql security definer set search_path = tableflow as
$$ update orders set whatsapp_status=p_status where whatsapp_message_id=p_message_id and p_status in ('sent','delivered','read','failed') $$;
create function whatsapp_payload(p_order uuid) returns jsonb
language sql stable security definer set search_path = tableflow as
$$ select jsonb_build_object('to',r.whatsapp_to,'orderNumber',o.order_number,'table',o.table_label,'total',o.total_minor,'currency',o.currency)
   from orders o join restaurants r on r.id=o.restaurant_id where o.id=p_order $$;

-- ---------- Privileges and row level security ----------
revoke all on all functions in schema tableflow from public;
grant usage on schema tableflow to tableflow_app, tableflow_staff, tableflow_guest;
grant execute on function guest_menu(text), place_order(text,uuid,jsonb,text,bigint), guest_order(text), public_image(uuid) to tableflow_guest;
grant execute on function set_whatsapp_status(uuid,text,text), whatsapp_delivery_update(text,text), whatsapp_payload(uuid) to tableflow_app;
grant execute on function current_restaurant_id(), current_user_role() to tableflow_staff;

grant select on restaurants, users, subscriptions, dining_tables, categories, menu_items, menu_images, orders, order_items to tableflow_staff;
grant update (name, tax_bps, accepting_orders, whatsapp_to) on restaurants to tableflow_staff;
grant insert, update, delete on categories to tableflow_staff;
grant insert, update on dining_tables, menu_items to tableflow_staff;
grant insert on menu_images to tableflow_staff;
grant update (status) on orders to tableflow_staff;  -- money and snapshots are immutable

alter table restaurants enable row level security;
alter table users enable row level security;
alter table subscriptions enable row level security;
alter table dining_tables enable row level security;
alter table categories enable row level security;
alter table menu_items enable row level security;
alter table menu_images enable row level security;
alter table orders enable row level security;
alter table order_items enable row level security;

create policy r_read on restaurants for select to tableflow_staff using (id = current_restaurant_id());
create policy r_write on restaurants for update to tableflow_staff using (id = current_restaurant_id() and current_user_role() in ('owner','manager')) with check (id = current_restaurant_id());
create policy u_read on users for select to tableflow_staff using (restaurant_id = current_restaurant_id());
create policy s_read on subscriptions for select to tableflow_staff using (restaurant_id = current_restaurant_id());
create policy o_read on orders for select to tableflow_staff using (restaurant_id = current_restaurant_id());
create policy o_write on orders for update to tableflow_staff using (restaurant_id = current_restaurant_id()) with check (restaurant_id = current_restaurant_id());
create policy oi_read on order_items for select to tableflow_staff using (restaurant_id = current_restaurant_id());

do $$ declare tbl text; begin
  foreach tbl in array array['dining_tables','categories','menu_items','menu_images'] loop
    execute format('create policy read_own on tableflow.%I for select to tableflow_staff using (restaurant_id = tableflow.current_restaurant_id())', tbl);
    execute format('create policy manage_own on tableflow.%I for all to tableflow_staff using (restaurant_id = tableflow.current_restaurant_id() and tableflow.current_user_role() in (''owner'',''manager'')) with check (restaurant_id = tableflow.current_restaurant_id() and tableflow.current_user_role() in (''owner'',''manager''))', tbl);
  end loop;
end $$;
