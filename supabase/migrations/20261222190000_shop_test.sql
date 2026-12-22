-- YuVi: магазини інфлюенсерів, перша робоча версія для test.yuvi.life.
-- Окремі таблиці з префіксом shop_, Studio не зачіпають. Гроші в цілих гривнях.
-- Оплата поки тестова: замовлення отримує статус test_paid, гроші не рухаються.
-- Доступ: власник керує всім через таблиці (RLS), решта ролей і покупці працюють
-- лише через функції нижче, щоб кожен бачив тільки свої поля
-- (інфлюенсер не бачить ціни постачальника й частки YuVi, постачальник не бачить винагороди).

-- gen_random_uuid() вбудована в Postgres 13+, розширення не потрібне.

-- ---------- таблиці ----------
create table if not exists public.shop_members (
  email text primary key check (email = lower(email) and email like '%@%'),
  role text not null check (role in ('owner','influencer','supplier','manager')),
  ref_id uuid,
  note text,
  invited_at timestamptz not null default now()
);

create table if not exists public.shop_suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  fop_name text not null,
  phone text,
  created_at timestamptz not null default now()
);

create table if not exists public.shop_products (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.shop_suppliers(id),
  name text not null check (length(name) between 2 and 120),
  description text not null default '',
  category text not null default 'інше',
  photo_url text,
  supplier_price integer not null check (supplier_price > 0), -- разом із доставкою
  stock integer not null default 0 check (stock >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.shop_shops (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$'),
  name text not null,
  about text not null default '',
  theme text not null default 'calm',
  avatar_url text,
  status text not null default 'invited' check (status in ('invited','active','paused')),
  term text not null default '1 місяць',
  videos_per_week integer not null default 2,
  custom_domain text unique check (custom_domain is null or custom_domain ~ '^[a-z0-9.-]+\.[a-z]{2,}$'),
  created_at timestamptz not null default now()
);

create table if not exists public.shop_offers (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shop_shops(id),
  product_id uuid not null references public.shop_products(id),
  price integer not null check (price >= 300), -- правило власника від 22.12: товар на сайті від 300 грн
  reward integer not null check (reward >= 0),
  status text not null default 'proposed' check (status in ('proposed','live','declined','removed')),
  created_at timestamptz not null default now(),
  unique (shop_id, product_id)
);

create sequence if not exists public.shop_order_no start 1001;
create table if not exists public.shop_orders (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default ('YV-' || nextval('public.shop_order_no')),
  shop_id uuid not null references public.shop_shops(id),
  buyer_name text not null,
  buyer_phone text not null,
  buyer_city text not null,
  total integer not null,
  status text not null default 'test_paid' check (status in ('test_paid','paid','cancelled')),
  track_token uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now()
);

create table if not exists public.shop_order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.shop_orders(id),
  offer_id uuid not null references public.shop_offers(id),
  product_id uuid not null references public.shop_products(id),
  supplier_id uuid not null references public.shop_suppliers(id),
  name text not null,
  qty integer not null check (qty > 0),
  price integer not null,
  supplier_price integer not null,
  reward integer not null
);

create table if not exists public.shop_parcels (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.shop_orders(id),
  supplier_id uuid not null references public.shop_suppliers(id),
  status text not null default 'new' check (status in ('new','sent','got','returned')),
  ttn text,
  sent_at timestamptz,
  got_at timestamptz,
  unique (order_id, supplier_id)
);

create table if not exists public.shop_queue (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('product','return','other')),
  created_by text not null,
  text text not null,
  payload jsonb not null default '{}',
  status text not null default 'wait' check (status in ('wait','ok','no')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);

create table if not exists public.shop_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor text not null,
  action text not null,
  details jsonb not null default '{}'
);

create table if not exists public.shop_visits (
  shop_id uuid not null references public.shop_shops(id),
  day date not null default current_date,
  n integer not null default 0,
  primary key (shop_id, day)
);

-- ---------- хто я ----------
create or replace function public.shop_email() returns text language sql stable
set search_path = public as $$ select lower(coalesce(auth.jwt() ->> 'email', '')) $$;

create or replace function public.shop_my_role() returns text language sql stable security definer
set search_path = public as $$ select role from public.shop_members where email = public.shop_email() $$;

create or replace function public.shop_my_ref() returns uuid language sql stable security definer
set search_path = public as $$ select ref_id from public.shop_members where email = public.shop_email() $$;

create or replace function public.shop_is_owner() returns boolean language sql stable security definer
set search_path = public as $$ select coalesce(public.shop_my_role() = 'owner', false) $$;

create or replace function public.shop_note(p_action text, p_details jsonb default '{}') returns void
language sql security definer set search_path = public as $$
  insert into public.shop_log(actor, action, details) values (coalesce(nullif(public.shop_email(), ''), 'покупець'), p_action, p_details)
$$;

-- ціна має покривати постачальника й винагороду
create or replace function public.shop_offer_guard() returns trigger language plpgsql
set search_path = public as $$
declare sp integer;
begin
  select supplier_price into sp from public.shop_products where id = new.product_id;
  if new.price < sp + new.reward then
    raise exception 'Ціна % грн менша за ціну постачальника % грн плюс винагороду % грн', new.price, sp, new.reward;
  end if;
  return new;
end $$;
drop trigger if exists shop_offer_guard on public.shop_offers;
create trigger shop_offer_guard before insert or update on public.shop_offers
for each row execute function public.shop_offer_guard();

-- ---------- доступ до таблиць: лише власник ----------
do $$
declare t text;
begin
  foreach t in array array['shop_members','shop_suppliers','shop_products','shop_shops','shop_offers','shop_orders',
    'shop_order_lines','shop_parcels','shop_queue','shop_log','shop_visits'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists owner_all on public.%I', t);
    execute format('create policy owner_all on public.%I for all to authenticated using (public.shop_is_owner()) with check (public.shop_is_owner())', t);
    execute format('revoke all on public.%I from anon, authenticated', t); -- прибрати типові права Supabase, зокрема TRUNCATE
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
revoke delete on public.shop_log from authenticated;
revoke update on public.shop_log from authenticated;

-- ---------- покупець (без входу) ----------
create or replace function public.shop_public(p_key text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'slug', s.slug, 'name', s.name, 'about', s.about, 'theme', s.theme, 'avatar', s.avatar_url,
    'offers', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'price', o.price, 'name', p.name, 'description', p.description,
        'category', p.category, 'photo', p.photo_url, 'in_stock', p.stock > 0, 'stock_left', case when p.stock <= 3 then p.stock end,
        'seller', su.fop_name, 'supplier', su.id) order by o.created_at)
      from public.shop_offers o join public.shop_products p on p.id = o.product_id join public.shop_suppliers su on su.id = p.supplier_id
      where o.shop_id = s.id and o.status = 'live' and o.price >= 300 and p.active), '[]'::jsonb))
  from public.shop_shops s
  where s.status = 'active' and (s.slug = lower(p_key) or s.custom_domain = lower(p_key))
$$;

create or replace function public.shop_hit(p_slug text) returns void
language sql security definer set search_path = public as $$
  insert into public.shop_visits(shop_id) select id from public.shop_shops where slug = lower(p_slug) and status = 'active'
  on conflict (shop_id, day) do update set n = public.shop_visits.n + 1
$$;

create or replace function public.shop_place_order(p_slug text, p_items jsonb, p_name text, p_phone text, p_city text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.shop_shops; o public.shop_orders; it jsonb; ofr record; q integer; tot integer := 0; n integer := 0;
begin
  select * into s from public.shop_shops where slug = lower(p_slug) and status = 'active';
  if not found then raise exception 'Магазин не знайдено'; end if;
  if length(trim(coalesce(p_name,''))) < 2 or length(regexp_replace(coalesce(p_phone,''), '\D', '', 'g')) < 10 or length(trim(coalesce(p_city,''))) < 3 then
    raise exception 'Заповніть ім''я, телефон і відділення';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 30 then
    raise exception 'Кошик порожній';
  end if;
  insert into public.shop_orders(shop_id, buyer_name, buyer_phone, buyer_city, total)
    values (s.id, trim(p_name), trim(p_phone), trim(p_city), 0) returning * into o;
  for it in select * from jsonb_array_elements(p_items) loop
    q := (it ->> 'qty')::integer;
    if q is null or q < 1 or q > 20 then raise exception 'Неправильна кількість'; end if;
    select o2.id, o2.price, o2.reward, p.id as pid, p.name, p.supplier_price, p.stock, p.supplier_id into ofr
      from public.shop_offers o2 join public.shop_products p on p.id = o2.product_id
      where o2.id = (it ->> 'offer')::uuid and o2.shop_id = s.id and o2.status = 'live' and p.active
      for update of p;
    if not found then raise exception 'Товару вже немає в магазині'; end if;
    if ofr.stock < q then raise exception 'Товару «%» залишилось % шт.', ofr.name, ofr.stock; end if;
    update public.shop_products set stock = stock - q where id = ofr.pid;
    insert into public.shop_order_lines(order_id, offer_id, product_id, supplier_id, name, qty, price, supplier_price, reward)
      values (o.id, ofr.id, ofr.pid, ofr.supplier_id, ofr.name, q, ofr.price, ofr.supplier_price, ofr.reward);
    insert into public.shop_parcels(order_id, supplier_id) values (o.id, ofr.supplier_id) on conflict do nothing;
    tot := tot + ofr.price * q; n := n + 1;
  end loop;
  update public.shop_orders set total = tot where id = o.id;
  perform public.shop_note('замовлення', jsonb_build_object('code', o.code, 'shop', s.slug, 'total', tot, 'test', true));
  return jsonb_build_object('code', o.code, 'token', o.track_token, 'total', tot,
    'parcels', (select count(*) from public.shop_parcels where order_id = o.id));
end $$;

create or replace function public.shop_order_status(p_code text, p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('code', o.code, 'total', o.total, 'status', o.status, 'created', o.created_at, 'shop', s.slug,
    'parcels', (select jsonb_agg(jsonb_build_object('seller', su.fop_name, 'status', pc.status, 'ttn', pc.ttn,
        'items', (select jsonb_agg(jsonb_build_object('name', l.name, 'qty', l.qty, 'price', l.price)) from public.shop_order_lines l
                  where l.order_id = o.id and l.supplier_id = pc.supplier_id)) order by su.fop_name)
      from public.shop_parcels pc join public.shop_suppliers su on su.id = pc.supplier_id where pc.order_id = o.id))
  from public.shop_orders o join public.shop_shops s on s.id = o.shop_id
  where o.code = upper(p_code) and o.track_token = p_token
$$;

-- ---------- після входу: хто я ----------
create or replace function public.shop_me() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('email', public.shop_email(), 'role', m.role, 'ref', m.ref_id,
    'name', case m.role when 'influencer' then (select name from public.shop_shops where id = m.ref_id)
                        when 'supplier' then (select name from public.shop_suppliers where id = m.ref_id) end)
  from (select 1) x left join public.shop_members m on m.email = public.shop_email()
$$;

-- ---------- постачальник ----------
create or replace function public.shop_sup_dash() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := public.shop_my_ref();
begin
  if public.shop_my_role() <> 'supplier' or me is null then raise exception 'Немає доступу'; end if;
  return jsonb_build_object(
    'supplier', (select jsonb_build_object('name', name, 'fop', fop_name) from public.shop_suppliers where id = me),
    'parcels', coalesce((select jsonb_agg(jsonb_build_object('id', pc.id, 'code', o.code, 'created', o.created_at, 'status', pc.status, 'ttn', pc.ttn,
        'buyer', o.buyer_name, 'phone', o.buyer_phone, 'city', o.buyer_city, 'test', o.status = 'test_paid',
        'items', (select jsonb_agg(jsonb_build_object('name', l.name, 'qty', l.qty, 'price', l.supplier_price)) from public.shop_order_lines l
                  where l.order_id = o.id and l.supplier_id = me),
        'sum', (select sum(l.supplier_price * l.qty) from public.shop_order_lines l where l.order_id = o.id and l.supplier_id = me))
        order by o.created_at desc)
      from public.shop_parcels pc join public.shop_orders o on o.id = pc.order_id where pc.supplier_id = me), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'price', supplier_price, 'stock', stock, 'active', active) order by name)
      from public.shop_products where supplier_id = me), '[]'::jsonb));
end $$;

create or replace function public.shop_sup_parcel(p_parcel uuid, p_status text, p_ttn text default null) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := public.shop_my_ref(); pc public.shop_parcels;
begin
  if public.shop_my_role() <> 'supplier' or me is null then raise exception 'Немає доступу'; end if;
  select * into pc from public.shop_parcels where id = p_parcel and supplier_id = me for update;
  if not found then raise exception 'Посилку не знайдено'; end if;
  if p_status = 'sent' then
    if coalesce(p_ttn,'') !~ '^\d{14}$' then raise exception 'Номер ТТН Нової пошти має 14 цифр'; end if;
    update public.shop_parcels set status = 'sent', ttn = p_ttn, sent_at = now() where id = pc.id;
  elsif p_status = 'got' and pc.status = 'sent' then
    -- поки вручну; пізніше статус прийде з Нової пошти
    update public.shop_parcels set status = 'got', got_at = now() where id = pc.id;
  else raise exception 'Цю дію зараз не можна зробити'; end if;
  perform public.shop_note('посилка ' || p_status, jsonb_build_object('parcel', pc.id, 'ttn', p_ttn));
end $$;

create or replace function public.shop_sup_stock(p_product uuid, p_stock integer) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.shop_my_role() <> 'supplier' then raise exception 'Немає доступу'; end if;
  if p_stock < 0 or p_stock > 100000 then raise exception 'Неправильний залишок'; end if;
  update public.shop_products set stock = p_stock where id = p_product and supplier_id = public.shop_my_ref();
  if not found then raise exception 'Товар не знайдено'; end if;
end $$;

create or replace function public.shop_sup_new_product(p_name text, p_desc text, p_cat text, p_price integer, p_stock integer) returns void
language plpgsql security definer set search_path = public as $$
declare pid uuid;
begin
  if public.shop_my_role() <> 'supplier' then raise exception 'Немає доступу'; end if;
  insert into public.shop_products(supplier_id, name, description, category, supplier_price, stock, active)
    values (public.shop_my_ref(), trim(p_name), coalesce(p_desc,''), coalesce(nullif(trim(p_cat),''),'інше'), p_price, greatest(p_stock,0), false)
    returning id into pid;
  insert into public.shop_queue(kind, created_by, text, payload)
    values ('product', public.shop_email(), 'Новий товар: ' || trim(p_name) || ', ' || p_price || ' грн', jsonb_build_object('product', pid));
end $$;

-- ---------- інфлюенсер ----------
create or replace function public.shop_inf_dash() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := public.shop_my_ref();
begin
  if public.shop_my_role() <> 'influencer' or me is null then raise exception 'Немає доступу'; end if;
  return (select jsonb_build_object(
    'shop', jsonb_build_object('slug', s.slug, 'name', s.name, 'status', s.status, 'term', s.term, 'videos', s.videos_per_week, 'domain', s.custom_domain),
    'offers', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'name', p.name, 'price', o.price, 'reward', o.reward, 'status', o.status) order by o.created_at)
       from public.shop_offers o join public.shop_products p on p.id = o.product_id where o.shop_id = s.id and o.status in ('proposed','live')), '[]'::jsonb),
    'orders', coalesce((select jsonb_agg(x order by x->>'created' desc) from (
       select jsonb_build_object('code', o.code, 'created', o.created_at, 'test', o.status = 'test_paid',
         'reward', (select sum(l.reward * l.qty) from public.shop_order_lines l where l.order_id = o.id),
         'items', (select string_agg(l.name, ', ') from public.shop_order_lines l where l.order_id = o.id),
         'ready', not exists (select 1 from public.shop_parcels pc where pc.order_id = o.id and (pc.status <> 'got' or pc.got_at > now() - interval '14 days'))) x
       from public.shop_orders o where o.shop_id = s.id and o.status <> 'cancelled') t), '[]'::jsonb),
    'visits', coalesce((select sum(n) from public.shop_visits v where v.shop_id = s.id and v.day > current_date - 28), 0))
  from public.shop_shops s where s.id = me);
end $$;

create or replace function public.shop_inf_offer(p_offer uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.shop_my_role() <> 'influencer' then raise exception 'Немає доступу'; end if;
  update public.shop_offers set status = case when p_accept then 'live' else 'declined' end
    where id = p_offer and shop_id = public.shop_my_ref() and status = 'proposed';
  if not found then raise exception 'Пропозицію не знайдено'; end if;
  perform public.shop_note(case when p_accept then 'товар погоджено' else 'товар відхилено' end, jsonb_build_object('offer', p_offer));
end $$;

create or replace function public.shop_inf_accept() returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.shop_my_role() <> 'influencer' then raise exception 'Немає доступу'; end if;
  update public.shop_shops set status = 'active' where id = public.shop_my_ref() and status = 'invited';
  perform public.shop_note('запрошення прийнято', '{}');
end $$;

-- ---------- права на функції ----------
revoke all on function public.shop_note(text, jsonb) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['shop_public(text)','shop_hit(text)','shop_place_order(text,jsonb,text,text,text)','shop_order_status(text,uuid)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
  foreach f in array array['shop_me()','shop_sup_dash()','shop_sup_parcel(uuid,text,text)','shop_sup_stock(uuid,integer)',
    'shop_sup_new_product(text,text,text,integer,integer)','shop_inf_dash()','shop_inf_offer(uuid,boolean)','shop_inf_accept()',
    'shop_is_owner()','shop_my_role()','shop_my_ref()','shop_email()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke all on sequence public.shop_order_no from anon, authenticated;
grant usage on sequence public.shop_order_no to authenticated;
