// YUVI-MP-003 Order Check — UI (R2). Only DOM + local File API. All text goes in through textContent, never HTML strings.
// Transactional state: any change to files, text, columns, currency or policy cancels the shown report and disables export.
import { reconcile, parseCSV, checkHeader, detectColumns, ordersReportCSV, paymentsReportCSV, formatMinor, STATUS_UA, BUCKET_UA, CERTAINTY_UA, ENGINE_VERSION, LIMITS } from "./engine.js";
import { DEMO_ORDERS, DEMO_PAYMENTS } from "./demo/demo.js";

const $ = id => document.getElementById(id);
const MAX_BYTES = 5_000_000, PAGE = 100;
const state = { orders: "", payments: "", result: null, gen: 0, resultGen: -1, filter: "review", readTok: { orders: 0, payments: 0 }, shown: { orders: PAGE, pay: PAGE, err: PAGE } };
const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); Object.assign(e, props); for (const k of kids) e.append(k); return e; };
const OK = new Set(["EXACT", "MATCHED"]), WARN = new Set(["PARTIAL", "OVERPAID", "FULLY_RETURNED", "POSSIBLE_MATCH", "NOT_SETTLED", "NO_PAYMENT"]);
const cls = s => (OK.has(s) ? "s-ok" : WARN.has(s) ? "s-warn" : "s-bad");
const ORDER_FIELDS = [["order_id", "ID замовлення"], ["amount", "Сума"], ["currency", "Валюта"]];
const PAY_FIELDS = [["payment_id", "ID платежу"], ["reference", "ID замовлення"], ["amount", "Сума"], ["currency", "Валюта"], ["type", "Тип (оплата/повернення)"], ["status", "Статус"], ["date", "Дата"]];
const attention = o => o.certainty !== "WITHIN_FILES" || o.status !== "EXACT";

$("ver").textContent = ENGINE_VERSION;
function showErr(msg) { $("err").textContent = msg || ""; $("err").hidden = !msg; }
const current = () => state.result && state.resultGen === state.gen;
function setExport() { for (const id of ["saveOrders", "savePayments", "showText"]) $(id).disabled = !current(); }

// Any input change: new generation, old report is dropped from screen and from export.
function invalidate(reason) {
  state.gen++;
  if (state.result) $("stale").hidden = false;
  state.result = null; $("out").hidden = true; $("reportText").hidden = true; $("reportText").value = ""; $("saveNote").hidden = true;
  setExport();
  if (reason !== "keep-error") showErr("");
}

async function readFile(input, key) {
  const tok = ++state.readTok[key];
  invalidate();
  const f = input.files?.[0];
  if (!f) { state[key] = ""; $(key + "Text").value = ""; refreshMapping(); return; }
  if (f.size > MAX_BYTES) { state[key] = ""; $(key + "Text").value = ""; input.value = ""; refreshMapping(); showErr(`Файл ${f.name} більший за 5 МБ`); return; }
  $("run").disabled = true;
  let text;
  try { text = await f.text(); } catch { if (tok === state.readTok[key]) showErr(`Не вдалося прочитати ${f.name}`); return; }
  if (tok !== state.readTok[key]) return; // a newer file/text replaced this one while reading
  state[key] = text; $(key + "Text").value = text;
  refreshMapping();
}
$("ordersFile").addEventListener("change", e => readFile(e.target, "orders"));
$("paymentsFile").addEventListener("change", e => readFile(e.target, "payments"));
for (const key of ["orders", "payments"]) $(key + "Text").addEventListener("input", e => {
  state.readTok[key]++; // cancels any file read still in flight for this side
  $(key + "File").value = "";
  invalidate(); state[key] = e.target.value; refreshMapping();
});
for (const id of ["defCcy", "emptyStatus", "negativeAmount"]) { $(id).addEventListener("input", () => invalidate()); $(id).addEventListener("change", () => invalidate()); }
$("demo").addEventListener("click", () => {
  state.readTok.orders++; state.readTok.payments++;
  $("ordersFile").value = ""; $("paymentsFile").value = "";
  invalidate();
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
    sel.addEventListener("change", () => invalidate());
    box.append(el("label", { htmlFor: sel.id, textContent: label }), sel);
  }
}
const readMap = boxId => Object.fromEntries([...$(boxId).querySelectorAll("select")].map(s => [s.dataset.key, Number(s.value)]));

function refreshMapping() {
  const ready = state.orders.trim() && state.payments.trim();
  $("run").disabled = true; $("mapCard").hidden = true;
  if (!ready) return;
  for (const [k, label] of [["orders", "Замовлення"], ["payments", "Оплати"]]) {
    if (state[k].length > LIMITS.maxChars) { showErr(`${label}: текст більший за 5 МБ`); return; }
  }
  try {
    const oh = parseCSV(state.orders).rows[0] || [], ph = parseCSV(state.payments).rows[0] || [];
    checkHeader(oh, "Замовлення"); checkHeader(ph, "Оплати");
    mappingBlock($("ordersMap"), "Замовлення", oh, ORDER_FIELDS, detectColumns(oh, "orders"));
    mappingBlock($("paymentsMap"), "Оплати", ph, PAY_FIELDS, detectColumns(ph, "payments"));
    $("mapCard").hidden = false; $("run").disabled = false; showErr("");
  } catch (e) { showErr(e.message); }
}

function run() {
  const gen = state.gen;
  showErr(""); $("stale").hidden = true;
  let res;
  try {
    res = reconcile(state.orders, state.payments, { ordersMap: readMap("ordersMap"), paymentsMap: readMap("paymentsMap"),
      defaultCurrency: $("defCcy").value.trim() || undefined, emptyStatus: $("emptyStatus").value, negativeAmount: $("negativeAmount").value });
  } catch (e) { state.result = null; $("out").hidden = true; setExport(); showErr(e.message); return; }
  if (gen !== state.gen) return;
  state.result = res; state.resultGen = gen; state.shown = { orders: PAGE, pay: PAGE, err: PAGE };
  render(); setExport(); $("out").hidden = false; $("out").scrollIntoView({ behavior: "smooth", block: "start" });
}
$("run").addEventListener("click", run);

function table(tbl, key, head, rows) {
  tbl.replaceChildren();
  const more = document.querySelector(`.more[data-t="${key}"]`);
  if (!rows.length) { tbl.append(el("caption", { className: "empty", textContent: "Немає записів" })); more.hidden = true; return; }
  const n = Math.min(rows.length, state.shown[key]);
  tbl.append(el("thead", {}, el("tr", {}, ...head.map(h => el("th", { textContent: h })))));
  const tb = el("tbody");
  for (const r of rows.slice(0, n)) tb.append(el("tr", {}, ...r.map(c => c instanceof Node ? el("td", {}, c) : el("td", { textContent: String(c), className: typeof c === "string" && /^-?\d[\d.]*$/.test(c) ? "num" : "" }))));
  tbl.append(tb);
  more.hidden = n >= rows.length; more.textContent = `Показати ще (показано ${n} з ${rows.length})`;
}
const chip = (status, n) => el("span", { className: "chip " + cls(status), textContent: n === undefined ? STATUS_UA[status] || status : `${STATUS_UA[status] || status}: ${n}` });
const txt = t => el("span", { textContent: t });

function render() {
  const r = state.result, s = r.summary;
  $("summary").replaceChildren(
    el("p", { textContent: `Визначено в межах файлів: ${s.final} з ${r.orders.length} замовлень. Обмежено реєстром: ${s.limited}. Потрібна перевірка: ${s.review}. Рядків з помилками: ${s.rowErrors}.` }),
    ...(r.register.limited ? [el("p", { className: "err", textContent: `Реєстр оплат має рядки без прив’язки (рядки ${r.register.limitingLines.join(", ")}): висновки для ${r.register.limitedAll ? "усіх замовлень" : "замовлень у " + r.register.limitedCurrencies.join(", ")} обмежені.` })] : []),
    el("p", { className: "muted", textContent: `Рядків: замовлення ${s.orderRows}, оплати ${s.paymentRows}. Оплати: враховано ${s.bucketCount.counted || 0}, невизначено ${s.bucketCount.uncertain || 0}, виключено ${s.bucketCount.excluded || 0}, не прив’язано ${s.bucketCount.unlinked || 0}${s.unknownAmountRows ? `, з невідомою сумою ${s.unknownAmountRows}` : ""}.` }),
    el("p", { className: "note", textContent: r.disclaimer }),
    el("details", {}, el("summary", { textContent: "Як читаються тип, знак і статус (діє для цього звіту)" }), el("ul", {}, ...r.semantics.map(t => el("li", { textContent: t })))),
    el("div", { className: "chips" }, ...Object.entries(s.orderStatus).map(([k, v]) => chip(k, v))),
    el("div", { className: "chips" }, ...Object.entries(s.paymentStatus).map(([k, v]) => chip(k, v))));
  const tbl = el("table");
  $("totals").replaceChildren(el("h3", { className: "muted", textContent: "Арифметика рядків оплат за валютами (не доказ оплати)" }), el("div", { className: "scroll" }, tbl));
  tbl.append(el("thead", {}, el("tr", {}, ...["Валюта", "До сплати", "Рядки +", "Рядки −", "Враховано", "Невизначено", "Виключено", "Не прив’язано", "Рядки сходяться"].map(h => el("th", { textContent: h })))));
  const tb = el("tbody");
  for (const t of r.totals) tb.append(el("tr", {}, ...[t.currency, ...["ordersDue", "rowsPlus", "rowsMinus", "counted", "uncertain", "excluded", "unlinked"].map(k => formatMinor(t[k], t.currency)), t.rowsBalanceOk ? "так" : "ні"].map(c => el("td", { textContent: c, className: /^-?\d/.test(c) ? "num" : "" }))));
  tbl.append(tb);
  renderOrders();
  const pays = r.payments.filter(p => p.bucket !== "counted");
  table($("payTbl"), "pay", ["Рядок", "ID платежу", "Замовлення", "Сума", "Валюта", "Група", "Стан", "Пояснення"],
    pays.map(p => [p.line, p.payment_id, p.ref, p.amount === null || !p.currency ? "?" : formatMinor(p.amount, p.currency), p.currency || "?", BUCKET_UA[p.bucket], chip(p.status), txt(p.note)]));
  table($("errTbl"), "err", ["Файл", "Рядок", "ID", "Проблема"], r.rowErrors.map(e => [e.file === "orders" ? "замовлення" : "оплати", e.line, e.id, e.issues.join(", ")]));
}
function renderOrders() {
  const r = state.result;
  const list = state.filter === "all" ? r.orders : r.orders.filter(attention);
  table($("ordersTbl"), "orders", ["Рядок", "ID", "Валюта", "До сплати", "Враховано нетто", "Повернено", "Різниця", "Невизначено", "Стан", "Визначеність", "За врахованими рядками", "Примітка"],
    list.map(o => [o.line, o.id, o.currency, formatMinor(o.due, o.currency), formatMinor(o.net, o.currency), formatMinor(o.refunded, o.currency), formatMinor(o.diff, o.currency),
      formatMinor(o.uncertain, o.currency) + (o.uncertainOther ? ` + ${o.uncertainOther} рядк. з невідомою сумою/валютою` : ""), chip(o.status), CERTAINTY_UA[o.certainty], o.basis ? STATUS_UA[o.basis] : "", txt(o.note)]));
}
for (const b of document.querySelectorAll(".tabs button")) b.addEventListener("click", () => {
  if (!current()) return;
  state.filter = b.dataset.f; state.shown.orders = PAGE;
  for (const x of document.querySelectorAll(".tabs button")) x.classList.toggle("on", x === b);
  renderOrders();
});
for (const b of document.querySelectorAll(".more")) b.addEventListener("click", () => {
  if (!current()) return;
  state.shown[b.dataset.t] += PAGE;
  if (b.dataset.t === "orders") renderOrders(); else render();
});

// Contract yuvi.mp/v0.1 §5: a[download] only. Nothing is ever sent to another window.
function save(name, mime, text) {
  try {
    const url = URL.createObjectURL(new Blob([new TextEncoder().encode(text)], { type: mime }));
    const a = el("a", { href: url, download: name }); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  } catch { /* blocked: the text view still works */ }
  $("saveNote").textContent = `Якщо файл ${name} не з’явився у «Завантаженнях» (у вбудованому перегляді завантаження блокуються) — натисніть «Показати як текст» і скопіюйте.`;
  $("saveNote").hidden = false;
}
const stamp = () => { const d = new Date(); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`; };
$("saveOrders").addEventListener("click", () => { if (current()) save(`order-check-orders-${stamp()}.csv`, "text/csv;charset=utf-8", ordersReportCSV(state.result)); });
$("savePayments").addEventListener("click", () => { if (current()) save(`order-check-payments-${stamp()}.csv`, "text/csv;charset=utf-8", paymentsReportCSV(state.result)); });
$("showText").addEventListener("click", () => {
  if (!current()) return;
  const t = $("reportText");
  t.value = (ordersReportCSV(state.result) + "\r\n" + paymentsReportCSV(state.result)).split("\uFEFF").join("");
  t.hidden = false; t.focus(); t.select();
});
