// YUVI-MP-003 Order Check — UI. Only DOM + local File API. All text is inserted with textContent (no innerHTML).
import { reconcile, parseCSV, detectColumns, ordersReportCSV, paymentsReportCSV, formatMinor, STATUS_UA, ENGINE_VERSION } from "./engine.js";
import { DEMO_ORDERS, DEMO_PAYMENTS } from "./demo/demo.js";

const $ = id => document.getElementById(id);
const MAX_BYTES = 20_000_000;
const state = { orders: "", payments: "", result: null, filter: "review", textShown: null };
const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); Object.assign(e, props); for (const k of kids) e.append(k); return e; };
const STATUS_CLASS = { EXACT: "s-ok", MATCHED: "s-ok", PARTIAL: "s-warn", OVERPAID: "s-warn", FULLY_RETURNED: "s-warn", POSSIBLE_MATCH: "s-warn", NOT_SETTLED: "s-warn" };
const cls = s => STATUS_CLASS[s] || "s-bad";
const ORDER_FIELDS = [["order_id", "ID замовлення"], ["amount", "Сума"], ["currency", "Валюта"]];
const PAY_FIELDS = [["payment_id", "ID платежу"], ["reference", "ID замовлення"], ["amount", "Сума"], ["currency", "Валюта"], ["type", "Тип (оплата/повернення)"], ["status", "Статус"], ["date", "Дата"]];

$("ver").textContent = ENGINE_VERSION;

function showErr(msg) { $("err").textContent = msg; $("err").hidden = !msg; }

async function readFile(input, key) {
  const f = input.files?.[0]; if (!f) return;
  if (f.size > MAX_BYTES) { showErr(`Файл ${f.name} більший за 20 МБ`); input.value = ""; return; }
  state[key] = await f.text();
  $(key + "Text").value = state[key];
  refreshMapping();
}
$("ordersFile").addEventListener("change", e => readFile(e.target, "orders"));
$("paymentsFile").addEventListener("change", e => readFile(e.target, "payments"));
for (const key of ["orders", "payments"]) $(key + "Text").addEventListener("input", e => { state[key] = e.target.value; refreshMapping(); });
$("demo").addEventListener("click", () => {
  state.orders = DEMO_ORDERS; state.payments = DEMO_PAYMENTS;
  $("ordersText").value = DEMO_ORDERS; $("paymentsText").value = DEMO_PAYMENTS;
  refreshMapping(); run();
});

function mappingBlock(box, title, header, fields, detected) {
  box.replaceChildren(el("h3", { textContent: title, className: "muted" }));
  for (const [key, label] of fields) {
    const sel = el("select", { id: `map-${box.id}-${key}` });
    sel.dataset.key = key;
    sel.append(el("option", { value: "-1", textContent: "— немає —" }));
    header.forEach((h, i) => sel.append(el("option", { value: String(i), textContent: h || `(колонка ${i + 1})` })));
    sel.value = String(detected[key] ?? -1);
    box.append(el("label", { htmlFor: sel.id, textContent: label }), sel);
  }
}
function readMap(boxId) {
  const m = {}; for (const s of $(boxId).querySelectorAll("select")) m[s.dataset.key] = Number(s.value); return m;
}
function refreshMapping() {
  showErr("");
  const ready = state.orders.trim() && state.payments.trim();
  $("run").disabled = !ready;
  if (!ready) return;
  try {
    const oh = parseCSV(state.orders).rows[0] || [], ph = parseCSV(state.payments).rows[0] || [];
    mappingBlock($("ordersMap"), "Замовлення", oh, ORDER_FIELDS, detectColumns(oh, "orders"));
    mappingBlock($("paymentsMap"), "Оплати", ph, PAY_FIELDS, detectColumns(ph, "payments"));
    $("mapCard").hidden = false;
  } catch (e) { showErr(e.message); }
}

function run() {
  showErr("");
  try {
    state.result = reconcile(state.orders, state.payments, { ordersMap: readMap("ordersMap"), paymentsMap: readMap("paymentsMap"), defaultCurrency: $("defCcy").value.trim() || undefined });
  } catch (e) { $("out").hidden = true; showErr(e.message); return; }
  state.textShown = null; $("reportText").hidden = true; $("saveNote").hidden = true;
  render(); $("out").hidden = false; $("out").scrollIntoView({ behavior: "smooth", block: "start" });
}
$("run").addEventListener("click", run);

function table(tbl, head, rows) {
  tbl.replaceChildren();
  if (!rows.length) { tbl.append(el("caption", { className: "empty", textContent: "Немає записів" })); return; }
  tbl.append(el("thead", {}, el("tr", {}, ...head.map(h => el("th", { textContent: h })))));
  const tb = el("tbody");
  for (const r of rows) tb.append(el("tr", {}, ...r.map(c => c instanceof Node ? el("td", {}, c) : el("td", { textContent: String(c), className: typeof c === "string" && /^-?\d[\d.]*$/.test(c) ? "num" : "" }))));
  tbl.append(tb);
}
const chip = (status, n) => el("span", { className: "chip " + cls(status), textContent: n === undefined ? STATUS_UA[status] || status : `${STATUS_UA[status] || status}: ${n}` });
const note = t => el("span", { className: "", textContent: t });

function render() {
  const r = state.result, s = r.summary;
  const sum = $("summary"); sum.replaceChildren(
    el("p", { className: "muted", textContent: `Рядків: замовлення ${s.orderRows}, оплати ${s.paymentRows}. Не збіглися або потребують перевірки: ${r.orders.filter(attention).length} замовлень. Рядків з помилками: ${s.rowErrors}.` }),
    el("div", { className: "chips" }, ...Object.entries(s.orderStatus).map(([k, v]) => chip(k, v))),
    el("div", { className: "chips" }, ...Object.entries(s.paymentStatus).map(([k, v]) => chip(k, v))));
  const tt = $("totals"); tt.replaceChildren();
  const tbl = el("table"); tt.append(el("div", { className: "scroll" }, tbl));
  table(tbl, ["Валюта", "До сплати", "Надійшло", "Повернено", "Зіставлено (нетто)", "Не зіставлено (нетто)", "Баланс сум"],
    r.totals.map(t => [t.currency, formatMinor(t.ordersDue, t.currency), formatMinor(t.paymentsIn, t.currency), formatMinor(t.refundsOut, t.currency), formatMinor(t.matchedNet, t.currency), formatMinor(t.excludedNet, t.currency), t.conservationOk ? "✓ сходиться" : "✗ не сходиться"]));
  renderOrders();
  table($("payTbl"), ["Рядок", "ID платежу", "Замовлення", "Сума", "Валюта", "Стан", "Пояснення"],
    r.payments.filter(p => p.status !== "MATCHED" || p.note).map(p => [p.line, p.payment_id, p.ref, formatMinor(p.amount, p.currency), p.currency, chip(p.status), note(p.note)]));
  table($("errTbl"), ["Файл", "Рядок", "ID", "Проблема"],
    r.rowErrors.map(e => [e.file === "orders" ? "замовлення" : "оплати", e.line, e.id, e.issues.join(", ")]));
}
const attention = o => o.needsReview || o.status !== "EXACT";
function renderOrders() {
  const r = state.result;
  const list = state.filter === "all" ? r.orders : r.orders.filter(attention);
  table($("ordersTbl"), ["Рядок", "ID", "Валюта", "До сплати", "Оплачено", "Повернено", "Різниця", "Стан", "Примітка"],
    list.map(o => [o.line, o.id, o.currency, formatMinor(o.due, o.currency), formatMinor(o.paid, o.currency), formatMinor(o.refunded, o.currency), formatMinor(o.diff, o.currency), chip(o.status), note(o.note)]));
}
for (const b of document.querySelectorAll(".tabs button")) b.addEventListener("click", () => {
  state.filter = b.dataset.f; for (const x of document.querySelectorAll(".tabs button")) x.classList.toggle("on", x === b); renderOrders();
});

// Contract yuvi.mp/v0 §5: try a[download]; inside an iframe also post bytes to the parent (extension point only).
function save(name, mime, text) {
  const bytes = new TextEncoder().encode(text);
  try {
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    const a = el("a", { href: url, download: name }); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  } catch { /* blocked: fall through to text view */ }
  const framed = window.parent !== window;
  if (framed) { try { window.parent.postMessage({ type: "yuvi.mp.save/v0", name, mime, bytes }, "*"); } catch { /* ignore */ } }
  $("saveNote").textContent = framed ? "Якщо файл не з’явився (у вбудованому перегляді завантаження можуть бути заблоковані) — натисніть «Показати як текст» і скопіюйте." : `Файл ${name} збережено браузером (перевірте «Завантаження»).`;
  $("saveNote").hidden = false;
}
const stamp = () => new Date().toISOString().slice(0, 10).replace(/-/g, "");
$("saveOrders").addEventListener("click", () => save(`order-check-orders-${stamp()}.csv`, "text/csv;charset=utf-8", ordersReportCSV(state.result)));
$("savePayments").addEventListener("click", () => save(`order-check-payments-${stamp()}.csv`, "text/csv;charset=utf-8", paymentsReportCSV(state.result)));
$("showText").addEventListener("click", () => {
  const t = $("reportText");
  t.value = (ordersReportCSV(state.result) + "\r\n" + paymentsReportCSV(state.result)).replace(/﻿/g, "");
  t.hidden = false; t.focus(); t.select();
});
