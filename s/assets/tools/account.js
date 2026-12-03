// Account: sign in / out with the existing YuVi account. Balance and subscriptions are not active in this new section yet.
import { h, L, BASE, auth } from "../core.js";

export async function mount(root) {
  const box = h("div", { class: "tool" }); root.append(box);
  const draw = () => {
    if (auth.user) {
      box.replaceChildren(
        h("p", {}, L("Signed in as ", "Ви увійшли як "), h("b", {}, auth.user.email || "—")),
        auth.owner ? h("p", {}, h("a", { class: "btn primary", style: "display:inline-flex;align-items:center", href: BASE + "owner/" }, L("Open owner cabinet", "Відкрити кабінет власника"))) : null,
        h("h3", {}, L("Balance and subscription", "Баланс і підписка")),
        h("p", { class: "note" }, L("Coming to this new section. No payments are taken here yet. Your existing balance and payments on the main YuVi site are unchanged.",
          "Скоро в цьому новому розділі. Тут поки що не приймаються платежі. Ваш наявний баланс і платежі на основному сайті YuVi не змінювалися.")),
        h("p", {}, h("a", { href: "/" }, L("Main YuVi site →", "Основний сайт YuVi →"))),
        h("button", { class: "btn", onclick: async () => { await auth.signOut(); draw(); } }, L("Sign out", "Вийти")));
      return;
    }
    const email = h("input", { type: "email", autocomplete: "username", required: true, style: "width:100%" });
    const pass = h("input", { type: "password", autocomplete: "current-password", required: true, style: "width:100%" });
    const err = h("p", { class: "err", role: "alert" });
    const form = h("form", { onsubmit: async e => {
      e.preventDefault(); err.textContent = ""; const b = form.querySelector("button"); b.disabled = true;
      try { await auth.signIn(email.value.trim(), pass.value); location.reload(); } catch (x) { err.textContent = x.message; b.disabled = false; }
    } }, h("label", {}, L("Email", "Пошта")), email, h("label", {}, L("Password", "Пароль")), pass, err,
      h("button", { class: "btn primary", style: "margin-top:12px" }, L("Sign in", "Увійти")));
    for (const i of [email, pass]) i.className = "", i.style.cssText = "width:100%;background:var(--field);border:1px solid var(--control-line);border-radius:12px;padding:10px 12px";
    box.replaceChildren(h("p", { class: "note" }, L("Free tools work without an account. Sign in with your existing YuVi account.", "Безкоштовні інструменти працюють без акаунта. Увійдіть наявним акаунтом YuVi.")), form,
      h("p", { class: "note" }, L("No account or forgot the password? Use the main site: ", "Немає акаунта чи забули пароль? Скористайтеся основним сайтом: "), h("a", { href: "/" }, "studio.yuvi.life")));
  };
  draw();
}
