// Account: sign in / out, register, forgotten password and new password (D-01a: these lived only in the old root page).
// D-01b: read-only subscription, payments and saved files (no payment is started here).
import { h, L, BASE, auth, fmtBytes } from "../core.js";

const FIELD = "width:100%;background:var(--field);border:1px solid var(--line);border-radius:12px;padding:10px 12px";
const flag = k => { try { return sessionStorage.getItem(k); } catch { return null; } };
const unflag = k => { try { sessionStorage.removeItem(k); } catch {} };
const input = (type, autocomplete) => h("input", { type, autocomplete, required: true, style: FIELD });

const money = k => (Number(k || 0) / 100).toFixed(2) + " ₴";
const day = d => d ? new Date(d).toLocaleDateString(L("en-GB", "uk-UA")) : "—";
const STATUS = { success: ["paid", "оплачено"], pending: ["waiting for the bank", "очікує банк"], created: ["waiting for the bank", "очікує банк"], failure: ["not paid", "не оплачено"], reversed: ["returned", "повернуто"] };
// read-only; when coming back from the bank, re-read a few times (the webhook may arrive a little later)
async function showBilling(el, tries) {
  for (let i = 0; ; i++) {
    let r; try { r = await auth.billing(); } catch (x) { el.replaceChildren(h("p", { class: "err" }, L("Could not load: ", "Не вдалося завантажити: ") + x.message)); return; }
    const active = r.sub && new Date(r.sub.current_period_end) > new Date();
    el.replaceChildren(
      h("p", {}, r.sub ? [L("Subscription: ", "Підписка: "), h("b", {}, active ? L("active until ", "діє до ") + day(r.sub.current_period_end) : L("ended ", "закінчилась ") + day(r.sub.current_period_end)),
        " · ", r.sub.auto_renew ? L("renews automatically", "продовжується автоматично") + (r.sub.card_mask ? " (" + r.sub.card_mask + ")" : "") : L("does not renew", "не продовжується")]
        : L("No subscription.", "Підписки немає.")),
      r.payments.length ? h("ul", { class: "note", "data-k": "payments" }, r.payments.map(p => h("li", {}, day(p.created_at) + " · " + money(p.amount_kop) + " · " +
        L(...(STATUS[p.reversed_at ? "reversed" : p.status] || [p.status, p.status])) + (p.product ? " · " + p.product : "") + (p.provider === "mock" ? L(" · test", " · тест") : ""))))
        : h("p", { class: "note" }, L("No payments.", "Оплат немає.")));
    if (i >= tries || r.payments.some(p => p.status === "success" && Date.now() - new Date(p.created_at) < 3600e3)) return;
    await new Promise(ok => setTimeout(ok, 10000));
  }
}
async function showFiles(el) {
  let fs; try { fs = await auth.files(); } catch (x) { el.replaceChildren(h("p", { class: "err" }, L("Could not load: ", "Не вдалося завантажити: ") + x.message)); return; }
  if (!fs.length) { el.replaceChildren(h("p", { class: "note" }, L("No saved files.", "Збережених файлів немає."))); return; }
  const err = h("p", { class: "err", role: "alert" });
  el.replaceChildren(h("ul", { "data-k": "files-list" }, fs.map(f => h("li", {}, h("a", { href: "#", onclick: async e => {
    e.preventDefault(); err.textContent = ""; try { location.assign(await f.link()); } catch (x) { err.textContent = x.message; } } }, f.name),
    h("span", { class: "note" }, " · " + fmtBytes(f.size) + " · " + day(f.at))))), err,
    h("p", { class: "note" }, L("Your files are kept as they were. A download link works for 10 minutes.", "Ваші файли збережено як були. Посилання на завантаження діє 10 хвилин.")));
}

export async function mount(root) {
  const box = h("div", { class: "tool" }); root.append(box);
  const put = (...k) => box.replaceChildren(...k.filter(x => x != null));   // a missing note must not render as "null"
  let mode = "signin", info = "";
  const linkErr = flag("ys.linkError"); if (linkErr) { unflag("ys.linkError"); info = L("The link did not work: ", "Посилання не спрацювало: ") + linkErr; }
  const go = m => { mode = m; info = ""; draw(); };
  const form = (fields, label, run) => {
    const err = h("p", { class: "err", role: "alert" });
    const b = h("button", { class: "btn primary", style: "margin-top:12px" }, label);
    const f = h("form", { onsubmit: async e => {
      e.preventDefault(); err.textContent = ""; b.disabled = true;
      try { await run(err); } catch (x) { err.textContent = x.message; }
      b.disabled = false;
    } }, ...fields, err, b);
    return f;
  };
  const pair = () => {
    const p1 = input("password", "new-password"), p2 = input("password", "new-password");
    const check = err => {
      if (p1.value.length < 8) { err.textContent = L("Password: at least 8 characters", "Пароль: щонайменше 8 символів"); return null; }
      if (p1.value !== p2.value) { err.textContent = L("Passwords do not match", "Паролі не збігаються"); return null; }
      return p1.value;
    };
    return { fields: [h("label", {}, L("New password", "Новий пароль")), p1, h("label", {}, L("Repeat the password", "Повторіть пароль")), p2], check };
  };
  const links = (...items) => h("p", { class: "note" }, ...items.flatMap((x, i) => [i ? " · " : "", h("a", { href: "#", onclick: e => { e.preventDefault(); go(x[0]); } }, x[1])]));

  const draw = () => {
    const note = info ? h("p", { class: "note", role: "status" }, info) : null;
    if (auth.user && flag("ys.recovery")) {                       // came from a password recovery letter
      const np = pair();
      put(h("h3", {}, L("Set a new password", "Задайте новий пароль")), note,
        form(np.fields, L("Save the password", "Зберегти пароль"), async err => {
          const p = np.check(err); if (!p) return;
          await auth.setPassword(p); info = L("Password changed.", "Пароль змінено."); draw();
        }));
      return;
    }
    if (auth.user) {
      const paid = flag("ys.paid");
      const paidNote = paid ? h("p", { class: "note", role: "status" }, L("You are back from the payment page. The bank confirms the payment to our server; the status below updates by itself in a minute or two.",
        "Ви повернулися зі сторінки оплати. Банк підтверджує оплату нашому серверу; статус нижче оновиться сам за хвилину-дві.")) : null;
      const billingBox = h("div", { "data-k": "billing" }, h("p", { class: "note" }, "…")), filesBox = h("div", { "data-k": "files" }, h("p", { class: "note" }, "…"));
      showBilling(billingBox, paid ? 6 : 0).then(() => unflag("ys.paid")); showFiles(filesBox);
      put(note,
        h("p", {}, L("Signed in as ", "Ви увійшли як "), h("b", {}, auth.user.email || "—")),
        auth.owner ? h("p", {}, h("a", { class: "btn primary", style: "display:inline-flex;align-items:center", href: BASE + "owner/" }, L("Open owner cabinet", "Відкрити кабінет власника"))) : null,
        paidNote,
        h("h3", {}, L("Subscription and payments", "Підписка й оплати")), billingBox,
        h("p", { class: "note" }, L("No payments are taken in this section. This only shows what is already recorded.",
          "У цьому розділі платежі не приймаються. Тут лише показано те, що вже записано.")),
        h("h3", {}, L("My files", "Мої файли")), filesBox,
        h("button", { class: "btn", onclick: async () => { await auth.signOut(); go("signin"); } }, L("Sign out", "Вийти")));
      return;
    }
    const email = input("email", "username");
    if (mode === "signup") {
      const np = pair();
      put(h("h3", {}, L("Create an account", "Створити акаунт")), note,
        form([h("label", {}, L("Email", "Пошта")), email, ...np.fields], L("Create account", "Створити акаунт"), async err => {
          const p = np.check(err); if (!p) return;
          const r = await auth.signUp(email.value.trim(), p);
          info = r.confirm ? L("Almost done: open the letter we sent to confirm the email.", "Майже готово: відкрийте лист, який ми надіслали, щоб підтвердити пошту.") : "";
          draw();
        }),
        links(["signin", L("I have an account", "Я вже маю акаунт")]));
      return;
    }
    if (mode === "reset") {
      put(h("h3", {}, L("Forgot the password", "Забули пароль")), note,
        form([h("label", {}, L("Email", "Пошта")), email], L("Send a link", "Надіслати посилання"), async () => {
          await auth.resetPassword(email.value.trim());
          info = L("If this email is registered, a link to set a new password is on its way.", "Якщо ця пошта зареєстрована, на неї надіслано посилання для нового пароля."); draw();
        }),
        links(["signin", L("Back to sign in", "Назад до входу")]));
      return;
    }
    const pass = input("password", "current-password");
    put(h("p", { class: "note" }, L("Free tools work without an account.", "Безкоштовні інструменти працюють без акаунта.")), note,
      form([h("label", {}, L("Email", "Пошта")), email, h("label", {}, L("Password", "Пароль")), pass], L("Sign in", "Увійти"), async () => {
        await auth.signIn(email.value.trim(), pass.value); location.reload();
      }),
      links(["signup", L("Create an account", "Створити акаунт")], ["reset", L("Forgot the password?", "Забули пароль?")]));
  };
  draw();
}
