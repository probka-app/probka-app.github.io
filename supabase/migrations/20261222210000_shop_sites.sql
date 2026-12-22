-- YuVi: три сайти (постачальники, інфлюенсери, керівництво) і чат унизу. Рішення власника 22.12.
-- Лише додає нове. Не застосовано до робочої бази без окремого слова власника.

-- ---------- заявки на реєстрацію ----------
create table if not exists public.shop_applications (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(email)),
  role text not null check (role in ('supplier','influencer')),
  name text not null,
  fop_name text,
  phone text,
  socials text,
  wanted_slug text check (wanted_slug is null or wanted_slug ~ '^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$'),
  about text not null default '',
  status text not null default 'wait' check (status in ('wait','ok','no')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create unique index if not exists shop_applications_one_open on public.shop_applications(email) where status = 'wait';

-- ---------- каталог, з якого інфлюенсер сам вибирає товари ----------
alter table public.shop_products add column if not exists catalog_price integer check (catalog_price is null or catalog_price >= 300);
alter table public.shop_products add column if not exists catalog_reward integer check (catalog_reward is null or catalog_reward >= 0);
alter table public.shop_offers drop constraint if exists shop_offers_status_check;
alter table public.shop_offers add constraint shop_offers_status_check check (status in ('requested','proposed','live','declined','removed'));

-- ---------- рекламні відео ----------
create table if not exists public.shop_videos (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shop_shops(id),
  url text not null check (url ~ '^https://'),
  note text not null default '',
  status text not null default 'review' check (status in ('review','ok','fix')),
  comment text not null default '',
  created_at timestamptz not null default now()
);

-- ---------- чат: одна розмова на людину (пошта) або на покупця (ключ з браузера) ----------
create table if not exists public.shop_messages (
  id bigint generated always as identity primary key,
  thread text not null,          -- пошта постачальника чи інфлюенсера, або 'buyer:<ключ>'
  thread_role text not null check (thread_role in ('supplier','influencer','buyer','applicant')),
  shop_id uuid references public.shop_shops(id),
  from_team boolean not null default false,
  author text not null,
  body text not null check (length(body) between 1 and 2000),
  read_by_team boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists shop_messages_thread on public.shop_messages(thread, created_at);

-- ---------- команда: власник і менеджери ----------
create or replace function public.shop_is_team() returns boolean language sql stable security definer
set search_path = public as $$ select coalesce(public.shop_my_role() in ('owner','manager'), false) $$;

do $$
declare t text;
begin
  foreach t in array array['shop_applications','shop_videos','shop_messages'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists owner_all on public.%I', t);
    execute format('create policy owner_all on public.%I for all to authenticated using (public.shop_is_owner()) with check (public.shop_is_owner())', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
  -- менеджери бачать усе, але змінювати можуть лише чат (відповідати людям); решту погоджує власник
  foreach t in array array['shop_members','shop_suppliers','shop_products','shop_shops','shop_offers','shop_orders',
    'shop_order_lines','shop_parcels','shop_queue','shop_log','shop_visits','shop_applications','shop_videos','shop_messages'] loop
    execute format('drop policy if exists team_read on public.%I', t);
    execute format('create policy team_read on public.%I for select to authenticated using (public.shop_is_team())', t);
  end loop;
end $$;
drop policy if exists team_chat on public.shop_messages;
create policy team_chat on public.shop_messages for insert to authenticated with check (public.shop_is_team() and from_team);
drop policy if exists team_chat_read on public.shop_messages;
create policy team_chat_read on public.shop_messages for update to authenticated using (public.shop_is_team()) with check (public.shop_is_team());

-- ---------- заявка ----------
create or replace function public.shop_apply(p_role text, p_name text, p_fop text, p_phone text, p_socials text, p_slug text, p_about text) returns void
language plpgsql security definer set search_path = public as $$
declare e text := public.shop_email();
begin
  if e = '' then raise exception 'Спершу увійдіть'; end if;
  if p_role not in ('supplier','influencer') then raise exception 'Невідома роль'; end if;
  if public.shop_my_role() is not null then raise exception 'У вас уже є доступ'; end if;
  if exists (select 1 from public.shop_applications where email = e and status = 'wait') then raise exception 'Заявка вже чекає погодження'; end if;
  if length(trim(coalesce(p_name,''))) < 2 then raise exception 'Вкажіть ім''я або назву'; end if;
  if p_role = 'supplier' and length(trim(coalesce(p_fop,''))) < 5 then raise exception 'Вкажіть ФОП, як у реєстрі'; end if;
  if p_role = 'influencer' and length(trim(coalesce(p_socials,''))) < 3 then raise exception 'Вкажіть свої соцмережі'; end if;
  if p_slug is not null and p_slug <> '' and exists (select 1 from public.shop_shops where slug = lower(p_slug)) then raise exception 'Така адреса магазину вже зайнята'; end if;
  insert into public.shop_applications(email, role, name, fop_name, phone, socials, wanted_slug, about)
    values (e, p_role, trim(p_name), nullif(trim(coalesce(p_fop,'')),''), nullif(trim(coalesce(p_phone,'')),''), nullif(trim(coalesce(p_socials,'')),''),
            nullif(lower(trim(coalesce(p_slug,''))),''), coalesce(p_about,''));
  perform public.shop_note('заявка', jsonb_build_object('role', p_role, 'email', e));
end $$;

create or replace function public.shop_my_application() returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(a) - 'email' from public.shop_applications a where a.email = public.shop_email() order by created_at desc limit 1
$$;

create or replace function public.shop_own_decide(p_app uuid, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare a public.shop_applications; rid uuid;
begin
  if not public.shop_is_owner() then raise exception 'Погоджує лише власник'; end if;
  select * into a from public.shop_applications where id = p_app and status = 'wait' for update;
  if not found then raise exception 'Заявку не знайдено'; end if;
  if p_ok then
    if exists (select 1 from public.shop_members where email = a.email) then raise exception 'Ця пошта вже має доступ'; end if;
    if a.role = 'supplier' then
      insert into public.shop_suppliers(name, fop_name, phone) values (a.name, a.fop_name, a.phone) returning id into rid;
    else
      insert into public.shop_shops(slug, name, about) values (coalesce(a.wanted_slug, 'shop-' || substr(replace(a.id::text,'-',''),1,8)), a.name, a.about) returning id into rid;
    end if;
    insert into public.shop_members(email, role, ref_id) values (a.email, a.role, rid);
  end if;
  update public.shop_applications set status = case when p_ok then 'ok' else 'no' end, decided_at = now() where id = a.id;
  perform public.shop_note(case when p_ok then 'заявку погоджено' else 'заявку відхилено' end, jsonb_build_object('email', a.email, 'role', a.role));
end $$;

-- ---------- чат для постачальника, інфлюенсера й того, хто подав заявку ----------
create or replace function public.shop_chat() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'mine', not from_team, 'body', body, 'at', created_at) order by created_at), '[]'::jsonb)
  from (select * from public.shop_messages where thread = public.shop_email() and public.shop_email() <> '' order by created_at desc limit 200) m
$$;

create or replace function public.shop_chat_send(p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare e text := public.shop_email(); r text := public.shop_my_role();
begin
  if e = '' then raise exception 'Спершу увійдіть'; end if;
  if r in ('owner','manager') then raise exception 'Команда відповідає зі свого сайту'; end if;
  if length(trim(coalesce(p_body,''))) = 0 then return; end if;
  if (select count(*) from public.shop_messages where author = e and created_at > now() - interval '1 minute') >= 10 then raise exception 'Забагато повідомлень, зачекайте хвилину'; end if;
  insert into public.shop_messages(thread, thread_role, shop_id, author, body)
    values (e, coalesce(r, 'applicant'), case when r = 'influencer' then public.shop_my_ref() end, e, left(trim(p_body), 2000));
end $$;

-- ---------- чат покупця в магазині (без входу, ключ живе в браузері) ----------
create or replace function public.shop_buyer_chat(p_key uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('mine', not from_team, 'body', body, 'at', created_at) order by created_at), '[]'::jsonb)
  from public.shop_messages where thread = 'buyer:' || p_key::text
$$;

create or replace function public.shop_buyer_chat_send(p_slug text, p_key uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare s uuid; t text := 'buyer:' || p_key::text;
begin
  select id into s from public.shop_shops where slug = lower(p_slug) and status = 'active';
  if s is null then raise exception 'Магазин не знайдено'; end if;
  if length(trim(coalesce(p_body,''))) = 0 then return; end if;
  if (select count(*) from public.shop_messages where thread = t and created_at > now() - interval '1 minute') >= 5 then raise exception 'Забагато повідомлень, зачекайте хвилину'; end if;
  insert into public.shop_messages(thread, thread_role, shop_id, author, body) values (t, 'buyer', s, 'покупець', left(trim(p_body), 2000));
end $$;

-- ---------- інфлюенсер сам вибирає товари з каталогу, власник погоджує ----------
create or replace function public.shop_inf_catalog() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := public.shop_my_ref();
begin
  if public.shop_my_role() <> 'influencer' or me is null then raise exception 'Немає доступу'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'category', p.category, 'description', p.description, 'photo', p.photo_url,
      'price', p.catalog_price, 'reward', p.catalog_reward,
      'state', (select o.status from public.shop_offers o where o.shop_id = me and o.product_id = p.id)) order by p.category, p.name)
    from public.shop_products p where p.active and p.catalog_price is not null and p.stock > 0), '[]'::jsonb);
end $$;

create or replace function public.shop_inf_pick(p_product uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := public.shop_my_ref(); p public.shop_products;
begin
  if public.shop_my_role() <> 'influencer' or me is null then raise exception 'Немає доступу'; end if;
  select * into p from public.shop_products where id = p_product and active and catalog_price is not null;
  if not found then raise exception 'Товару немає в каталозі'; end if;
  insert into public.shop_offers(shop_id, product_id, price, reward, status)
    values (me, p.id, p.catalog_price, coalesce(p.catalog_reward, 0), 'requested')
    on conflict (shop_id, product_id) do update set status = 'requested', price = excluded.price, reward = excluded.reward
      where public.shop_offers.status in ('declined','removed');
  perform public.shop_note('інфлюенсер вибрав товар', jsonb_build_object('product', p.id));
end $$;

-- ---------- відео ----------
create or replace function public.shop_inf_videos() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'url', v.url, 'note', v.note, 'status', v.status, 'comment', v.comment, 'at', v.created_at) order by v.created_at desc), '[]'::jsonb)
  from public.shop_videos v where public.shop_my_role() = 'influencer' and v.shop_id = public.shop_my_ref()
$$;

create or replace function public.shop_inf_video_add(p_url text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.shop_my_role() <> 'influencer' then raise exception 'Немає доступу'; end if;
  if coalesce(p_url,'') !~ '^https://' then raise exception 'Додайте посилання на відео, що починається з https://'; end if;
  insert into public.shop_videos(shop_id, url, note) values (public.shop_my_ref(), p_url, coalesce(p_note,''));
  perform public.shop_note('відео на погодження', '{}');
end $$;

-- ---------- права на функції ----------
do $$
declare f text;
begin
  foreach f in array array['shop_buyer_chat(uuid)','shop_buyer_chat_send(text,uuid,text)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
  foreach f in array array['shop_is_team()','shop_apply(text,text,text,text,text,text,text)','shop_my_application()','shop_own_decide(uuid,boolean)',
    'shop_chat()','shop_chat_send(text)','shop_inf_catalog()','shop_inf_pick(uuid)','shop_inf_videos()','shop_inf_video_add(text,text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ================= старт без сайту постачальників (рішення власника 22.12) =================
-- Власник сам замовляє товар у постачальників, продавець для покупців — його ФОП. Постачальник — запис у базі, без входу.
alter table public.shop_suppliers alter column fop_name drop not null;
alter table public.shop_suppliers add column if not exists contact text;
alter table public.shop_suppliers add column if not exists order_url text check (order_url is null or order_url ~ '^https://');

alter table public.shop_parcels add column if not exists supplier_order text;
alter table public.shop_parcels add column if not exists ordered_at timestamptz;
alter table public.shop_parcels add column if not exists ordered_by text;
alter table public.shop_parcels drop constraint if exists shop_parcels_status_check;
alter table public.shop_parcels add constraint shop_parcels_status_check check (status in ('new','ordered','sent','got','returned'));

-- закупівлею можуть займатися й менеджери: позначити «замовлено» і вписати ТТН
drop policy if exists team_parcels on public.shop_parcels;
create policy team_parcels on public.shop_parcels for update to authenticated using (public.shop_is_team()) with check (public.shop_is_team());

-- хто продавець для покупців (одна стрічка налаштувань)
create table if not exists public.shop_settings (
  id boolean primary key default true check (id),
  seller_name text,
  seller_details text,
  updated_at timestamptz not null default now()
);
insert into public.shop_settings(id) values (true) on conflict do nothing;
alter table public.shop_settings enable row level security;
drop policy if exists owner_all on public.shop_settings;
create policy owner_all on public.shop_settings for all to authenticated using (public.shop_is_owner()) with check (public.shop_is_owner());
drop policy if exists team_read on public.shop_settings;
create policy team_read on public.shop_settings for select to authenticated using (public.shop_is_team());
revoke all on public.shop_settings from anon, authenticated;
grant select, insert, update, delete on public.shop_settings to authenticated;

create or replace function public.shop_seller_label() returns text language sql stable security definer
set search_path = public as $$ select nullif(trim(seller_name), '') from public.shop_settings where id $$;
revoke all on function public.shop_seller_label() from public;
grant execute on function public.shop_seller_label() to anon, authenticated;

-- покупець бачить продавцем власника, а не постачальника
create or replace function public.shop_public(p_key text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'slug', s.slug, 'name', s.name, 'about', s.about, 'theme', s.theme, 'avatar', s.avatar_url,
    'offers', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'price', o.price, 'name', p.name, 'description', p.description,
        'category', p.category, 'photo', p.photo_url, 'in_stock', p.stock > 0, 'stock_left', case when p.stock <= 3 then p.stock end,
        'seller', public.shop_seller_label(), 'supplier', su.id) order by o.created_at)
      from public.shop_offers o join public.shop_products p on p.id = o.product_id join public.shop_suppliers su on su.id = p.supplier_id
      where o.shop_id = s.id and o.status = 'live' and o.price >= 300 and p.active), '[]'::jsonb))
  from public.shop_shops s
  where s.status = 'active' and (s.slug = lower(p_key) or s.custom_domain = lower(p_key))
$$;

create or replace function public.shop_order_status(p_code text, p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('code', o.code, 'total', o.total, 'status', o.status, 'created', o.created_at, 'shop', s.slug,
    'parcels', (select jsonb_agg(jsonb_build_object('seller', public.shop_seller_label(), 'status', pc.status, 'ttn', pc.ttn,
        'items', (select jsonb_agg(jsonb_build_object('name', l.name, 'qty', l.qty, 'price', l.price)) from public.shop_order_lines l
                  where l.order_id = o.id and l.supplier_id = pc.supplier_id)) order by pc.supplier_id)
      from public.shop_parcels pc join public.shop_suppliers su on su.id = pc.supplier_id where pc.order_id = o.id))
  from public.shop_orders o join public.shop_shops s on s.id = o.shop_id
  where o.code = upper(p_code) and o.track_token = p_token
$$;

-- ================= мінімальна націнка (рішення власника 22.12: не менше 35%, бажано від 50%) =================
alter table public.shop_settings add column if not exists min_markup numeric not null default 0.35 check (min_markup >= 0 and min_markup <= 3);

create or replace function public.shop_min_price(p_supplier_price integer) returns integer language sql stable security definer
set search_path = public as $$
  select greatest(300, ceil(p_supplier_price * (1 + coalesce((select min_markup from public.shop_settings where id), 0.35)))::integer)
$$;
revoke all on function public.shop_min_price(integer) from public, anon;
grant execute on function public.shop_min_price(integer) to authenticated;

-- ціна має покривати постачальника й винагороду і мати націнку не меншу за мінімальну
create or replace function public.shop_offer_guard() returns trigger language plpgsql
set search_path = public as $$
declare sp integer; lo integer;
begin
  select supplier_price into sp from public.shop_products where id = new.product_id;
  if new.price < sp + new.reward then
    raise exception 'Ціна % грн менша за ціну постачальника % грн плюс винагороду % грн', new.price, sp, new.reward;
  end if;
  lo := public.shop_min_price(sp);
  if new.price < lo and (tg_op = 'INSERT' or new.price is distinct from old.price) then
    raise exception 'Націнка замала: при закупці % грн ціна на сайті має бути від % грн', sp, lo;
  end if;
  return new;
end $$;

-- те саме для ціни в каталозі інфлюенсерів (перевіряється, лише коли міняють ціну каталогу)
create or replace function public.shop_catalog_guard() returns trigger language plpgsql
set search_path = public as $$
declare lo integer;
begin
  if new.catalog_price is not null and (tg_op = 'INSERT' or new.catalog_price is distinct from old.catalog_price) then
    lo := public.shop_min_price(new.supplier_price);
    if new.catalog_price < lo then
      raise exception 'Націнка замала: при закупці % грн ціна на сайті має бути від % грн', new.supplier_price, lo;
    end if;
    if new.catalog_price < new.supplier_price + coalesce(new.catalog_reward, 0) then
      raise exception 'Ціна в каталозі менша за закупку плюс винагороду';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists shop_catalog_guard on public.shop_products;
create trigger shop_catalog_guard before insert or update on public.shop_products
for each row execute function public.shop_catalog_guard();

-- ================= аналітика й виплати інфлюенсерам (виплата щотижня, коли посилку вручено 14+ днів тому) =================
create table if not exists public.shop_payouts (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shop_shops(id),
  influencer_email text not null,
  amount integer not null check (amount > 0),
  orders integer not null,
  paid_at timestamptz not null default now(),
  paid_by text,
  note text
);
alter table public.shop_orders add column if not exists payout_id uuid references public.shop_payouts(id);
alter table public.shop_payouts enable row level security;
drop policy if exists owner_all on public.shop_payouts;
create policy owner_all on public.shop_payouts for all to authenticated using (public.shop_is_owner()) with check (public.shop_is_owner());
drop policy if exists team_read on public.shop_payouts;
create policy team_read on public.shop_payouts for select to authenticated using (public.shop_is_team());
revoke all on public.shop_payouts from anon, authenticated;
grant select, insert, update, delete on public.shop_payouts to authenticated;

-- замовлення готове до виплати: усі посилки вручено щонайменше 14 днів тому
create or replace function public.shop_order_ready(p_order uuid) returns boolean language sql stable security definer
set search_path = public as $$
  select exists (select 1 from public.shop_parcels where order_id = p_order)
     and not exists (select 1 from public.shop_parcels pc where pc.order_id = p_order and (pc.status <> 'got' or pc.got_at > now() - interval '14 days'))
$$;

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
         'ready', public.shop_order_ready(o.id), 'paid', o.payout_id is not null) x
       from public.shop_orders o where o.shop_id = s.id and o.status <> 'cancelled' and o.influencer_email = public.shop_email()) t), '[]'::jsonb),
    'visits', coalesce((select sum(n) from public.shop_visits v where v.shop_id = s.id and v.day > current_date - 28), 0))
  from public.shop_shops s where s.id = me);
end $$;


-- графік для інфлюенсера: відвідування, замовлення, продажі й заробіток по днях
create or replace function public.shop_inf_stats(p_days integer) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := public.shop_my_ref(); n integer := least(greatest(coalesce(p_days, 28), 7), 365);
begin
  if public.shop_my_role() <> 'influencer' or me is null then raise exception 'Немає доступу'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'visits', coalesce(v.n, 0), 'orders', coalesce(o.cnt, 0),
      'sales', coalesce(o.sales, 0), 'reward', coalesce(o.reward, 0)) order by d.day), '[]'::jsonb)
    from (select current_date - i as day from generate_series(0, n - 1) as i) d
    left join public.shop_visits v on v.shop_id = me and v.day = d.day
    left join lateral (select count(distinct x.id) as cnt, sum(l.price * l.qty) as sales, sum(l.reward * l.qty) as reward
      from public.shop_orders x join public.shop_order_lines l on l.order_id = x.id
      where x.shop_id = me and x.status <> 'cancelled' and x.influencer_email = public.shop_email() and x.created_at::date = d.day) o on true);
end $$;

-- власник позначає виплату: усі готові й ще не виплачені замовлення цього інфлюенсера
create or replace function public.shop_own_payout(p_shop uuid, p_email text, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e text := lower(trim(coalesce(p_email, ''))); amt integer; cnt integer; pid uuid;
begin
  if not public.shop_is_owner() then raise exception 'Виплати позначає лише власник'; end if;
  select coalesce(sum(l.reward * l.qty), 0), count(distinct o.id) into amt, cnt
    from public.shop_orders o join public.shop_order_lines l on l.order_id = o.id
    where o.shop_id = p_shop and o.influencer_email = e and o.payout_id is null and o.status <> 'cancelled' and public.shop_order_ready(o.id);
  if amt <= 0 then raise exception 'Немає що виплачувати'; end if;
  insert into public.shop_payouts(shop_id, influencer_email, amount, orders, paid_by, note) values (p_shop, e, amt, cnt, public.shop_email(), nullif(trim(coalesce(p_note, '')), '')) returning id into pid;
  update public.shop_orders o set payout_id = pid
    where o.shop_id = p_shop and o.influencer_email = e and o.payout_id is null and o.status <> 'cancelled' and public.shop_order_ready(o.id);
  perform public.shop_note('виплата інфлюенсеру', jsonb_build_object('shop', p_shop, 'email', e, 'amount', amt));
  return jsonb_build_object('amount', amt, 'orders', cnt);
end $$;

-- виплати, які бачить сам інфлюенсер
create or replace function public.shop_inf_payouts() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('amount', p.amount, 'orders', p.orders, 'at', p.paid_at) order by p.paid_at desc), '[]'::jsonb)
  from public.shop_payouts p where public.shop_my_role() = 'influencer' and p.shop_id = public.shop_my_ref() and p.influencer_email = public.shop_email()
$$;

do $$
declare f text;
begin
  foreach f in array array['shop_order_ready(uuid)','shop_inf_stats(integer)','shop_own_payout(uuid,text,text)','shop_inf_payouts()','shop_inf_dash()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
