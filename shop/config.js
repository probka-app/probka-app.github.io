// Публічна адреса й публічний ключ Supabase, ті самі, що на studio.yuvi.life (s/assets/core.js).
// Ключ публічний: доступ обмежують правила бази (RLS) і функції з перевірками ролей.
export const CFG = {
  url: "https://zgkrtlpgozqjrmxbksld.supabase.co",
  key: "sb_publishable_LN1adXgbzo154fccPDcMpA_f5L9-rlm",
};

// Адреси трьох сайтів (власник вибрав 22.12). Доки домени не підключено до Cloudflare, сайти відкриваються як #/sup, #/inf, #/team.
export const SITES = {
  suppliers: "lotsik.com",
  influencers: "storlyk.com",
  team: "team.lotsik.com",
};

// Сайти, які поки вимкнено. 22.12 власник вирішив: на старті сам замовляє в постачальників, тож сайт постачальників пізніше.
export const SITES_OFF = ["sup"];
