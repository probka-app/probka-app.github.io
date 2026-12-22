-- YuVi: заміна інфлюенсера в магазині (рішення власника 22.12: магазин і домен належать YuVi,
-- якщо інфлюенсер не продовжує співпрацю, його міняють). Лише додає нове.

-- кожне замовлення пам'ятає, чий це був продаж, щоб новий інфлюенсер не бачив продажів попереднього
alter table public.shop_orders add column if not exists influencer_email text;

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
  insert into public.shop_orders(shop_id, buyer_name, buyer_phone, buyer_city, total, influencer_email)
    values (s.id, trim(p_name), trim(p_phone), trim(p_city), 0,
            (select email from public.shop_members where role = 'influencer' and ref_id = s.id order by invited_at desc limit 1))
    returning * into o;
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
       from public.shop_orders o where o.shop_id = s.id and o.status <> 'cancelled' and o.influencer_email = public.shop_email()) t), '[]'::jsonb),
    'visits', coalesce((select sum(n) from public.shop_visits v where v.shop_id = s.id and v.day > current_date - 28), 0))
  from public.shop_shops s where s.id = me);
end $$;

-- власник міняє інфлюенсера: старий втрачає доступ, новий отримує запрошення,
-- товари знову чекають погодження, бо винагороду погоджує кожен інфлюенсер сам
create or replace function public.shop_own_replace_influencer(p_shop uuid, p_email text, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare e text := lower(trim(coalesce(p_email, ''))); old text;
begin
  if not public.shop_is_owner() then raise exception 'Немає доступу'; end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Перевірте пошту нового інфлюенсера'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Вкажіть ім''я нового інфлюенсера'; end if;
  if not exists (select 1 from public.shop_shops where id = p_shop) then raise exception 'Магазин не знайдено'; end if;
  if exists (select 1 from public.shop_members where email = e and not (role = 'influencer' and ref_id = p_shop)) then
    raise exception 'Ця пошта вже має інший доступ';
  end if;
  select string_agg(email, ', ') into old from public.shop_members where role = 'influencer' and ref_id = p_shop;
  delete from public.shop_members where role = 'influencer' and ref_id = p_shop;
  insert into public.shop_members(email, role, ref_id) values (e, 'influencer', p_shop);
  update public.shop_shops set name = trim(p_name), about = '', avatar_url = null, status = 'invited' where id = p_shop;
  update public.shop_offers set status = 'proposed' where shop_id = p_shop and status = 'live';
  perform public.shop_note('заміна інфлюенсера', jsonb_build_object('shop', p_shop, 'old', old, 'new', e));
end $$;

revoke all on function public.shop_own_replace_influencer(uuid, text, text) from public, anon;
grant execute on function public.shop_own_replace_influencer(uuid, text, text) to authenticated;
