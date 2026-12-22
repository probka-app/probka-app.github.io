# YuVi Studio

Site: https://studio.yuvi.life (GitHub Pages from `main`).

Active site: `/s/` (sign-in, account, owner cabinet). `/` forwards to `/s/`; `paid.html` is the bank return page.
The old constructor and the R1 tools were retired by owner decision D-01 (2026-12-03/04); their code stays in the Git history.
`supabase/functions/` holds Edge Function sources; they are deployed separately and are not changed by the site.

## yuvi.life (головна платформи)

`portal/` is the main page of the YuVi platform for `yuvi.life`. It is a self-contained static site with relative links,
so it does not touch `/s/`, `CNAME` or studio.yuvi.life. GitHub Pages serves only one domain per repository, so
`yuvi.life` is served from this folder by Cloudflare Pages (owner's setup, see the PR): connect this repository,
framework preset "None", build command empty, build output directory `portal`, production branch `main`, then add
the custom domain `yuvi.life` (and `www.yuvi.life`). `portal/_headers` sets the security headers there.
The page is built in the approved APERTURE design: `portal/ds/` is a byte-for-byte copy of the design system from
Studio PR #41 (DS 0.3.0-aperture.7, commit cb25a18; hashes in `portal/ds/PIN.json`). Do not edit it here.
App icons in `portal/` are byte copies of the approved APERTURE YuVi mark from PR #41 (hashes and cache version in `portal/ICONS.json`).
Checks: `node --test tests/portal/portal.test.mjs`.

## Магазини інфлюенсерів: test.yuvi.life (перша робоча версія)

`shop/` — три сайти й магазини: сайт постачальників (`#/sup`), сайт інфлюенсерів (`#/inf`), закритий сайт керівництва (`#/team`)
і магазини інфлюенсерів (`#/s/<адреса>`). Окремий статичний сайт без збірки,
як `portal/`, не зачіпає `/s/` і studio.yuvi.life. Оплата поки **тестова**: замовлення позначається `test_paid`, гроші не рухаються.

- База: `supabase/migrations/20261222190000_shop_test.sql` , `20261222200000_shop_replace_influencer.sql` (заміна інфлюенсера: магазин і домен лишаються YuVi)
  і `20261222210000_shop_sites.sql` (заявки на реєстрацію, чат, каталог для інфлюенсерів, відео, менеджери) — окремі таблиці `shop_*` у тому самому проєкті Supabase, Studio не зачіпає.
  Власник керує всім через таблиці (RLS), інші ролі й покупці працюють лише через функції з перевіркою ролі:
  інфлюенсер не бачить ціни постачальника й частки YuVi, постачальник не бачить ціни сайту й винагороди.
  Ціна на сайті від 300 грн і з націнкою на закупку не менше 35% (змінюється в «Магазини» → «Мінімальна націнка»).
- Вхід кодом або посиланням з листа, без пароля. На сайтах постачальників і інфлюенсерів новий акаунт подає заявку,
  власник погоджує її на сайті керівництва. На сайт керівництва пускає лише власник (розділ «Доступ»): власник або менеджер.
- Чат: рядок унизу в кабінетах і в магазинах; усі повідомлення приходять у «Вхідні» сайту керівництва.
- Старт без сайту постачальників (`SITES_OFF` у `shop/config.js`): постачальник — запис у базі без входу,
  а власник чи менеджер замовляє товар у розділі «Закупівля» (кому, що, де замовити) і вписує ТТН.
  Продавцем для покупців показується ФОП власника (розділ «Магазини» → «Продавець для покупців»).
- Аналітика: графік відвідувань, замовлень, продажів і заробітку за 7, 28 або 90 днів у інфлюенсера, на сайті керівництва
  загалом і на сторінці кожного інфлюенсера.
- Виплати інфлюенсерам: винагорода стає до виплати, коли посилку вручено і минуло 14 днів; власник позначає виплату
  в розділі «Виплати», інфлюенсер бачить її в розділі «Гроші». Гроші переказуються поза сайтом.
- Адреси трьох сайтів у `shop/config.js` (`SITES`): lotsik.com (постачальники), storlyk.com (інфлюенсери), team.lotsik.com (керівництво).
  Поки домени не підключено, сайти відкриваються як `#/sup`, `#/inf`, `#/team`.
  Підключення, коли домени куплено: Cloudflare → Workers → проєкт магазинів → Settings → Domains → Add custom domain:
  `lotsik.com`, `www.lotsik.com`, `storlyk.com`, `www.storlyk.com`, `team.lotsik.com`;
  Supabase → Authentication → URL Configuration → Redirect URLs: `https://lotsik.com/**`, `https://storlyk.com/**`, `https://team.lotsik.com/**`.
- Адреси: `test.yuvi.life/#/s/<адреса>`; пізніше `<адреса>.yuvi.life` і власний домен магазину (`shop_shops.custom_domain`).
- Бібліотека supabase-js 2.45.4 лежить у `shop/vendor/` (MIT), щоб сторінка не тягнула скриптів з інших сайтів.

Кроки власника, коли вирішиш вмикати (нічого з цього не зроблено):
1. Supabase → SQL Editor: виконати міграцію, потім додати себе власником:
   `insert into public.shop_members(email, role) values ('<твоя пошта>', 'owner');`
2. Supabase → Authentication → URL Configuration: додати `https://test.yuvi.life/**` до Redirect URLs.
   Щоб у листі був і код, у шаблоні Magic Link можна додати `{{ .Token }}`; посилання з листа працює й без цього.
3. Cloudflare → Workers & Pages → Create application → імпорт цього репозиторію, назва проєкту `storlyk`,
   Build command порожня, Deploy command `npx wrangler deploy --assets=./shop --name=storlyk --compatibility-date=2026-12-01`,
   потім Settings → Build → Branch control → Production branch `shop-test-v1` (поки зміни не злиті в main),
   Settings → Domains & Routes → Custom domain: `storlyk.com`, `www.storlyk.com`, `team.lotsik.com`, `lotsik.com`, `www.lotsik.com`.

Перевірки: `node --test tests/shop/shop.test.mjs`. Базу перевіряти на чистому Postgres, не на робочій:
`psql -f tests/shop/auth_stub.sql -f supabase/migrations/20261222190000_shop_test.sql -f supabase/migrations/20261222200000_shop_replace_influencer.sql -f supabase/migrations/20261222210000_shop_sites.sql -f tests/shop/scenario.sql`.
