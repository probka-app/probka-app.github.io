-- Перевірка бази магазинів на чистій копії Postgres (не на робочій базі!).
-- Запуск: спершу tests/shop/auth_stub.sql, потім міграція supabase/migrations/20261222190000_shop_test.sql, потім цей файл.
-- Кожна перевірка кидає помилку, якщо щось не так; наприкінці друкується «УСІ ПЕРЕВІРКИ ПРОЙШЛИ».
\set ON_ERROR_STOP 1
set client_min_messages = warning;

-- дані від власника (як адміністратор бази)
insert into shop_members(email, role) values ('owner@test.local', 'owner');
insert into shop_suppliers(id, name, fop_name) values
  ('00000000-0000-0000-0000-0000000000a1', 'Тепла хата', 'ФОП Коваль Ірина'),
  ('00000000-0000-0000-0000-0000000000a2', 'Глина', 'ФОП Мельник Андрій');
insert into shop_products(id, supplier_id, name, category, supplier_price, stock) values
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', 'Плед у клітинку', 'Текстиль', 620, 5),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000a2', 'Ваза з глини', 'Декор', 480, 1);
insert into shop_shops(id, slug, name) values ('00000000-0000-0000-0000-0000000000c1', 'marta', 'Марта Ліс');
insert into shop_members(email, role, ref_id) values
  ('marta@test.local', 'influencer', '00000000-0000-0000-0000-0000000000c1'),
  ('teplahata@test.local', 'supplier', '00000000-0000-0000-0000-0000000000a1'),
  ('glyna@test.local', 'supplier', '00000000-0000-0000-0000-0000000000a2');

create or replace function pg_temp.be(p_email text) returns void language plpgsql as $$
begin
  if p_email is null then perform set_config('role', 'anon', false); perform set_config('request.jwt.claims', '{}', false);
  else perform set_config('role', 'authenticated', false); perform set_config('request.jwt.claims', json_build_object('email', p_email)::text, false); end if;
end $$;
create or replace function pg_temp.must_fail(sql text, what text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then return; end;
  raise exception 'Мало не пройти: %', what;
end $$;

-- 1. власник пропонує товари; ціна нижче 300 грн і ціна, що не покриває постачальника з винагородою, не проходять
select pg_temp.be('owner@test.local');
select pg_temp.must_fail($$insert into shop_offers(shop_id, product_id, price, reward) values ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000b1', 299, 0)$$, 'ціна 299');
select pg_temp.must_fail($$insert into shop_offers(shop_id, product_id, price, reward) values ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000b1', 700, 200)$$, 'ціна менша за постачальника + винагороду');
insert into shop_offers(id, shop_id, product_id, price, reward) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b1', 990, 200),
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b2', 760, 120);

-- 2. покупець без входу не бачить таблиць, а неактивного магазину немає
select pg_temp.be(null);
select pg_temp.must_fail('select * from shop_products', 'покупець читає таблицю товарів');
select pg_temp.must_fail('select * from shop_orders', 'покупець читає замовлення');
do $$ begin if shop_public('marta') is not null then raise exception 'неактивний магазин видно'; end if; end $$;

-- 3. інфлюенсер приймає запрошення, бачить ціну й свою винагороду, але не ціну постачальника
select pg_temp.be('marta@test.local');
select shop_inf_accept();
do $$ declare d jsonb := shop_inf_dash(); begin
  if jsonb_array_length(d->'offers') <> 2 then raise exception 'інфлюенсер не бачить пропозицій'; end if;
  if d::text like '%supplier_price%' or d::text like '%620%' then raise exception 'інфлюенсер бачить ціну постачальника'; end if;
  if (select count(*) from shop_products) <> 0 or (select count(*) from shop_orders) <> 0 then raise exception 'інфлюенсер читає таблиці'; end if;
end $$;
select shop_inf_offer('00000000-0000-0000-0000-0000000000d1', true);
select shop_inf_offer('00000000-0000-0000-0000-0000000000d2', true);
select pg_temp.must_fail($$select shop_sup_dash()$$, 'інфлюенсер відкриває кабінет постачальника');

-- 4. покупець бачить магазин без ціни постачальника й винагороди, замовляє у двох постачальників
select pg_temp.be(null);
do $$ declare p jsonb := shop_public('marta'); begin
  if jsonb_array_length(p->'offers') <> 2 then raise exception 'у магазині не 2 товари'; end if;
  if p::text like '%reward%' or p::text like '%supplier_price%' or p::text like '%620%' then raise exception 'покупець бачить зайве'; end if;
end $$;
select pg_temp.must_fail($$select shop_place_order('marta', '[{"offer":"00000000-0000-0000-0000-0000000000d2","qty":2}]', 'Оксана Петренко', '+380670000000', 'Київ, відділення 12')$$, 'продаж більше, ніж є');
select pg_temp.must_fail($$select shop_place_order('marta', '[{"offer":"00000000-0000-0000-0000-0000000000d1","qty":1}]', 'О', '1', 'К')$$, 'порожні дані покупця');
create temp table t_order as select shop_place_order('marta',
  '[{"offer":"00000000-0000-0000-0000-0000000000d1","qty":1},{"offer":"00000000-0000-0000-0000-0000000000d2","qty":1}]',
  'Оксана Петренко', '+380670000000', 'Київ, відділення 12') as r;
do $$ declare r jsonb := (select r from t_order); begin
  if (r->>'total')::int <> 1750 or (r->>'parcels')::int <> 2 then raise exception 'неправильне замовлення: %', r; end if;
  if shop_order_status(r->>'code', gen_random_uuid()) is not null then raise exception 'замовлення видно без ключа'; end if;
  if jsonb_array_length(shop_order_status(r->>'code', (r->>'token')::uuid)->'parcels') <> 2 then raise exception 'не видно 2 посилки'; end if;
end $$;
select shop_hit('marta');

-- 5. постачальник бачить лише свою посилку і свою ціну, вводить ТТН
select pg_temp.be('teplahata@test.local');
do $$ declare d jsonb := shop_sup_dash(); begin
  if jsonb_array_length(d->'parcels') <> 1 then raise exception 'постачальник бачить чужі посилки'; end if;
  if d::text like '%reward%' or d::text like '%990%' or d::text like '%Ваза%' then raise exception 'постачальник бачить зайве'; end if;
  if (d->'parcels'->0->>'sum')::int <> 620 then raise exception 'неправильна сума постачальника'; end if;
end $$;
select pg_temp.must_fail(format($$select shop_sup_parcel(%L, 'sent', '123')$$, (select shop_sup_dash()->'parcels'->0->>'id')), 'короткий ТТН');
select set_config('t.parcel', shop_sup_dash()->'parcels'->0->>'id', false);
select shop_sup_parcel((shop_sup_dash()->'parcels'->0->>'id')::uuid, 'sent', '20450000000001');
select shop_sup_parcel((shop_sup_dash()->'parcels'->0->>'id')::uuid, 'got');
select shop_sup_stock('00000000-0000-0000-0000-0000000000b1', 9);
select pg_temp.must_fail($$select shop_sup_stock('00000000-0000-0000-0000-0000000000b2', 9)$$, 'постачальник змінює чужий залишок');
select shop_sup_new_product('Подушка льняна', 'Льон', 'Текстиль', 350, 4);

-- 6. інший постачальник не може відправити чужу посилку
select pg_temp.be('glyna@test.local');
select pg_temp.must_fail(format($$select shop_sup_parcel(%L, 'sent', '20450000000002')$$, current_setting('t.parcel')), 'чужа посилка');
do $$ begin if jsonb_array_length(shop_sup_dash()->'parcels') <> 1 then raise exception 'Глина не бачить своєї посилки'; end if; end $$;

-- 7. людина без запрошення нічого не бачить
select pg_temp.be('stranger@test.local');
do $$ begin
  if shop_me()->>'role' is not null then raise exception 'незапрошений має роль'; end if;
  if (select count(*) from shop_orders) <> 0 or (select count(*) from shop_members) <> 0 then raise exception 'незапрошений читає таблиці'; end if;
end $$;
select pg_temp.must_fail($$insert into shop_members(email, role) values ('me@test.local','owner')$$, 'незапрошений робить себе власником');
select pg_temp.must_fail($$select shop_inf_dash()$$, 'незапрошений відкриває кабінет');

-- 8. власник бачить усе: замовлення, журнал, нову пропозицію товару в черзі
select pg_temp.be('owner@test.local');
do $$ begin
  if (select count(*) from shop_orders) <> 1 or (select count(*) from shop_parcels) <> 2 then raise exception 'власник не бачить замовлення'; end if;
  if (select count(*) from shop_queue where kind = 'product' and status = 'wait') <> 1 then raise exception 'немає товару в черзі'; end if;
  if (select count(*) from shop_log) < 5 then raise exception 'журнал порожній'; end if;
  if (select stock from shop_products where id = '00000000-0000-0000-0000-0000000000b2') <> 0 then raise exception 'залишок не зменшився'; end if;
end $$;
select pg_temp.must_fail($$delete from shop_log$$, 'журнал можна стерти');

-- 9. заміна інфлюенсера: магазин і домен лишаються, старий втрачає доступ, новий не бачить чужих продажів
select pg_temp.be('owner@test.local');
do $$ begin if (select influencer_email from shop_orders limit 1) <> 'marta@test.local' then raise exception 'замовлення не пам''ятає інфлюенсера'; end if; end $$;
select pg_temp.must_fail($$select shop_own_replace_influencer('00000000-0000-0000-0000-0000000000c1', 'teplahata@test.local', 'Хтось')$$, 'пошта з іншим доступом');
select shop_own_replace_influencer('00000000-0000-0000-0000-0000000000c1', 'Olena@Test.local', 'Олена Сад');
do $$ begin
  if exists (select 1 from shop_members where email = 'marta@test.local') then raise exception 'старий інфлюенсер має доступ'; end if;
  if (select status from shop_shops where slug = 'marta') <> 'invited' or (select name from shop_shops where slug = 'marta') <> 'Олена Сад' then raise exception 'магазин не оновився'; end if;
  if exists (select 1 from shop_offers where status = 'live') then raise exception 'товари не повернулись на погодження'; end if;
end $$;
select pg_temp.be('olena@test.local');
select shop_inf_accept();
do $$ begin if jsonb_array_length(shop_inf_dash()->'orders') <> 0 then raise exception 'новий інфлюенсер бачить продажі попереднього'; end if; end $$;
select pg_temp.be('marta@test.local');
select pg_temp.must_fail($$select shop_inf_dash()$$, 'старий інфлюенсер відкриває кабінет');
select pg_temp.be('glyna@test.local');
select pg_temp.must_fail($$select shop_own_replace_influencer('00000000-0000-0000-0000-0000000000c1', 'x@test.local', 'Хтось')$$, 'не власник міняє інфлюенсера');

-- 10. три сайти: заявки, погодження власником, чат, каталог для інфлюенсера, відео, менеджер лише читає
select pg_temp.be('newsup@test.local');
select pg_temp.must_fail($$select shop_apply('supplier', 'Ліс', '', null, null, null, '')$$, 'заявка постачальника без ФОП');
select shop_apply('supplier', 'Ліс і дім', 'ФОП Бондар Олег', '+380500000000', null, null, 'Дерев''яні дошки');
select pg_temp.must_fail($$select shop_apply('supplier', 'Ліс і дім', 'ФОП Бондар Олег', null, null, null, '')$$, 'друга заявка');
select shop_chat_send('Добрий день, коли розглянете заявку?');
do $$ begin if shop_my_application()->>'status' <> 'wait' or jsonb_array_length(shop_chat()) <> 1 then raise exception 'заявка або чат не збереглись'; end if; end $$;
select pg_temp.be('newinf@test.local');
select pg_temp.must_fail($$select shop_apply('influencer', 'Іра', null, null, '@ira', 'marta', '')$$, 'зайнята адреса магазину');
select shop_apply('influencer', 'Іра Квіт', null, null, '@ira.kvit', 'irakvit', 'Про дім');
select pg_temp.be('glyna@test.local');
select pg_temp.must_fail($$select shop_own_decide((select id from shop_applications limit 1), true)$$, 'не власник погоджує заявку');
reset role;
insert into shop_members(email, role) values ('manager@test.local', 'manager') on conflict do nothing;
select pg_temp.be('manager@test.local');
do $$ begin if (select count(*) from shop_applications) <> 2 or (select count(*) from shop_messages) <> 1 then raise exception 'менеджер не бачить заявок і чату'; end if; end $$;
update shop_products set stock = 99; -- правила бази не дають менеджеру змінити жодного рядка
do $$ begin if exists (select 1 from shop_products where stock = 99) then raise exception 'менеджер змінив товари'; end if; end $$;
insert into shop_messages(thread, thread_role, from_team, author, body) values ('newsup@test.local', 'applicant', true, 'manager@test.local', 'Розглянемо сьогодні');
select pg_temp.must_fail($$select shop_own_decide((select id from shop_applications limit 1), true)$$, 'менеджер погоджує заявку');
select pg_temp.be('owner@test.local');
select shop_own_decide(id, true) from shop_applications where status = 'wait';
update shop_products set catalog_price = 990, catalog_reward = 150 where id = '00000000-0000-0000-0000-0000000000b1';
update shop_products set stock = 5 where id = '00000000-0000-0000-0000-0000000000b1';
select pg_temp.be('newsup@test.local');
do $$ begin if shop_me()->>'role' <> 'supplier' or jsonb_array_length(shop_chat()) <> 2 then raise exception 'постачальника не погоджено або не видно відповіді'; end if; end $$;
select pg_temp.be('newinf@test.local');
select shop_inf_accept();
do $$ declare c jsonb := shop_inf_catalog(); begin
  if jsonb_array_length(c) <> 1 or c::text like '%620%' or c::text like '%supplier%' then raise exception 'каталог інфлюенсера неправильний: %', c; end if;
end $$;
select shop_inf_pick('00000000-0000-0000-0000-0000000000b1');
do $$ begin if shop_inf_catalog()->0->>'state' <> 'requested' then raise exception 'вибір не збережено'; end if; end $$;
select pg_temp.must_fail($$select shop_inf_video_add('http://x', '')$$, 'відео без https');
select shop_inf_video_add('https://www.tiktok.com/@ira.kvit/video/1', 'Плед');
do $$ begin if jsonb_array_length(shop_inf_videos()) <> 1 then raise exception 'відео не збережено'; end if; end $$;
select pg_temp.be(null);
select shop_buyer_chat_send('irakvit', '11111111-1111-1111-1111-111111111111', 'Чи є плед іншого кольору?');
select pg_temp.must_fail($$select shop_chat_send('х')$$, 'покупець пише як постачальник');
do $$ begin if jsonb_array_length(shop_buyer_chat('11111111-1111-1111-1111-111111111111')) <> 1 or jsonb_array_length(shop_buyer_chat('22222222-2222-2222-2222-222222222222')) <> 0 then raise exception 'чат покупця неправильний'; end if; end $$;
select pg_temp.be('owner@test.local');
do $$ begin if (select count(*) from shop_messages where not read_by_team and not from_team) <> 2 then raise exception 'власник не бачить непрочитаних'; end if; end $$;


-- 11. старт без сайту постачальників: власник сам замовляє, продавець для покупців — його ФОП
select pg_temp.be('owner@test.local');
update shop_settings set seller_name = 'ФОП Тест Власник';
insert into shop_suppliers(name, contact, order_url) values ('Оптовик без ФОП', '@opt', 'https://opt.example');
select pg_temp.must_fail($$insert into shop_suppliers(name, order_url) values ('x', 'http://x')$$, 'сайт постачальника без https');
reset role;
select set_config('t.slug', (select s.slug from shop_shops s join shop_offers o on o.shop_id = s.id and o.status = 'live' where s.status = 'active' limit 1), false);
select set_config('t.parcel', (select id::text from shop_parcels where status = 'new' limit 1), false);
select pg_temp.be(null);
select pg_temp.must_fail($$select * from shop_settings$$, 'анонім читає налаштування');
do $$ declare j jsonb := shop_public(current_setting('t.slug')); begin
  if j->'offers'->0->>'seller' <> 'ФОП Тест Власник' or j::text like '%ФОП Коваль%' then raise exception 'покупець бачить не того продавця: %', j->'offers'->0; end if;
end $$;
select pg_temp.be('manager@test.local');
update shop_parcels set status = 'ordered', supplier_order = 'A-1', ordered_by = 'manager@test.local' where id = current_setting('t.parcel')::uuid;
update shop_settings set seller_name = 'Хтось інший';
select pg_temp.must_fail($$update shop_parcels set status = 'lost' where id = current_setting('t.parcel')::uuid$$, 'невідомий стан посилки');
reset role;
do $$ begin
  if (select status from shop_parcels where id = current_setting('t.parcel')::uuid) <> 'ordered' then raise exception 'менеджер не позначив закупівлю'; end if;
  if (select seller_name from shop_settings) <> 'ФОП Тест Власник' then raise exception 'менеджер змінив продавця'; end if;
end $$;


-- 12. мінімальна націнка 35% (і її можна змінити в налаштуваннях)
select pg_temp.be('owner@test.local');
select pg_temp.must_fail($$insert into shop_offers(shop_id, product_id, price, reward) values ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000b1', 836, 100)$$, 'націнка менша за 35%');
select pg_temp.must_fail($$update shop_products set catalog_price = 836 where id = '00000000-0000-0000-0000-0000000000b1'$$, 'каталог з націнкою менше 35%');
update shop_products set catalog_price = 837 where id = '00000000-0000-0000-0000-0000000000b1';
update shop_settings set min_markup = 0.5;
select pg_temp.must_fail($$update shop_products set catalog_price = 900 where id = '00000000-0000-0000-0000-0000000000b1'$$, 'каталог з націнкою менше 50%');
update shop_products set supplier_price = 700 where id = '00000000-0000-0000-0000-0000000000b1'; -- зміна закупки не ламає збереження, ціну каталогу перевіряють, коли її міняють
update shop_settings set min_markup = 0.35;
update shop_products set supplier_price = 620, catalog_price = 990 where id = '00000000-0000-0000-0000-0000000000b1';
do $$ begin if shop_min_price(620) <> 837 or shop_min_price(100) <> 300 then raise exception 'найнижча ціна рахується неправильно'; end if; end $$;


-- 13. аналітика й щотижневі виплати інфлюенсерам
-- новий інфлюенсер магазину marta (після заміни в розділі 9) погоджує товар, і покупець замовляє
select pg_temp.be('olena@test.local');
select shop_inf_accept() where (shop_inf_dash()->'shop'->>'status') = 'invited';
select shop_inf_offer('00000000-0000-0000-0000-0000000000d1', true);
select pg_temp.be(null);
select shop_place_order('marta', '[{"offer":"00000000-0000-0000-0000-0000000000d1","qty":1}]', 'Тарас Бондар', '+380501112233', 'Львів, відділення 3');
reset role;
select set_config('t.order', (select o.id::text from shop_orders o join shop_members m on m.email = o.influencer_email and m.ref_id = o.shop_id and m.role = 'influencer' order by o.created_at desc limit 1), false);
select set_config('t.shop', (select shop_id::text from shop_orders where id = current_setting('t.order')::uuid), false);
select set_config('t.inf', (select influencer_email from shop_orders where id = current_setting('t.order')::uuid), false);
update shop_parcels set status = 'got', got_at = now() - interval '15 days' where order_id = current_setting('t.order')::uuid;
select pg_temp.be(current_setting('t.inf'));
do $$ declare d jsonb := shop_inf_dash(); st jsonb := shop_inf_stats(28); begin
  if not exists (select 1 from jsonb_array_elements(d->'orders') x where (x->>'ready')::boolean and not (x->>'paid')::boolean) then raise exception 'немає замовлення до виплати: %', d->'orders'; end if;
  if jsonb_array_length(st) <> 28 or (select sum((x->>'orders')::int) from jsonb_array_elements(st) x) < 1 then raise exception 'графік інфлюенсера неправильний'; end if;
  if jsonb_array_length(shop_inf_stats(5000)) <> 365 then raise exception 'період не обмежено'; end if;
end $$;
select pg_temp.must_fail($$select shop_own_payout(current_setting('t.shop')::uuid, current_setting('t.inf'), '')$$, 'інфлюенсер сам собі виплачує');
select pg_temp.be('manager@test.local');
select pg_temp.must_fail($$select shop_own_payout(current_setting('t.shop')::uuid, current_setting('t.inf'), '')$$, 'менеджер позначає виплату');
select pg_temp.be('owner@test.local');
do $$ declare r jsonb := shop_own_payout(current_setting('t.shop')::uuid, current_setting('t.inf'), 'тест'); begin
  if (r->>'amount')::int <= 0 then raise exception 'виплата без суми'; end if;
end $$;
select pg_temp.must_fail($$select shop_own_payout(current_setting('t.shop')::uuid, current_setting('t.inf'), '')$$, 'подвійна виплата');
select pg_temp.be(current_setting('t.inf'));
do $$ begin
  if jsonb_array_length(shop_inf_payouts()) <> 1 then raise exception 'інфлюенсер не бачить виплати'; end if;
  if not exists (select 1 from jsonb_array_elements(shop_inf_dash()->'orders') x where (x->>'paid')::boolean) then raise exception 'замовлення не позначене виплаченим'; end if;
end $$;
select pg_temp.be('newinf@test.local');
do $$ begin if jsonb_array_length(shop_inf_payouts()) <> 0 then raise exception 'чужі виплати видно'; end if; end $$;
select pg_temp.be(null);
select pg_temp.must_fail($$select * from shop_payouts$$, 'анонім читає виплати');

reset role;
select 'УСІ ПЕРЕВІРКИ ПРОЙШЛИ' as result;
