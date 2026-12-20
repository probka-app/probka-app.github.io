// YUVI-MP-003 Order Check — reconciliation engine (R2).
// Pure ES module: no DOM, no network, no AI, no dependencies. Runs in the browser and in Node.
// Money is BigInt minor units; nothing is rounded, converted between currencies or guessed.
// Output is a technical comparison of two files. It is not an accounting or legal determination,
// and a balanced sum does not prove that money was actually received.

export const ENGINE_VERSION = "0.3.0";
export const LIMITS = Object.freeze({ maxChars: 5_000_000, maxRows: 50_000, maxCols: 200 });

// ---------- CSV parsing (strict RFC 4180 + BOM + delimiter detection) ----------

export class CsvError extends Error {}

export function detectDelimiter(text) {
  const firstLine = text.replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0] || "";
  let best = ",", bestCount = -1;
  for (const d of [",", ";", "\t", "|"]) {
    let n = 0, q = false;
    for (const ch of firstLine) { if (ch === '"') q = !q; else if (!q && ch === d) n++; }
    if (n > bestCount) { best = d; bestCount = n; }
  }
  return best;
}

// Returns { delimiter, rows, lines } where lines[i] is the 1-based physical line where record i starts.
export function parseCSV(text, delimiter, limits = LIMITS) {
  if (typeof text !== "string") throw new TypeError("CSV text expected");
  if (text.length > limits.maxChars) throw new CsvError(`текст більший за ${limits.maxChars.toLocaleString("uk-UA")} символів`);
  text = text.replace(/^\uFEFF/, "");
  const d = delimiter || detectDelimiter(text);
  const rows = [], lines = [];
  let row = [], field = "", i = 0, line = 1, rowLine = 1, state = 0; // 0 field start, 1 unquoted, 2 quoted, 3 after closing quote
  const endField = () => { row.push(field); field = ""; state = 0; if (row.length > limits.maxCols) throw new CsvError(`рядок ${rowLine}: більше ${limits.maxCols} колонок`); };
  const endRow = () => {
    endField();
    if (!(row.length === 1 && row[0] === "")) {
      rows.push(row); lines.push(rowLine);
      if (rows.length > limits.maxRows + 1) throw new CsvError(`більше ${limits.maxRows.toLocaleString("uk-UA")} рядків даних — розділіть файл`);
    }
    row = []; rowLine = line;
  };
  while (i < text.length) {
    const ch = text[i];
    if (state === 2) {
      if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i += 2; continue; } state = 3; i++; continue; }
      if (ch === "\n") line++;
      field += ch; i++; continue;
    }
    if (ch === d) { endField(); i++; continue; }
    if (ch === "\r" || ch === "\n") { if (ch === "\r" && text[i + 1] === "\n") i++; i++; line++; endRow(); continue; }
    if (state === 3) throw new CsvError(`рядок ${line}: текст після закривальних лапок`);
    if (ch === '"') {
      if (state === 0) { state = 2; i++; continue; }
      throw new CsvError(`рядок ${line}: лапки всередині незакавиченого поля`);
    }
    state = 1; field += ch; i++;
  }
  if (state === 2) throw new CsvError(`рядок ${rowLine}: незакриті лапки`);
  if (field !== "" || row.length || state === 3) endRow();
  return { delimiter: d, rows, lines };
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
export const ORDER_KEYS = ["order_id", "amount", "currency"];
export const PAYMENT_KEYS = ["payment_id", "reference", "amount", "currency", "type", "status", "date"];
const norm = s => String(s).trim().toLowerCase().replace(/\s+/g, " ");

export function detectColumns(header, kind) {
  const want = kind === "orders" ? ORDER_KEYS : PAYMENT_KEYS;
  const h = header.map(norm), used = new Set(), map = {};
  for (const key of want) {
    const idx = ALIASES[key].map(a => h.indexOf(a)).find(i => i >= 0 && !used.has(i));
    map[key] = idx === undefined ? -1 : idx;
    if (map[key] >= 0) used.add(map[key]);
  }
  return map;
}

export function checkHeader(header, label) {
  const seen = new Map();
  header.forEach((h, i) => {
    const n = norm(h); if (!n) return;
    if (seen.has(n)) throw new CsvError(`${label}: заголовок «${String(h).trim()}» повторюється (колонки ${seen.get(n) + 1} і ${i + 1})`);
    seen.set(n, i);
  });
}
export function checkMap(map, header, label) {
  const used = new Map();
  for (const [k, i] of Object.entries(map)) {
    if (!Number.isInteger(i) || i < -1 || i >= header.length) throw new CsvError(`${label}: колонка для «${k}» поза межами файлу`);
    if (i < 0) continue;
    if (used.has(i)) throw new CsvError(`${label}: колонка «${header[i]}» обрана і для «${used.get(i)}», і для «${k}»`);
    used.set(i, k);
  }
}

// ---------- Money ----------

// Active ISO 4217 codes (static list as known to the author; precious metals and test codes excluded).
const ISO = "AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BOV BRL BSD BTN BWP BYN BZD CAD CDF CHE CHF CHW CLF CLP CNY COP COU CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MXV MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD USN UYI UYU UYW UZS VED VES VND VUV WST XAF XCD XCG XOF XPF YER ZAR ZMW ZWG";
export const ISO_CODES = new Set(ISO.split(" "));
const MINOR_UNITS = { BIF: 0, CLP: 0, DJF: 0, GNF: 0, ISK: 0, JPY: 0, KMF: 0, KRW: 0, PYG: 0, RWF: 0, UGX: 0, UYI: 0, VND: 0, VUV: 0, XAF: 0, XOF: 0, XPF: 0,
  BHD: 3, IQD: 3, JOD: 3, KWD: 3, LYD: 3, OMR: 3, TND: 3, CLF: 4, UYW: 4 };
export const minorUnits = ccy => (ccy in MINOR_UNITS ? MINOR_UNITS[ccy] : 2);
// Only unambiguous symbols/words. "$", "£", "kr" etc. are refused (several currencies share them).
const CURRENCY_SYNONYMS = { "₴": "UAH", "ГРН": "UAH", "ГРН.": "UAH", "€": "EUR", "ЄВРО": "EUR", "ZŁ": "PLN", "ЗЛ": "PLN" };

export function parseCurrency(raw) {
  const s = String(raw ?? "").trim().toUpperCase();
  if (!s) return { ok: false, reason: "MISSING_CURRENCY" };
  const c = CURRENCY_SYNONYMS[s] || s;
  if (!/^[A-Z]{3}$/.test(c)) return { ok: false, reason: "INVALID_CURRENCY" };
  if (!ISO_CODES.has(c)) return { ok: false, reason: "UNKNOWN_CURRENCY_CODE" };
  return { ok: true, value: c };
}

const GROUP_CHARS = [" ", "\u00A0", "\u202F", "'", "’"];
const esc = c => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Every (decimal separator, group separator) reading, compiled once.
const AMOUNT_GRAMMAR = ["", ".", ","].flatMap(dec => [null, ...GROUP_CHARS, ...(dec === "." ? [","] : dec === "," ? ["."] : [",", "."])].map(g => {
  const intRe = g === null ? "\\d+" : `\\d{1,3}(?:${esc(g)}\\d{3})+`;
  return { dec, g, re: new RegExp(`^(${intRe})${dec ? `${esc(dec)}(\\d+)` : ""}$`) };
}));

// Strict amount grammar. Every reading of the string is tried; if two readings give different numbers -> AMBIGUOUS_AMOUNT.
// Grouping must be exact thousands ("12 34" is invalid). One sign only: "-1", "−1", "+1" or "(1)"; "(-100)" is invalid.
export function parseAmount(raw, ccy) {
  let s = String(raw ?? "").trim();
  if (!s) return { ok: false, reason: "MISSING_AMOUNT" };
  let neg = false;
  if (s.startsWith("(") && s.endsWith(")")) { neg = true; s = s.slice(1, -1); }
  else if (/^[-−]/.test(s)) { neg = true; s = s.slice(1); }
  else if (s.startsWith("+")) s = s.slice(1);
  if (!/^\d/.test(s)) return { ok: false, reason: "INVALID_AMOUNT" };
  const readings = new Map();
  for (const { dec, g, re } of AMOUNT_GRAMMAR) {
    {
      const m = s.match(re);
      if (!m) continue;
      const intDigits = g === null ? m[1] : m[1].split(g).join(""), frac = m[2] || "";
      readings.set(intDigits.replace(/^0+(?=\d)/, "") + "." + frac.replace(/0+$/, ""), { intDigits, frac });
    }
  }
  if (readings.size === 0) return { ok: false, reason: "INVALID_AMOUNT" };
  if (readings.size > 1) return { ok: false, reason: "AMBIGUOUS_AMOUNT" };
  const { intDigits, frac } = [...readings.values()][0];
  const mu = minorUnits(ccy), fracTrim = frac.replace(/0+$/, "");
  if (fracTrim.length > mu) return { ok: false, reason: "PRECISION_EXCEEDS_CURRENCY" };
  const minor = BigInt(intDigits + fracTrim.padEnd(mu, "0"));
  return { ok: true, value: neg ? -minor : minor };
}

export function formatMinor(v, ccy) {
  const mu = minorUnits(ccy), neg = v < 0n, a = neg ? -v : v;
  if (mu === 0) return (neg ? "-" : "") + a.toString();
  const s = a.toString().padStart(mu + 1, "0");
  return (neg ? "-" : "") + s.slice(0, -mu) + "." + s.slice(-mu);
}

// ---------- Vocabulary ----------

const REFUND_WORDS = new Set(["refund", "return", "chargeback", "reversal", "повернення", "повернення коштів", "відшкодування"]);
const PAYMENT_WORDS = new Set(["payment", "pay", "sale", "оплата", "платіж", "надходження", "charge", "capture"]);
const FAILED = new Set(["failed", "declined", "cancelled", "canceled", "void", "error", "rejected", "відхилено", "скасовано", "неуспішно", "помилка"]);
const PENDING = new Set(["pending", "processing", "in progress", "hold", "authorized", "очікує", "в обробці", "обробляється"]);
const REFUND_STATUS = new Set(["refunded", "returned", "chargeback", "reversed", "повернено", "відшкодовано"]);
const SETTLED = new Set(["success", "succeeded", "completed", "paid", "settled", "ok", "успішно", "оплачено", "зараховано", "виконано"]);

// ---------- Core ----------

const cell = (r, i) => (i >= 0 && i < r.length ? String(r[i]) : "");
const nearKey = id => id.toLowerCase().replace(/[\s\-_#№]/g, "").replace(/^0+(?=.)/, "");
const push = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };

/**
 * reconcile(ordersText, paymentsText, options)
 * options: { ordersMap, paymentsMap, defaultCurrency, emptyStatus: "unknown" | "settled", negativeAmount: "review" | "refund-if-untyped", limits }
 *  - emptyStatus "unknown" (default): a payment row with an empty status is NOT treated as received money.
 *  - emptyStatus "settled": the user states that in this source an empty status means a completed payment.
 * Payment buckets: counted (unique, readable, completed, linked, same currency) | uncertain | excluded (failed) | unlinked.
 */
export function reconcile(ordersText, paymentsText, options = {}) {
  const limits = { ...LIMITS, ...(options.limits || {}) };
  const emptyStatusSettled = options.emptyStatus === "settled";
  let oCsv, pCsv;
  try { oCsv = parseCSV(ordersText, undefined, limits); } catch (e) { throw new CsvError("Замовлення: " + e.message); }
  try { pCsv = parseCSV(paymentsText, undefined, limits); } catch (e) { throw new CsvError("Оплати: " + e.message); }
  if (!oCsv.rows.length) throw new CsvError("Файл замовлень порожній (немає заголовка)");
  if (!pCsv.rows.length) throw new CsvError("Файл оплат порожній (немає заголовка)");
  const [oHead, ...oRows] = oCsv.rows, [pHead, ...pRows] = pCsv.rows;
  checkHeader(oHead, "Замовлення"); checkHeader(pHead, "Оплати");
  const om = { ...detectColumns(oHead, "orders"), ...(options.ordersMap || {}) };
  const pm = { ...detectColumns(pHead, "payments"), ...(options.paymentsMap || {}) };
  checkMap(om, oHead, "Замовлення"); checkMap(pm, pHead, "Оплати");
  if (om.order_id < 0 || om.amount < 0) throw new CsvError("У файлі замовлень не обрано колонки ID або суми");
  if (pm.reference < 0 || pm.amount < 0) throw new CsvError("У файлі оплат не обрано колонки ID замовлення або суми");
  let defCcy = null;
  if (options.defaultCurrency) { defCcy = parseCurrency(options.defaultCurrency); if (!defCcy.ok) throw new CsvError(`Валюта за замовчуванням «${options.defaultCurrency}» не є кодом ISO 4217`); }
  const pickCcy = raw => {
    const c = parseCurrency(raw);
    if (!c.ok && c.reason === "MISSING_CURRENCY" && defCcy) return { ok: true, value: defCcy.value, defaulted: true };
    return c;
  };
  const rowErrors = [];

  // ---- Orders: every row is parsed; duplicate IDs are counted over ALL rows with an ID, valid or broken ----
  const orderRows = oRows.map((r, k) => {
    const line = oCsv.lines[k + 1], id = cell(r, om.order_id).trim(), issues = [];
    if (r.length !== oHead.length) issues.push("ROW_WIDTH_MISMATCH");
    if (!id) issues.push("MISSING_ORDER_ID");
    const c = om.currency >= 0 ? pickCcy(cell(r, om.currency)) : pickCcy("");
    if (!c.ok) issues.push(c.reason);
    const a = parseAmount(cell(r, om.amount), c.ok ? c.value : "XXX");
    if (!a.ok) issues.push(a.reason); else if (a.value < 0n) issues.push("NEGATIVE_ORDER_AMOUNT");
    if (issues.length) rowErrors.push({ file: "orders", line, id, issues });
    return { line, id, valid: !issues.length, issues, currency: c.ok ? c.value : "", due: a.ok ? a.value : 0n, defaulted: !!c.defaulted };
  });
  const ordersById = new Map();
  for (const o of orderRows) if (o.id) push(ordersById, o.id, o);
  const nearIndex = new Map();
  for (const id of ordersById.keys()) push(nearIndex, nearKey(id), id);

  // ---- Payments: every row is parsed; operation direction is resolved without guessing ----
  // Direction rules (shown in reports):
  //  - type refund/повернення: refund; the amount is a magnitude (positive or negative sign both mean money back).
  //  - type payment/оплата: payment; a negative amount is a CONFLICT (REVIEW), never silently turned into a refund.
  //  - empty type: positive = payment; negative = REVIEW unless the user confirms "negative amount without type = refund".
  //  - status like "refunded/повернено" on a non-refund row, or zero amount: CONFLICT (REVIEW).
  const negativeAsRefund = options.negativeAmount === "refund-if-untyped";
  const pidGroups = new Map();
  const payments = pRows.map((r, k) => {
    const line = pCsv.lines[k + 1];
    const pid = pm.payment_id >= 0 ? cell(r, pm.payment_id).trim() : "";
    const ref = cell(r, pm.reference).trim(), issues = [];
    if (r.length !== pHead.length) issues.push("ROW_WIDTH_MISMATCH");
    const c = pm.currency >= 0 ? pickCcy(cell(r, pm.currency)) : pickCcy("");
    if (!c.ok) issues.push(c.reason);
    const a = parseAmount(cell(r, pm.amount), c.ok ? c.value : "XXX");
    if (!a.ok) issues.push(a.reason);
    const type = norm(cell(r, pm.type)), statusWord = norm(cell(r, pm.status));
    const typeKind = REFUND_WORDS.has(type) ? "refund" : type === "" ? "empty" : PAYMENT_WORDS.has(type) ? "payment" : "unknown";
    const settle = FAILED.has(statusWord) ? "failed" : PENDING.has(statusWord) ? "pending" : SETTLED.has(statusWord) ? "settled"
      : REFUND_STATUS.has(statusWord) ? "refund-status" : statusWord === "" && emptyStatusSettled ? "settled" : "unknown";
    let amount = null, direction = "", conflict = "";
    if (a.ok) {
      const v = a.value; amount = v;
      if (v === 0n) conflict = "нульова сума";
      else if (typeKind === "refund") { amount = v > 0n ? -v : v; direction = "refund"; }
      else if (typeKind === "payment") { if (v < 0n) conflict = `тип «${type}» з від’ємною сумою`; else direction = "payment"; }
      else if (typeKind === "empty") {
        if (v > 0n) direction = "payment";
        else if (negativeAsRefund) direction = "refund";
        else conflict = "від’ємна сума без типу — політику джерела не підтверджено";
      }
      if (settle === "refund-status" && typeKind !== "refund") conflict = conflict || `статус «${statusWord}» суперечить типу операції`;
      if (conflict) direction = "";
    }
    const p = { line, payment_id: pid, ref, currency: c.ok ? c.value : "", amount, direction, isRefund: direction === "refund", issues, defaulted: !!c.defaulted,
      bucket: "", status: "", note: "", _type: type, _typeKind: typeKind, _settle: settle, _status: statusWord, _conflict: conflict };
    if (issues.length) rowErrors.push({ file: "payments", line, id: pid || ref, issues });
    if (pid) push(pidGroups, pid, p);
    return p;
  });

  // Possible repeats by canonical meaning: reference + currency + amount in minor units + direction (raw text is ignored).
  // A group is ambiguous when it has 2+ rows and at least one row has no payment_id; rows with distinct real IDs alone are separate payments.
  const canonGroups = new Map();
  for (const p of payments) if (p.amount !== null && p.currency && p.ref && p.direction && p._settle !== "failed" && !p.issues.length)
    push(canonGroups, [p.ref, p.currency, p.amount.toString(), p.direction].join("\u0001"), p);
  const repeatOf = new Map();
  for (const g of canonGroups.values()) if (g.length > 1 && g.some(p => !p.payment_id)) for (const p of g) repeatOf.set(p, g);

  const register = { limitingLines: [], limitedCurrencies: new Set(), limitedAll: false };
  const potential = new Map(); // order id -> lines of unlinked payments whose reference looks similar
  for (const p of payments) {
    const dupPid = p.payment_id ? pidGroups.get(p.payment_id).length : 0;
    const rep = repeatOf.get(p);
    const limitRegister = why => {
      p.bucket = "unlinked"; register.limitingLines.push(p.line);
      if (p.currency) register.limitedCurrencies.add(p.currency); else register.limitedAll = true;
      p.note = why + " — обмежує висновки для " + (p.currency ? `усіх замовлень у ${p.currency}` : "усіх замовлень");
    };
    if (p.issues.includes("ROW_WIDTH_MISMATCH")) { p.status = "UNATTRIBUTED_ROW"; limitRegister(`ширина рядка не збігається із заголовком, прив’язка невідома (${p.issues.join(", ")})`); continue; }
    if (!p.ref) { p.status = "NO_REFERENCE"; limitRegister("немає посилання на замовлення"); continue; }
    const targets = ordersById.get(p.ref);
    if (!targets) {
      const near = nearIndex.get(nearKey(p.ref));
      p.bucket = "unlinked";
      if (near) {
        p.status = "POSSIBLE_MATCH"; p.note = `схожий ID: ${near.join(", ")} — не зіставлено; ці замовлення позначено для перевірки`;
        for (const id of near) push(potential, id, p.line);
      } else { p.status = "UNKNOWN_ORDER"; p.note = "замовлення з таким ID у файлі немає"; }
      continue;
    }
    if (targets.length > 1) { p.status = "AMBIGUOUS_ORDER"; p.bucket = "unlinked"; p.note = `ID замовлення повторюється ${targets.length} рази`; continue; }
    const o = targets[0];
    if (!o.valid) { p.status = "ORDER_ROW_INVALID"; p.bucket = "uncertain"; p.note = `рядок замовлення ${o.line} пошкоджений: ${o.issues.join(", ")}`; continue; }
    if (p._settle === "failed" && !p.issues.length && dupPid < 2) { p.status = "NOT_SETTLED"; p.bucket = "excluded"; p.note = `статус «${p._status}» — не враховано`; continue; }
    const notes = [];
    if (p.issues.length) notes.push(`пошкоджений рядок: ${p.issues.join(", ")}`);
    if (dupPid > 1) notes.push(`ID платежу повторюється ${dupPid} рази`);
    if (rep) notes.push(`можливий повтор: ${rep.length} рядки (${rep.map(x => x.line).join(", ")}) з однаковими посиланням, сумою, валютою й напрямом, не в усіх є ID платежу`);
    const ccyMismatch = p.currency && p.currency !== o.currency;
    if (ccyMismatch) notes.push(`замовлення в ${o.currency}, оплата в ${p.currency}; без конвертації`);
    if (p._conflict) notes.push(`суперечність: ${p._conflict}`);
    if (p._typeKind === "unknown") notes.push(`невідомий тип операції «${p._type}»`);
    if (p._settle === "failed") notes.push(`статус «${p._status}»`);
    if (p._settle === "pending") notes.push(`статус «${p._status}» — операція не завершена`);
    if (p._settle === "unknown") notes.push(p._status ? `невідомий статус «${p._status}»` : "статус порожній — без підтвердженої політики джерела не вважається оплатою");
    if (notes.length) {
      p.bucket = "uncertain"; p.note = notes.join("; ");
      p.status = p.issues.length ? "REVIEW_INVALID_ROW" : dupPid > 1 ? "REVIEW_DUPLICATE_ID" : rep ? "REVIEW_POSSIBLE_REPEAT"
        : ccyMismatch ? "CURRENCY_MISMATCH" : p._conflict ? "REVIEW_CONFLICT" : p._typeKind === "unknown" ? "REVIEW_UNKNOWN_TYPE"
        : p._settle === "pending" ? "REVIEW_PENDING" : "REVIEW_STATUS_UNKNOWN";
      continue;
    }
    p.status = "MATCHED"; p.bucket = "counted";
  }

  // ---- Orders: arithmetic status (basis, counted rows only) and certainty are separate ----
  // certainty: REVIEW (something linked or possibly linked is uncertain) | LIMITED (register has unattributed rows
  // in this currency or of unknown currency) | WITHIN_FILES (nothing known that could change the arithmetic, within these files).
  const byRef = new Map();
  for (const p of payments) if (p.ref && p.bucket !== "unlinked") push(byRef, p.ref, p);
  const orderResults = [];
  for (const [id, list] of ordersById) {
    const ps = byRef.get(id) || [];
    if (list.length > 1) {
      const note = `ID повторюється в рядках ${list.map(x => x.line).join(", ")}${list.some(x => !x.valid) ? " (серед них пошкоджені)" : ""}`;
      for (const o of list) if (o.valid) orderResults.push(mkOrder(o, "AMBIGUOUS_ORDER_ID", null, "REVIEW", [note]));
      continue;
    }
    const o = list[0];
    if (!o.valid) continue; // listed in rowErrors; payments to it are ORDER_ROW_INVALID
    const counted = ps.filter(p => p.bucket === "counted"), uncertain = ps.filter(p => p.bucket === "uncertain");
    const paid = counted.filter(p => p.amount > 0n).reduce((s, p) => s + p.amount, 0n);
    const refunded = counted.filter(p => p.amount < 0n).reduce((s, p) => s - p.amount, 0n);
    const net = paid - refunded;
    const basis = net < 0n ? "NEGATIVE_NET" : counted.length === 0 ? "NO_PAYMENT" : net === 0n && o.due > 0n ? (refunded > 0n ? "FULLY_RETURNED" : "NO_PAYMENT")
      : net === o.due ? "EXACT" : net < o.due ? "PARTIAL" : "OVERPAID";
    const reasons = [...new Set(uncertain.map(p => STATUS_UA[p.status]))];
    const pot = potential.get(id) || [];
    if (pot.length) reasons.push(`можливо, стосуються оплати з рядків ${pot.join(", ")} (схожий ID)`);
    const limited = register.limitedAll || register.limitedCurrencies.has(o.currency);
    const certainty = reasons.length ? "REVIEW" : limited ? "LIMITED" : "WITHIN_FILES";
    const notes = [];
    if (reasons.length) notes.push(`потрібна перевірка: ${reasons.join(", ")}`);
    if (limited) notes.push("у реєстрі оплат є рядки без прив’язки — висновок обмежений");
    if (ps.some(p => p.bucket === "excluded")) notes.push("є неуспішні операції (не враховано)");
    if (o.defaulted) notes.push("валюту замовлення підставлено за вашим вибором");
    orderResults.push(mkOrder(o, certainty === "REVIEW" ? "REVIEW" : basis, basis, certainty, notes, counted, uncertain, paid, refunded));
  }
  orderResults.sort((a, b) => a.line - b.line);

  // ---- Totals per currency: row arithmetic = counted + uncertain + excluded + unlinked (bookkeeping check, not proof) ----
  const totals = {};
  const t = c => (totals[c] ||= { currency: c, ordersDue: 0n, rowsPlus: 0n, rowsMinus: 0n, counted: 0n, uncertain: 0n, excluded: 0n, unlinked: 0n, rowsBalanceOk: false });
  for (const o of orderRows) if (o.valid) t(o.currency).ordersDue += o.due;
  let unknownAmountRows = 0;
  for (const p of payments) {
    if (p.amount === null || !p.currency) { unknownAmountRows++; continue; }
    const x = t(p.currency);
    if (p.amount > 0n) x.rowsPlus += p.amount; else x.rowsMinus -= p.amount;
    x[p.bucket] += p.amount;
  }
  for (const x of Object.values(totals)) x.rowsBalanceOk = x.counted + x.uncertain + x.excluded + x.unlinked === x.rowsPlus - x.rowsMinus;
  for (const p of payments) for (const k of Object.keys(p)) if (k.startsWith("_")) delete p[k];

  const count = (arr, k) => arr.reduce((m, r) => ((m[r[k]] = (m[r[k]] || 0) + 1), m), {});
  return {
    engine: ENGINE_VERSION,
    disclaimer: "Технічне зіставлення двох файлів. Не є бухгалтерським, податковим чи юридичним висновком і не доводить фактичного надходження коштів. Реєстр оплат може бути неповним.",
    policy: { emptyStatus: emptyStatusSettled ? "settled" : "unknown", negativeAmount: negativeAsRefund ? "refund-if-untyped" : "review", defaultCurrency: defCcy ? defCcy.value : null },
    semantics: SEMANTICS_UA(emptyStatusSettled, negativeAsRefund),
    register: { limited: register.limitingLines.length > 0, limitingLines: register.limitingLines, limitedCurrencies: [...register.limitedCurrencies], limitedAll: register.limitedAll },
    columns: { orders: om, payments: pm, ordersHeader: oHead, paymentsHeader: pHead },
    delimiters: { orders: oCsv.delimiter, payments: pCsv.delimiter },
    orders: orderResults, payments, rowErrors,
    totals: Object.values(totals),
    summary: { orderRows: oRows.length, paymentRows: pRows.length, orderStatus: count(orderResults, "status"), paymentStatus: count(payments, "status"),
      bucketCount: count(payments, "bucket"), rowErrors: rowErrors.length, unknownAmountRows,
      final: orderResults.filter(o => o.certainty === "WITHIN_FILES" && o.status !== "NEGATIVE_NET").length,
      limited: orderResults.filter(o => o.certainty === "LIMITED").length,
      review: orderResults.filter(o => o.certainty === "REVIEW").length },
  };
}

export const SEMANTICS_UA = (emptyStatusSettled, negativeAsRefund) => [
  "Тип «повернення/refund»: повернення; сума — величина (знак «+» чи «−» однаково означає повернення коштів).",
  "Тип «оплата/payment»: оплата; від’ємна сума — суперечність, рядок на перевірці.",
  negativeAsRefund ? "Порожній тип: «+» — оплата, «−» — повернення (ви підтвердили цю політику джерела)." : "Порожній тип: «+» — оплата, «−» — суперечність, рядок на перевірці (політику не підтверджено).",
  emptyStatusSettled ? "Порожній статус: успішна операція (ви підтвердили цю політику джерела)." : "Порожній статус: невідомо, сума не вважається надходженням.",
  "Можливі повтори: однакові посилання, валюта, сума в мінорних одиницях і напрям, якщо хоча б в одному рядку немає ID платежу.",
  "Рівень визначеності: «у межах файлів» — у файлах немає нічого, що могло б змінити арифметику; «обмежено» — у реєстрі є рядки без прив’язки в цій валюті; «перевірка» — є сумнівні або можливо пов’язані рядки.",
];

function mkOrder(o, status, basis, certainty, notes, counted = [], uncertain = [], paid = 0n, refunded = 0n) {
  const net = paid - refunded;
  const same = uncertain.filter(p => p.amount !== null && p.currency === o.currency);
  return { line: o.line, id: o.id, currency: o.currency, due: o.due, paid, refunded, net, diff: net - o.due,
    uncertain: same.reduce((s, p) => s + p.amount, 0n), uncertainOther: uncertain.length - same.length,
    status, basis, certainty, countedLines: counted.map(p => p.line), uncertainLines: uncertain.map(p => p.line), note: notes.join("; ") };
}

// ---------- Report export (CSV-injection safe) ----------

// Text cells get a "'" prefix if they start with = + - @, any whitespace or control character, BOM, line/paragraph separator,
// or full-width = + - @ — so a formula hidden after spaces/controls cannot run. Only verified numeric fields
// (amounts formatted by this engine, line numbers, counts) are written as numbers.
const RISKY_START = /^[=+\-@\s\u0000-\u001F\u007F-\u009F\u2028\u2029\uFEFF\uFF1D\uFF0B\uFF0D\uFF20]/;
export class Num { constructor(s) { this.s = String(s); } }
export function safeCell(v, delimiter = ";") {
  let s;
  if (v instanceof Num) { s = v.s; if (!/^-?\d+([.,]\d+)?$/.test(s)) throw new Error("numeric cell expected: " + s); }
  else { s = v === null || v === undefined ? "" : String(v); if (RISKY_START.test(s)) s = "'" + s; }
  const needsQuote = s.includes('"') || s.includes("\n") || s.includes("\r") || s.includes(delimiter) || /\s$/.test(s);
  return needsQuote ? '"' + s.replace(/"/g, '""') + '"' : s;
}
const toCSV = (rows, d) => "\uFEFF" + rows.map(r => r.map(c => safeCell(c, d)).join(d)).join("\r\n") + "\r\n";
const exportOpts = o => ({ delimiter: o?.delimiter || ";", decimalComma: o?.decimalComma ?? (o?.delimiter || ";") === ";" });
const money = (v, c, eo) => { const s = formatMinor(v, c); return new Num(eo.decimalComma ? s.replace(".", ",") : s); };

export const STATUS_UA = {
  EXACT: "сума у файлі збігається", PARTIAL: "у файлі оплачено частково", OVERPAID: "у файлі оплачено більше", NO_PAYMENT: "оплат у файлі не знайдено",
  FULLY_RETURNED: "у файлі оплату повністю повернено", NEGATIVE_NET: "повернень більше ніж оплат", AMBIGUOUS_ORDER_ID: "неоднозначний ID замовлення",
  REVIEW: "потрібна перевірка",
  MATCHED: "враховано", UNKNOWN_ORDER: "замовлення не знайдено", POSSIBLE_MATCH: "схожий ID, не зіставлено", AMBIGUOUS_ORDER: "ID замовлення неоднозначний",
  CURRENCY_MISMATCH: "інша валюта", NO_REFERENCE: "немає посилання", NOT_SETTLED: "неуспішна операція", ORDER_ROW_INVALID: "рядок замовлення пошкоджений",
  REVIEW_INVALID_ROW: "пошкоджений рядок оплати", REVIEW_DUPLICATE_ID: "повтор ID платежу", REVIEW_POSSIBLE_REPEAT: "можливий повтор без ID",
  REVIEW_UNKNOWN_TYPE: "невідомий тип операції", REVIEW_CONFLICT: "суперечність типу, знака чи статусу", UNATTRIBUTED_ROW: "пошкоджений рядок без прив’язки", REVIEW_PENDING: "незавершена операція", REVIEW_STATUS_UNKNOWN: "статус невідомий",
};
export const CERTAINTY_UA = { WITHIN_FILES: "у межах файлів", LIMITED: "обмежено реєстром", REVIEW: "потрібна перевірка" };
export const BUCKET_UA = { counted: "враховано", uncertain: "невизначено", excluded: "виключено", unlinked: "не прив'язано" };

export function ordersReportCSV(res, opts) {
  const eo = exportOpts(opts);
  const rows = [["order_line", "order_id", "currency", "due", "counted_paid", "counted_refunded", "counted_net", "difference_counted", "uncertain_net", "uncertain_rows_other", "status", "status_ua", "certainty", "status_by_counted_rows_only", "counted_payment_lines", "uncertain_payment_lines", "note"]];
  for (const o of res.orders) rows.push([new Num(o.line), o.id, o.currency, money(o.due, o.currency, eo), money(o.paid, o.currency, eo), money(o.refunded, o.currency, eo), money(o.net, o.currency, eo), money(o.diff, o.currency, eo), money(o.uncertain, o.currency, eo), new Num(o.uncertainOther), o.status, STATUS_UA[o.status], CERTAINTY_UA[o.certainty], o.basis ? STATUS_UA[o.basis] : "", o.countedLines.join(" "), o.uncertainLines.join(" "), o.note]);
  for (const e of res.rowErrors.filter(e => e.file === "orders")) rows.push([new Num(e.line), e.id, "", "", "", "", "", "", "", "", "ROW_ERROR", e.issues.join(" "), "", "", "", "", "рядок не оброблено"]);
  rows.push([]); rows.push(["", res.disclaimer]);
  if (res.register.limited) rows.push(["", `Реєстр оплат обмежує висновки: рядки без прив’язки ${res.register.limitingLines.join(", ")}`]);
  for (const line of res.semantics) rows.push(["", line]);
  return toCSV(rows, eo.delimiter);
}

export function paymentsReportCSV(res, opts) {
  const eo = exportOpts(opts);
  const rows = [["payment_line", "payment_id", "order_ref", "currency", "amount", "direction", "bucket", "status", "status_ua", "note"]];
  for (const p of res.payments) rows.push([new Num(p.line), p.payment_id, p.ref, p.currency, p.amount === null || !p.currency ? "" : money(p.amount, p.currency, eo), p.direction || "unresolved", BUCKET_UA[p.bucket], p.status, STATUS_UA[p.status], p.note]);
  rows.push([]); rows.push(["", res.disclaimer]);
  for (const line of res.semantics) rows.push(["", line]);
  return toCSV(rows, eo.delimiter);
}
