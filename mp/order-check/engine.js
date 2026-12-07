// YUVI-MP-003 Order Check — reconciliation engine.
// Pure ES module: no DOM, no network, no AI, no dependencies. Runs in the browser and in Node.
// Money is held as BigInt minor units (kopecks/cents); nothing is ever rounded or converted between currencies.
// Output is a technical match of two files. It is not an accounting or legal determination.

export const ENGINE_VERSION = "0.1.0";

// ---------- CSV parsing (RFC 4180 + BOM + delimiter detection) ----------

export function detectDelimiter(text) {
  const firstLine = text.replace(/^﻿/, "").split(/\r?\n/, 1)[0] || "";
  let best = ",", bestCount = -1;
  for (const d of [",", ";", "\t", "|"]) {
    let n = 0, q = false;
    for (const ch of firstLine) { if (ch === '"') q = !q; else if (!q && ch === d) n++; }
    if (n > bestCount) { best = d; bestCount = n; }
  }
  return best;
}

export function parseCSV(text, delimiter) {
  if (typeof text !== "string") throw new TypeError("CSV text expected");
  text = text.replace(/^﻿/, "");
  const d = delimiter || detectDelimiter(text);
  const rows = []; let row = [], field = "", i = 0, q = false, quotedField = false;
  const pushField = () => { row.push(field); field = ""; quotedField = false; };
  const pushRow = () => { pushField(); if (!(row.length === 1 && row[0] === "")) rows.push(row); row = []; };
  while (i < text.length) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i += 2; continue; } q = false; i++; continue; }
      field += ch; i++; continue;
    }
    if (ch === '"' && field === "" && !quotedField) { q = true; quotedField = true; i++; continue; }
    if (ch === d) { pushField(); i++; continue; }
    if (ch === "\r") { if (text[i + 1] === "\n") i++; pushRow(); i++; continue; }
    if (ch === "\n") { pushRow(); i++; continue; }
    field += ch; i++;
  }
  if (q) throw new Error("CSV: незакриті лапки");
  if (field !== "" || row.length) pushRow();
  return { delimiter: d, rows };
}

// ---------- Column detection ----------

const ALIASES = {
  order_id: ["order_id", "order", "order id", "orderid", "order_no", "order number", "id", "номер", "номер замовлення", "замовлення", "id замовлення", "invoice", "invoice_id", "рахунок", "номер рахунку"],
  amount: ["amount", "total", "sum", "сума", "сума замовлення", "сума оплати", "до сплати", "value"],
  currency: ["currency", "curr", "валюта", "ccy"],
  payment_id: ["payment_id", "payment id", "transaction_id", "transaction", "txn", "txn_id", "id платежу", "номер платежу", "id оплати", "транзакція"],
  reference: ["order_id", "order", "order id", "reference", "ref", "invoice", "invoice_id", "номер замовлення", "замовлення", "призначення", "рахунок", "номер рахунку"],
  type: ["type", "kind", "тип", "операція", "вид"],
  status: ["status", "state", "статус"],
  date: ["date", "дата", "paid_at", "created_at", "дата оплати"],
};
const norm = s => String(s).trim().toLowerCase().replace(/\s+/g, " ");

export function detectColumns(header, kind) {
  const want = kind === "orders" ? ["order_id", "amount", "currency"] : ["payment_id", "reference", "amount", "currency", "type", "status", "date"];
  const h = header.map(norm), used = new Set(), map = {};
  for (const key of want) {
    const idx = ALIASES[key].map(a => h.indexOf(a)).find(i => i >= 0 && !used.has(i));
    map[key] = idx === undefined ? -1 : idx;
    if (map[key] >= 0) used.add(map[key]);
  }
  return map;
}

// ---------- Money ----------

const MINOR_UNITS = { JPY: 0, KRW: 0, VND: 0, CLP: 0, ISK: 0, BHD: 3, KWD: 3, JOD: 3, OMR: 3, TND: 3, LYD: 3, IQD: 3 };
export const minorUnits = ccy => (ccy in MINOR_UNITS ? MINOR_UNITS[ccy] : 2);
const CURRENCY_SYNONYMS = { "₴": "UAH", "ГРН": "UAH", "ГРН.": "UAH", "€": "EUR", "ЄВРО": "EUR", "ЗЛ": "PLN", "ZŁ": "PLN" };

export function parseCurrency(raw) {
  const s = String(raw ?? "").trim().toUpperCase();
  if (!s) return { ok: false, reason: "MISSING_CURRENCY" };
  const c = CURRENCY_SYNONYMS[s] || s;
  if (!/^[A-Z]{3}$/.test(c)) return { ok: false, reason: "INVALID_CURRENCY" };
  return { ok: true, value: c };
}

// Exact decimal string -> BigInt minor units. Refuses anything that would need rounding or guessing.
export function parseAmount(raw, ccy) {
  let s = String(raw ?? "").trim();
  if (!s) return { ok: false, reason: "MISSING_AMOUNT" };
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1).trim(); }
  if (s.startsWith("-") || s.startsWith("−")) { neg = !neg; s = s.slice(1).trim(); }
  else if (s.startsWith("+")) s = s.slice(1).trim();
  s = s.replace(/[\s  '’]/g, "");
  if (!/^[0-9.,]+$/.test(s) || !/[0-9]/.test(s)) return { ok: false, reason: "INVALID_AMOUNT" };
  const dots = (s.match(/\./g) || []).length, commas = (s.match(/,/g) || []).length;
  let intPart, frac = "";
  if (dots && commas) {
    const dec = s.lastIndexOf(".") > s.lastIndexOf(",") ? "." : ",";
    const thou = dec === "." ? "," : ".";
    if ((s.match(dec === "." ? /\./g : /,/g) || []).length > 1) return { ok: false, reason: "INVALID_AMOUNT" };
    const [a, b] = s.split(dec);
    if (!/^\d{1,3}([.,]\d{3})*$/.test(a) || a.includes(dec)) return { ok: false, reason: "INVALID_AMOUNT" };
    intPart = a.split(thou).join(""); frac = b;
  } else if (dots + commas === 0) {
    intPart = s;
  } else {
    const sep = dots ? "." : ",", parts = s.split(sep);
    if (parts.length > 2) {
      if (!parts.slice(1).every(p => p.length === 3) || parts[0].length < 1 || parts[0].length > 3) return { ok: false, reason: "INVALID_AMOUNT" };
      intPart = parts.join("");
    } else {
      // single separator: exactly 3 digits after it is ambiguous (1,234 = 1234 or 1.234?) — never guess
      if (parts[1].length === 3 && minorUnits(ccy) !== 3) return { ok: false, reason: "AMBIGUOUS_AMOUNT" };
      intPart = parts[0] || "0"; frac = parts[1];
    }
  }
  if (!/^\d+$/.test(intPart) || !/^\d*$/.test(frac)) return { ok: false, reason: "INVALID_AMOUNT" };
  const mu = minorUnits(ccy);
  const fracTrim = frac.replace(/0+$/, "");
  if (fracTrim.length > mu) return { ok: false, reason: "PRECISION_EXCEEDS_CURRENCY" };
  const minor = BigInt(intPart + fracTrim.padEnd(mu, "0") || "0");
  return { ok: true, value: neg ? -minor : minor };
}

export function formatMinor(v, ccy) {
  const mu = minorUnits(ccy), neg = v < 0n, a = neg ? -v : v;
  if (mu === 0) return (neg ? "-" : "") + a.toString();
  const s = a.toString().padStart(mu + 1, "0");
  return (neg ? "-" : "") + s.slice(0, -mu) + "." + s.slice(-mu);
}

// ---------- Classification vocab ----------

const REFUND_WORDS = new Set(["refund", "return", "chargeback", "reversal", "повернення", "повернення коштів", "відшкодування", "refunded"]);
const PAYMENT_WORDS = new Set(["", "payment", "pay", "sale", "оплата", "платіж", "надходження", "charge", "capture"]);
const NOT_SETTLED = new Set(["failed", "declined", "cancelled", "canceled", "pending", "void", "error", "відхилено", "скасовано", "неуспішно", "помилка", "очікує"]);
const SETTLED = new Set(["", "success", "succeeded", "completed", "paid", "settled", "ok", "успішно", "оплачено", "зараховано", "виконано"]);

// ---------- Core ----------

const cell = (r, i) => (i >= 0 && i < r.length ? String(r[i]) : "");
const nearKey = id => id.toLowerCase().replace(/[\s\-_#№]/g, "").replace(/^0+(?=.)/, "");

/**
 * reconcile(ordersText, paymentsText, options)
 * options: { ordersMap, paymentsMap, defaultCurrency, maxRows }
 */
export function reconcile(ordersText, paymentsText, options = {}) {
  const maxRows = options.maxRows ?? 200000;
  const oCsv = parseCSV(ordersText), pCsv = parseCSV(paymentsText);
  if (!oCsv.rows.length) throw new Error("Файл замовлень порожній (немає заголовка)");
  if (!pCsv.rows.length) throw new Error("Файл оплат порожній (немає заголовка)");
  const [oHead, ...oRows] = oCsv.rows, [pHead, ...pRows] = pCsv.rows;
  if (oRows.length > maxRows || pRows.length > maxRows) throw new Error(`Більше ${maxRows} рядків — розділіть файл`);
  const om = { ...detectColumns(oHead, "orders"), ...(options.ordersMap || {}) };
  const pm = { ...detectColumns(pHead, "payments"), ...(options.paymentsMap || {}) };
  if (om.order_id < 0 || om.amount < 0) throw new Error("У файлі замовлень не знайдено колонки ID або суми — оберіть їх вручну");
  if (pm.reference < 0 || pm.amount < 0) throw new Error("У файлі оплат не знайдено колонки посилання на замовлення або суми — оберіть їх вручну");
  const defCcy = options.defaultCurrency ? parseCurrency(options.defaultCurrency) : null;
  const pickCcy = raw => {
    const c = parseCurrency(raw);
    if (!c.ok && c.reason === "MISSING_CURRENCY" && defCcy?.ok) return { ok: true, value: defCcy.value, defaulted: true };
    return c;
  };

  const rowErrors = [];
  // Orders
  const orders = [];
  oRows.forEach((r, k) => {
    const line = k + 2, id = cell(r, om.order_id).trim();
    const c = om.currency >= 0 ? pickCcy(cell(r, om.currency)) : pickCcy("");
    const issues = [];
    if (!id) issues.push("MISSING_ORDER_ID");
    if (!c.ok) issues.push(c.reason);
    const a = parseAmount(cell(r, om.amount), c.ok ? c.value : "XXX");
    if (!a.ok) issues.push(a.reason); else if (a.value < 0n) issues.push("NEGATIVE_ORDER_AMOUNT");
    if (issues.length) { rowErrors.push({ file: "orders", line, id, issues, raw: r }); return; }
    orders.push({ line, id, currency: c.value, due: a.value, defaulted: !!c.defaulted });
  });
  const byId = new Map();
  for (const o of orders) { if (!byId.has(o.id)) byId.set(o.id, []); byId.get(o.id).push(o); }
  const nearIndex = new Map();
  for (const id of byId.keys()) { const n = nearKey(id); if (!nearIndex.has(n)) nearIndex.set(n, []); nearIndex.get(n).push(id); }

  // Payments
  const payments = [];
  pRows.forEach((r, k) => {
    const line = k + 2, pid = pm.payment_id >= 0 ? cell(r, pm.payment_id).trim() : "";
    const ref = cell(r, pm.reference).trim();
    const c = pm.currency >= 0 ? pickCcy(cell(r, pm.currency)) : pickCcy("");
    const type = norm(cell(r, pm.type)), status = norm(cell(r, pm.status));
    const issues = [];
    if (!c.ok) issues.push(c.reason);
    const a = parseAmount(cell(r, pm.amount), c.ok ? c.value : "XXX");
    if (!a.ok) issues.push(a.reason);
    let isRefund = REFUND_WORDS.has(type);
    if (!isRefund && !PAYMENT_WORDS.has(type)) issues.push("UNKNOWN_TYPE");
    const notSettled = NOT_SETTLED.has(status);
    if (!notSettled && !SETTLED.has(status)) issues.push("UNKNOWN_STATUS");
    if (issues.length) { rowErrors.push({ file: "payments", line, id: pid || ref, issues, raw: r }); return; }
    let signed = a.value;
    if (isRefund) signed = signed > 0n ? -signed : signed;     // refund typed with positive amount
    else if (signed < 0n) isRefund = true;                      // negative payment = refund
    payments.push({ line, payment_id: pid, ref, currency: c.value, amount: signed, isRefund, notSettled, rawStatus: status, defaulted: !!c.defaulted, status: "", note: "" });
  });

  // Duplicate payment IDs (any repetition => excluded, both copies, for human review)
  const pidCount = new Map();
  for (const p of payments) if (p.payment_id) pidCount.set(p.payment_id, (pidCount.get(p.payment_id) || 0) + 1);
  // Possible repeats without IDs: identical ref+amount+currency+date
  const sigCount = new Map(), sig = (p, r) => [p.ref, p.amount, p.currency, cell(r, pm.date).trim()].join("\u0001");
  payments.forEach(p => { if (!p.payment_id) { const s = sig(p, pRows[p.line - 2]); sigCount.set(s, (sigCount.get(s) || 0) + 1); } });

  for (const p of payments) {
    if (p.notSettled) { p.status = "NOT_SETTLED"; p.note = `статус «${p.rawStatus}» — не враховано`; continue; }
    if (p.payment_id && pidCount.get(p.payment_id) > 1) { p.status = "DUPLICATE_PAYMENT_ID"; p.note = `ID платежу повторюється ${pidCount.get(p.payment_id)} рази — не враховано`; continue; }
    if (!p.ref) { p.status = "NO_REFERENCE"; p.note = "немає посилання на замовлення"; continue; }
    const targets = byId.get(p.ref);
    if (!targets) {
      const near = nearIndex.get(nearKey(p.ref));
      if (near) { p.status = "POSSIBLE_MATCH"; p.note = `схожий ID: ${near.join(", ")} — не зіставлено автоматично`; }
      else { p.status = "UNKNOWN_ORDER"; p.note = "замовлення з таким ID немає"; }
      continue;
    }
    if (targets.length > 1) { p.status = "AMBIGUOUS_ORDER"; p.note = `ID замовлення повторюється ${targets.length} рази`; continue; }
    if (targets[0].currency !== p.currency) { p.status = "CURRENCY_MISMATCH"; p.note = `замовлення в ${targets[0].currency}, оплата в ${p.currency}; без конвертації`; continue; }
    p.status = "MATCHED";
    if (!p.payment_id && sigCount.get(sig(p, pRows[p.line - 2])) > 1) p.note = "можливий повтор: однакові посилання, сума, валюта й дата";
  }

  // Order results
  const byRef = new Map();
  for (const p of payments) { if (!byRef.has(p.ref)) byRef.set(p.ref, []); byRef.get(p.ref).push(p); }
  const orderResults = [];
  for (const [id, list] of byId) {
    const ps = byRef.get(id) || [];
    if (list.length > 1) {
      for (const o of list) orderResults.push(mkOrder(o, "AMBIGUOUS_ORDER_ID", ps, 0n, 0n, `ID повторюється в ${list.length} рядках (${list.map(x => x.line).join(", ")})`));
      continue;
    }
    const o = list[0];
    const matched = ps.filter(p => p.status === "MATCHED");
    const paid = matched.filter(p => p.amount > 0n).reduce((s, p) => s + p.amount, 0n);
    const refunded = matched.filter(p => p.amount < 0n).reduce((s, p) => s - p.amount, 0n);
    const net = paid - refunded;
    const flags = [];
    if (ps.some(p => p.status === "CURRENCY_MISMATCH")) flags.push("є оплати в іншій валюті");
    if (ps.some(p => p.status === "DUPLICATE_PAYMENT_ID")) flags.push("є повтори ID платежу");
    if (ps.some(p => p.status === "NOT_SETTLED")) flags.push("є неуспішні/незавершені операції");
    if (matched.some(p => p.note.startsWith("можливий повтор"))) flags.push("можливий повтор платежу");
    if (o.defaulted) flags.push("валюту підставлено за замовчуванням");
    let status;
    if (net < 0n) status = "NEGATIVE_NET";
    else if (matched.length === 0) status = "NO_PAYMENT";
    else if (net === 0n && o.due > 0n) status = refunded > 0n ? "FULLY_RETURNED" : "NO_PAYMENT";
    else if (net === o.due) status = "EXACT";
    else if (net < o.due) status = "PARTIAL";
    else status = "OVERPAID";
    const needsReview = flags.length > 0 && !(flags.length === 1 && flags[0] === "валюту підставлено за замовчуванням");
    orderResults.push(mkOrder(o, status, ps, paid, refunded, flags.join("; "), needsReview));
  }
  orderResults.sort((a, b) => a.line - b.line);
  for (const p of payments) delete p.rawStatus;

  // Totals + conservation check per currency (every valid payment row lands in exactly one bucket)
  const totals = {};
  const t = c => (totals[c] ||= { currency: c, ordersDue: 0n, paymentsIn: 0n, refundsOut: 0n, matchedNet: 0n, excludedNet: 0n, conservationOk: false });
  for (const o of orders) t(o.currency).ordersDue += o.due;
  for (const p of payments) {
    const x = t(p.currency);
    if (p.amount > 0n) x.paymentsIn += p.amount; else x.refundsOut -= p.amount;
    if (p.status === "MATCHED") x.matchedNet += p.amount; else x.excludedNet += p.amount;
  }
  for (const x of Object.values(totals)) x.conservationOk = x.matchedNet + x.excludedNet === x.paymentsIn - x.refundsOut;

  const count = (arr, k) => arr.reduce((m, r) => ((m[r[k]] = (m[r[k]] || 0) + 1), m), {});
  return {
    engine: ENGINE_VERSION,
    disclaimer: "Технічне зіставлення двох файлів. Не є бухгалтерським, податковим чи юридичним висновком.",
    columns: { orders: om, payments: pm, ordersHeader: oHead, paymentsHeader: pHead },
    delimiters: { orders: oCsv.delimiter, payments: pCsv.delimiter },
    orders: orderResults, payments, rowErrors,
    totals: Object.values(totals),
    summary: { orderRows: oRows.length, paymentRows: pRows.length, orderStatus: count(orderResults, "status"), paymentStatus: count(payments, "status"), rowErrors: rowErrors.length, needsReview: orderResults.filter(o => o.needsReview).length },
  };
}

function mkOrder(o, status, ps, paid, refunded, note, needsReview = true) {
  const net = paid - refunded;
  return { line: o.line, id: o.id, currency: o.currency, due: o.due, paid, refunded, net, diff: net - o.due, status,
    paymentLines: ps.filter(p => p.status === "MATCHED").map(p => p.line), note, needsReview: status === "AMBIGUOUS_ORDER_ID" || status === "NEGATIVE_NET" || needsReview };
}

// ---------- Report export (CSV-injection safe) ----------

// Contract yuvi.mp/v0 §4: UTF-8 + BOM, ";" by default, quotes escaped, "'" prefix for cells starting with = + - @ TAB CR.
// Exception: a cell that is a plain number (e.g. -120,50) is not a formula and stays numeric for Excel.
const NUMERIC = /^-?\d+([.,]\d+)?$/;
export function safeCell(v, delimiter = ";") {
  let s = v === null || v === undefined ? "" : String(v);
  if (!NUMERIC.test(s) && /^[=+\-@\t\r\uFF1D\uFF0B\uFF0D\uFF20]/.test(s)) s = "'" + s;
  const needsQuote = s.includes('"') || s.includes("\n") || s.includes("\r") || s.includes(delimiter) || s !== s.trim();
  return needsQuote ? '"' + s.replace(/"/g, '""') + '"' : s;
}
const toCSV = (rows, d) => "\uFEFF" + rows.map(r => r.map(c => safeCell(c, d)).join(d)).join("\r\n") + "\r\n";
const exportOpts = o => ({ delimiter: o?.delimiter || ";", decimalComma: o?.decimalComma ?? (o?.delimiter || ";") === ";" });
const money = (v, c, eo) => { const s = formatMinor(v, c); return eo.decimalComma ? s.replace(".", ",") : s; };

export const STATUS_UA = {
  EXACT: "сума збігається", PARTIAL: "оплачено частково", OVERPAID: "оплачено більше", NO_PAYMENT: "оплат не знайдено",
  FULLY_RETURNED: "оплату повністю повернено", NEGATIVE_NET: "повернень більше ніж оплат", AMBIGUOUS_ORDER_ID: "неоднозначний ID замовлення",
  MATCHED: "зіставлено", UNKNOWN_ORDER: "замовлення не знайдено", POSSIBLE_MATCH: "схожий ID, потрібна перевірка", AMBIGUOUS_ORDER: "ID замовлення неоднозначний",
  CURRENCY_MISMATCH: "інша валюта", DUPLICATE_PAYMENT_ID: "повтор ID платежу", NO_REFERENCE: "немає посилання", NOT_SETTLED: "неуспішна/незавершена операція",
};

export function ordersReportCSV(res, opts) {
  const eo = exportOpts(opts);
  const rows = [["order_line", "order_id", "currency", "due", "paid", "refunded", "net", "difference", "status", "status_ua", "needs_review", "payment_lines", "note"]];
  for (const o of res.orders) rows.push([o.line, o.id, o.currency, money(o.due, o.currency, eo), money(o.paid, o.currency, eo), money(o.refunded, o.currency, eo), money(o.net, o.currency, eo), money(o.diff, o.currency, eo), o.status, STATUS_UA[o.status], o.needsReview ? "yes" : "no", o.paymentLines.join(" "), o.note]);
  for (const e of res.rowErrors.filter(e => e.file === "orders")) rows.push([e.line, e.id, "", "", "", "", "", "", "ROW_ERROR", e.issues.join(" "), "yes", "", "рядок не оброблено"]);
  rows.push([]); rows.push(["", res.disclaimer]);
  return toCSV(rows, eo.delimiter);
}

export function paymentsReportCSV(res, opts) {
  const eo = exportOpts(opts);
  const rows = [["payment_line", "payment_id", "order_ref", "currency", "amount", "kind", "status", "status_ua", "note"]];
  for (const p of res.payments) rows.push([p.line, p.payment_id, p.ref, p.currency, money(p.amount, p.currency, eo), p.isRefund ? "refund" : "payment", p.status, STATUS_UA[p.status], p.note]);
  for (const e of res.rowErrors.filter(e => e.file === "payments")) rows.push([e.line, e.id, "", "", "", "", "ROW_ERROR", e.issues.join(" "), "рядок не оброблено"]);
  rows.push([]); rows.push(["", res.disclaimer]);
  return toCSV(rows, eo.delimiter);
}
