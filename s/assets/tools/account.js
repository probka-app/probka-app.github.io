// Account: sign in / out, register, forgotten password and new password (D-01a: these lived only in the old root page).
// Balance and subscriptions are not active in this new section yet.
import { h, L, BASE, auth } from "../core.js";

const FIELD = "width:100%;background:var(--field);border:1px solid var(--line);border-radius:12px;padding:10px 12px";
const flag = k => { try { return sessionStorage.getItem(k); } catch { return null; } };
const unflag = k => { try { sessionStorage.removeItem(k); } catch {} };
const input = (type, autocomplete) => h("input", { type, autocomplete, required: true, style: FIELD });

export async function mount(root) {
  const box = h("div", { class: "tool" }); root.append(box);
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
      box.replaceChildren(h("h3", {}, L("Set a new password", "Задайте новий пароль")), note,
        form(np.fields, L("Save the password", "Зберегти пароль"), async err => {
          const p = np.check(err); if (!p) return;
          await auth.setPassword(p); info = L("Password changed.", "Пароль змінено."); draw();
        }));
      return;
    }
    if (auth.user) {
      box.replaceChildren(note,
        h("p", {}, L("Signed in as ", "Ви увійшли як "), h("b", {}, auth.user.email || "—")),
        auth.owner ? h("p", {}, h("a", { class: "btn primary", style: "display:inline-flex;align-items:center", href: BASE + "owner/" }, L("Open owner cabinet", "Відкрити кабінет власника"))) : null,
        h("h3", {}, L("Balance and subscription", "Баланс і підписка")),
        h("p", { class: "note" }, L("Coming to this new section. No payments are taken here yet. Your existing balance and payments are unchanged.",
          "Скоро в цьому новому розділі. Тут поки що не приймаються платежі. Ваш наявний баланс і платежі не змінювалися.")),
        h("button", { class: "btn", onclick: async () => { await auth.signOut(); go("signin"); } }, L("Sign out", "Вийти")));
      return;
    }
    const email = input("email", "username");
    if (mode === "signup") {
      const np = pair();
      box.replaceChildren(h("h3", {}, L("Create an account", "Створити акаунт")), note,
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
      box.replaceChildren(h("h3", {}, L("Forgot the password", "Забули пароль")), note,
        form([h("label", {}, L("Email", "Пошта")), email], L("Send a link", "Надіслати посилання"), async () => {
          await auth.resetPassword(email.value.trim());
          info = L("If this email is registered, a link to set a new password is on its way.", "Якщо ця пошта зареєстрована, на неї надіслано посилання для нового пароля."); draw();
        }),
        links(["signin", L("Back to sign in", "Назад до входу")]));
      return;
    }
    const pass = input("password", "current-password");
    box.replaceChildren(h("p", { class: "note" }, L("Free tools work without an account.", "Безкоштовні інструменти працюють без акаунта.")), note,
      form([h("label", {}, L("Email", "Пошта")), email, h("label", {}, L("Password", "Пароль")), pass], L("Sign in", "Увійти"), async () => {
        await auth.signIn(email.value.trim(), pass.value); location.reload();
      }),
      links(["signup", L("Create an account", "Створити акаунт")], ["reset", L("Forgot the password?", "Забули пароль?")]));
  };
  draw();
}
