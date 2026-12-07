// node --test "mp/order-check/tests/*.test.mjs"
// Synthetic data only. T002-* reproduce the 12 scenarios listed in UMIE-T002 (original code was not preserved,
// so these are a re-implementation from the written description, not the historical code).
// R2 (YUVI-MP-003-R2): expectations that changed are marked "R2 CHANGE" with the reason.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { reconcile, parseAmount, parseCSV, parseCurrency, safeCell, Num, ordersReportCSV, paymentsReportCSV, formatMinor, LIMITS, CsvError } from "../engine.js";

const O = rows => "order_id;amount;currency\n" + rows.join("\n");
const P = rows => "payment_id;order_id;amount;currency;type;status\n" + rows.join("\n");
// T002 had no notion of a status column. R2: an empty status is no longer treated as paid by default,
// so the T002 replicas state the source policy explicitly ("empty status = completed").
const SETTLED = { emptyStatus: "settled" };
const ord = (res, id) => res.orders.find(o => o.id === id);
const pay = (res, pid) => res.payments.filter(p => p.payment_id === pid);
const ch = n => String.fromCharCode(n);

// ---------- UMIE-T002 replicas ----------
test("T002-01 split payment = exact", () => {
  const r = reconcile(O(["A;100,00;UAH"]), P(["p1;A;40,00;UAH;;", "p2;A;60,00;UAH;;"]), SETTLED);
  assert.equal(ord(r, "A").status, "EXACT"); assert.equal(ord(r, "A").paid, 10000n);
});
test("T002-02 partial payment", () => {
  const r = reconcile(O(["A;100,00;UAH"]), P(["p1;A;30,00;UAH;;"]), SETTLED);
  assert.equal(ord(r, "A").status, "PARTIAL"); assert.equal(ord(r, "A").diff, -7000n);
});
test("T002-03 overpayment", () => {
  const r = reconcile(O(["A;100,00;UAH"]), P(["p1;A;100,01;UAH;;"]), SETTLED);
  assert.equal(ord(r, "A").status, "OVERPAID"); assert.equal(ord(r, "A").diff, 1n);
});
test("T002-04 unpaid", () => {
  const r = reconcile(O(["A;100,00;UAH"]), P([]), SETTLED);
  assert.equal(ord(r, "A").status, "NO_PAYMENT");
});
test("T002-05 unknown order -> separate unlinked list", () => {
  const r = reconcile(O(["A;100,00;UAH"]), P(["p1;Z;5,00;UAH;;"]), SETTLED);
  assert.equal(pay(r, "p1")[0].status, "UNKNOWN_ORDER"); assert.equal(pay(r, "p1")[0].bucket, "unlinked");
});
test("T002-06 leading zeros are significant; flagged as possible match, never auto-matched", () => {
  const r = reconcile(O(["00123;50,00;UAH"]), P(["p1;123;50,00;UAH;;"]), SETTLED);
  assert.equal(pay(r, "p1")[0].status, "POSSIBLE_MATCH");
  assert.equal(ord(r, "00123").status, "NO_PAYMENT");
});
test("T002-07 repeated order id -> ambiguous, no money assigned", () => {
  const r = reconcile(O(["A;10,00;UAH", "A;10,00;UAH"]), P(["p1;A;10,00;UAH;;"]), SETTLED);
  assert.ok(r.orders.filter(o => o.id === "A").every(o => o.status === "AMBIGUOUS_ORDER_ID" && o.paid === 0n));
  assert.equal(pay(r, "p1")[0].status, "AMBIGUOUS_ORDER");
});
test("T002-08 repeated payment id -> not counted, amount kept as uncertain, order REVIEW", () => {
  // R2 CHANGE: was NO_PAYMENT with copies silently excluded. Now the amount is kept visible as uncertain and REVIEW wins.
  const r = reconcile(O(["A;10,00;UAH"]), P(["p1;A;10,00;UAH;;", "p1;A;10,00;UAH;;"]), SETTLED);
  assert.ok(pay(r, "p1").every(p => p.status === "REVIEW_DUPLICATE_ID" && p.bucket === "uncertain"));
  assert.equal(ord(r, "A").status, "REVIEW"); assert.equal(ord(r, "A").basis, "NO_PAYMENT"); assert.equal(ord(r, "A").uncertain, 2000n);
});
test("T002-09 negative order amount / invalid amount rejected as row error", () => {
  const r = reconcile(O(["A;-10,00;UAH", "B;abc;UAH"]), P([]), SETTLED);
  assert.equal(r.orders.length, 0);
  assert.deepEqual(r.rowErrors.map(e => e.issues[0]), ["NEGATIVE_ORDER_AMOUNT", "INVALID_AMOUNT"]);
});
test("T002-10 result independent of row order", () => {
  const o = ["A;100,00;UAH", "B;50,00;UAH", "C;1,00;EUR"], p = ["p1;A;60,00;UAH;;", "p2;B;50,00;UAH;;", "p3;A;40,00;UAH;;", "p4;C;2,00;EUR;;"];
  const pick = r => r.orders.map(x => [x.id, x.status, x.net]).sort();
  assert.deepEqual(pick(reconcile(O(o), P(p), SETTLED)), pick(reconcile(O([...o].reverse()), P([...p].reverse()), SETTLED)));
});
test("T002-11 empty data sets", () => {
  const r = reconcile(O([]), P([]), SETTLED);
  assert.equal(r.orders.length, 0); assert.equal(r.payments.length, 0); assert.equal(r.totals.length, 0);
});
test("T002-12 10 000 orders x 10 000 payments, row arithmetic balanced", () => {
  const o = [], p = [];
  for (let i = 0; i < 10000; i++) { o.push(`O${i};${i % 997},${String(i % 100).padStart(2, "0")};UAH`); p.push(`p${i};O${(i * 7) % 10000};${i % 991},${String(i % 97).padStart(2, "0")};UAH;;`); }
  const t0 = performance.now(); const r = reconcile(O(o), P(p), SETTLED); const ms = performance.now() - t0;
  assert.equal(r.orders.length, 10000); assert.equal(r.payments.length, 10000);
  assert.ok(r.totals.every(t => t.rowsBalanceOk));
  console.log(`# T002-12 timing: ${ms.toFixed(1)} ms (single run, in memory, this machine)`);
});

// ---------- MP-003 checks (31 from R1, updated where marked) ----------
test("refund typed as 'повернення' with positive amount reduces net", () => {
  const r = reconcile(O(["A;600,00;UAH"]), P(["p1;A;600,00;UAH;оплата;успішно", "p2;A;600,00;UAH;повернення;успішно"]));
  assert.equal(ord(r, "A").status, "FULLY_RETURNED"); assert.equal(ord(r, "A").refunded, 60000n);
});
test("negative payment amount is treated as refund, never double-negated", () => {
  const r = reconcile(O(["A;100,00;UAH"]), P(["p1;A;100,00;UAH;;ok", "p2;A;-20,00;UAH;refund;ok"]));
  assert.equal(ord(r, "A").net, 8000n); assert.equal(ord(r, "A").status, "PARTIAL");
});
test("refunds exceeding payments -> NEGATIVE_NET", () => {
  const r = reconcile(O(["A;100,00;UAH"]), P(["p1;A;50,00;UAH;;ok", "p2;A;80,00;UAH;refund;ok"]));
  assert.equal(ord(r, "A").status, "NEGATIVE_NET");
});
test("different currency is never converted; order goes to REVIEW", () => {
  // R2 CHANGE: order status was NO_PAYMENT + needsReview flag; now REVIEW with basis NO_PAYMENT.
  const r = reconcile(O(["A;75,50;USD"]), P(["p1;A;3100,00;UAH;;ok"]));
  assert.equal(pay(r, "p1")[0].status, "CURRENCY_MISMATCH");
  assert.equal(ord(r, "A").status, "REVIEW"); assert.equal(ord(r, "A").basis, "NO_PAYMENT"); assert.equal(ord(r, "A").uncertainOther, 1);
});
test("currency symbols ₴/грн map to UAH; '$' is refused as ambiguous", () => {
  // R2 CHANGE: the '$' row now has a known order ref, so besides the row error it also puts order B into REVIEW.
  const r = reconcile(O(["A;10,00;UAH", "B;10,00;USD"]), P(["p1;A;10,00;₴;;ok", "p2;B;10,00;$;;ok"]));
  assert.equal(pay(r, "p1")[0].status, "MATCHED");
  assert.equal(r.rowErrors.find(e => e.file === "payments").issues[0], "INVALID_CURRENCY");
  assert.equal(ord(r, "B").status, "REVIEW");
});
test("rounding: 0.10 + 0.20 equals 0.30 exactly; no float drift on 1000 x 0.01", () => {
  const r = reconcile(O(["A;0,30;UAH", "B;10,00;UAH"]), P(["p1;A;0,10;UAH;;ok", "p2;A;0,20;UAH;;ok", ...Array.from({ length: 1000 }, (_, i) => `q${i};B;0,01;UAH;;ok`)]));
  assert.equal(ord(r, "A").status, "EXACT"); assert.equal(ord(r, "B").status, "EXACT");
});
test("rounding: more decimals than currency allows is refused, not rounded", () => {
  assert.equal(parseAmount("10,0051", "UAH").reason, "PRECISION_EXCEEDS_CURRENCY");
  assert.equal(parseAmount("10.005", "UAH").reason, "AMBIGUOUS_AMOUNT"); // could be 10005
  assert.equal(parseAmount("10.50", "JPY").reason, "PRECISION_EXCEEDS_CURRENCY");
  // R2 CHANGE: "10.500" KWD is now AMBIGUOUS (10.5 or 10500); an unambiguous KWD amount is still exact.
  assert.equal(parseAmount("10.500", "KWD").reason, "AMBIGUOUS_AMOUNT");
  assert.equal(parseAmount("10.5", "KWD").value, 10500n);
  assert.equal(parseAmount("10.10", "UAH").value, 1010n);
  assert.equal(parseAmount("1,234", "UAH").reason, "AMBIGUOUS_AMOUNT");
});
test("amount formats: spaces, NBSP, thousands, parentheses, unicode minus", () => {
  assert.equal(parseAmount("1 234,56", "UAH").value, 123456n);
  assert.equal(parseAmount("1" + ch(0xa0) + "234,56", "UAH").value, 123456n);
  assert.equal(parseAmount("1,234.56", "USD").value, 123456n);
  assert.equal(parseAmount("1.234.567,8", "EUR").value, 123456780n);
  assert.equal(parseAmount("(12,00)", "UAH").value, -1200n);
  assert.equal(parseAmount(ch(0x2212) + "5", "UAH").value, -500n);
  assert.equal(parseAmount("1e3", "UAH").ok, false);
  assert.equal(parseAmount("12,3,4", "UAH").ok, false);
});
test("incomplete data: missing id, amount, currency, reference", () => {
  const r = reconcile(O([";10,00;UAH", "B;;UAH", "C;10,00;"]), P(["p1;;10,00;UAH;;ok"]));
  assert.deepEqual(r.rowErrors.map(e => e.issues[0]), ["MISSING_ORDER_ID", "MISSING_AMOUNT", "MISSING_CURRENCY"]);
  assert.equal(pay(r, "p1")[0].status, "NO_REFERENCE");
});
test("default currency fills only missing values and is noted", () => {
  const r = reconcile(O(["C;10,00;"]), P(["p1;C;10,00;;;ok"]), { defaultCurrency: "UAH" });
  assert.equal(ord(r, "C").status, "EXACT"); assert.ok(ord(r, "C").note.includes("вашим вибором"));
});
test("declined operations are excluded; pending ones keep the order in REVIEW", () => {
  // R2 CHANGE: was NO_PAYMENT for both; pending is now uncertain (may still complete) -> REVIEW.
  const r = reconcile(O(["A;10,00;UAH", "B;10,00;UAH"]), P(["p1;A;10,00;UAH;;відхилено", "p2;B;10,00;UAH;;pending"]));
  assert.equal(ord(r, "A").status, "NO_PAYMENT"); assert.equal(pay(r, "p1")[0].bucket, "excluded");
  assert.equal(ord(r, "B").status, "REVIEW"); assert.equal(pay(r, "p2")[0].status, "REVIEW_PENDING");
});
test("unknown type/status words are not guessed: amount uncertain, order REVIEW", () => {
  // R2 CHANGE: were row errors without effect on the order; now they belong to the order's group and force REVIEW.
  const r = reconcile(O(["A;10,00;UAH", "B;10,00;UAH"]), P(["p1;A;10,00;UAH;бонус;ok", "p2;B;10,00;UAH;;maybe"]));
  assert.equal(pay(r, "p1")[0].status, "REVIEW_UNKNOWN_TYPE"); assert.equal(pay(r, "p2")[0].status, "REVIEW_STATUS_UNKNOWN");
  assert.equal(ord(r, "A").status, "REVIEW"); assert.equal(ord(r, "B").status, "REVIEW");
});
test("repeat without payment id: identical rows are not counted, kept as uncertain, REVIEW", () => {
  // R2 CHANGE: was EXACT with a warning. Audit counterexample: identical rows could give EXACT/OVERPAID.
  const o = "order_id,amount,currency\nA,20.00,UAH", p = "order_id,amount,currency,status,date\nA,10.00,UAH,ok,2026-12-01\nA,10.00,UAH,ok,2026-12-01";
  const r = reconcile(o, p);
  assert.equal(ord(r, "A").status, "REVIEW"); assert.equal(ord(r, "A").paid, 0n); assert.equal(ord(r, "A").uncertain, 2000n);
  assert.ok(r.payments.every(x => x.status === "REVIEW_POSSIBLE_REPEAT"));
});
test("CSV parser: quotes, embedded delimiter/newline, BOM, CRLF, tab detection", () => {
  const { rows, delimiter } = parseCSV(ch(0xfeff) + 'a;b\r\n"x;1";"line\nbreak"\r\n"q""q";2');
  assert.equal(delimiter, ";"); assert.deepEqual(rows, [["a", "b"], ["x;1", "line\nbreak"], ['q"q', "2"]]);
  assert.equal(parseCSV("a\tb\n1\t2").delimiter, "\t");
  assert.throws(() => parseCSV('a;b\n"open;1'));
});
test("CSV injection: formula-like text cells get a ' prefix; only verified numeric fields stay numbers", () => {
  for (const bad of ["=1+1", "+1+1", "-1+1", "@SUM(A1)", "\t=1", "\r=1", ch(0xff1d) + "1"]) assert.ok(safeCell(bad).replace(/^"/, "").startsWith("'"), bad);
  // R2 CHANGE: a text cell that looks like a number ("-120,50" as an order ID) is now prefixed; only Num cells stay numeric.
  assert.ok(safeCell("-120,50").startsWith("'"));
  assert.equal(safeCell(new Num("-120,50")), "-120,50");
  assert.throws(() => safeCell(new Num("=1")));
  assert.equal(safeCell('a"b'), '"a""b"');
  assert.equal(safeCell("x;y"), '"x;y"');
});
test("demo files: expected statuses; exports are BOM + ';' and injection-safe", () => {
  const dir = fileURLToPath(new URL("../demo/", import.meta.url));
  const r = reconcile(readFileSync(dir + "orders.csv", "utf8"), readFileSync(dir + "payments.csv", "utf8"));
  const st = id => ord(r, id)?.status;
  // R2 CHANGE: ORD-1001 -> REVIEW (P-20 has an unreadable amount for it), ORD-1003 -> REVIEW (duplicated P-17), ORD-1007 -> REVIEW (other currency).
  assert.deepEqual(
    ["ORD-1001", "ORD-1002", "ORD-1003", "ORD-1004", "ORD-1005", "ORD-1006", "ORD-1007", "ORD-1008", "ORD-1009", "00123", "ORD-1014", "ORD-1016"].map(st),
    ["REVIEW", "EXACT", "REVIEW", "OVERPAID", "NO_PAYMENT", "EXACT", "REVIEW", "FULLY_RETURNED", "PARTIAL", "NO_PAYMENT", "EXACT", "EXACT"]);
  assert.equal(ord(r, "ORD-1001").basis, "EXACT"); assert.equal(ord(r, "ORD-1003").basis, "PARTIAL");
  assert.equal(st('=HYPERLINK("http://example.invalid","click")'), "EXACT");
  assert.equal(r.orders.filter(o => o.id === "ORD-1010").length, 2);
  assert.equal(r.rowErrors.length, 3);
  assert.ok(r.totals.every(t => t.rowsBalanceOk));
  const oc = ordersReportCSV(r), pc = paymentsReportCSV(r);
  for (const csv of [oc, pc]) {
    assert.ok(csv.startsWith(ch(0xfeff)));
    for (const row of parseCSV(csv).rows) for (const c of row) assert.ok(!/^[=+@\t\r]/.test(c) && !(/^-/.test(c) && !/^-\d+([.,]\d+)?$/.test(c)), `unsafe cell ${c}`);
  }
  assert.ok(oc.includes("'=HYPERLINK"));
  assert.ok(oc.includes("Не є бухгалтерським"));
});
test("inputs are not mutated and engine has no network/DOM references", () => {
  const src = readFileSync(fileURLToPath(new URL("../engine.js", import.meta.url)), "utf8");
  for (const w of ["fetch(", "XMLHttpRequest", "WebSocket", "localStorage", "indexedDB", "document.", "import(", "postMessage"]) assert.ok(!src.includes(w), w);
  const o = O(["A;1,00;UAH"]), p = P(["p1;A;1,00;UAH;;ok"]), o2 = o.slice(), p2 = p.slice();
  reconcile(o, p); assert.equal(o, o2); assert.equal(p, p2);
});
test("formatMinor round-trips", () => {
  assert.equal(formatMinor(-5n, "UAH"), "-0.05"); assert.equal(formatMinor(1500n, "JPY"), "1500"); assert.equal(formatMinor(10500n, "KWD"), "10.500");
});
test("demo/demo.js matches demo/*.csv byte for byte", async () => {
  const dir = fileURLToPath(new URL("../demo/", import.meta.url));
  const { DEMO_ORDERS, DEMO_PAYMENTS } = await import("../demo/demo.js");
  assert.equal(DEMO_ORDERS, readFileSync(dir + "orders.csv", "utf8"));
  assert.equal(DEMO_PAYMENTS, readFileSync(dir + "payments.csv", "utf8"));
});
test("app.js never posts data to other windows; manifest.json is strict JSON", () => {
  const app = readFileSync(fileURLToPath(new URL("../app.js", import.meta.url)), "utf8");
  for (const w of ["postMessage", "window.parent", "window.opener", "fetch(", "localStorage", "sessionStorage", "indexedDB", "innerHTML"]) assert.ok(!app.includes(w), w);
  const m = JSON.parse(readFileSync(fileURLToPath(new URL("../manifest.json", import.meta.url)), "utf8"));
  assert.equal(m.schema, "yuvi.mp/v0.1"); assert.equal(m.network, "none"); assert.equal(m.data, "synthetic-only");
  assert.equal(m.inputs[0].max_bytes, 5000000); assert.equal(m.inputs[0].max_rows, LIMITS.maxRows);
});

// ---------- R2 counterexamples (audit of ab6270fa) ----------
test("R2-01 identical payments without id never yield EXACT or OVERPAID", () => {
  const o = "order_id;amount;currency\nA;10,00;UAH\nB;10,00;UAH";
  const p = "order_id;amount;currency;status\nA;10,00;UAH;ok\nA;10,00;UAH;ok\nB;5,00;UAH;ok\nB;5,00;UAH;ok";
  const r = reconcile(o, p);
  assert.equal(ord(r, "A").status, "REVIEW"); assert.equal(ord(r, "B").status, "REVIEW");
  assert.ok(r.payments.every(x => x.bucket === "uncertain"));
});
test("R2-02 duplicate payment id is detected even when one copy is a broken row", () => {
  const r = reconcile(O(["A;10,00;UAH"]), P(["p1;A;10,00;UAH;;ok", "p1;A;abc;UAH;;ok"]));
  assert.equal(pay(r, "p1")[0].status, "REVIEW_DUPLICATE_ID"); assert.equal(pay(r, "p1")[1].status, "REVIEW_INVALID_ROW");
  assert.equal(ord(r, "A").status, "REVIEW"); assert.equal(ord(r, "A").paid, 0n);
});
test("R2-03 duplicate order id is detected even when one copy is broken", () => {
  const r = reconcile(O(["A;10,00;UAH", "A;oops;UAH"]), P(["p1;A;10,00;UAH;;ok"]));
  assert.equal(ord(r, "A").status, "AMBIGUOUS_ORDER_ID"); assert.equal(pay(r, "p1")[0].status, "AMBIGUOUS_ORDER");
});
test("R2-04 payment to an order whose only row is broken -> ORDER_ROW_INVALID (not UNKNOWN_ORDER)", () => {
  const r = reconcile(O(["A;oops;UAH"]), P(["p1;A;10,00;UAH;;ok"]));
  assert.equal(pay(r, "p1")[0].status, "ORDER_ROW_INVALID"); assert.equal(pay(r, "p1")[0].bucket, "uncertain");
});
test("R2-05 empty status is not proof of payment without an explicit source policy", () => {
  const r = reconcile(O(["A;10,00;UAH"]), P(["p1;A;10,00;UAH;;"]));
  assert.equal(ord(r, "A").status, "REVIEW"); assert.equal(pay(r, "p1")[0].status, "REVIEW_STATUS_UNKNOWN");
  assert.equal(reconcile(O(["A;10,00;UAH"]), P(["p1;A;10,00;UAH;;"]), SETTLED).orders[0].status, "EXACT");
  const noStatusCol = reconcile(O(["A;10,00;UAH"]), "order_id;amount;currency\nA;10,00;UAH");
  assert.equal(noStatusCol.orders[0].status, "REVIEW");
});
test("R2-06 broken payment row with a known order ID affects that order", () => {
  const r = reconcile(O(["A;10,00;UAH"]), P(["p1;A;10,00;UAH;;ok", "p2;A;12 34;UAH;;ok"]));
  assert.equal(ord(r, "A").status, "REVIEW"); assert.equal(ord(r, "A").basis, "EXACT"); assert.equal(ord(r, "A").uncertainOther, 1);
});
test("R2-07 row arithmetic splits into counted / uncertain / excluded / unlinked", () => {
  const r = reconcile(O(["A;10,00;UAH"]), P(["p1;A;10,00;UAH;;ok", "p2;A;3,00;UAH;;pending", "p3;A;4,00;UAH;;failed", "p4;Z;5,00;UAH;;ok"]));
  const t = r.totals[0];
  assert.deepEqual([t.counted, t.uncertain, t.excluded, t.unlinked, t.rowsPlus], [1000n, 300n, 400n, 500n, 2200n]);
  assert.ok(t.rowsBalanceOk);
});
test("R2-08 strict amount grammar counterexamples", () => {
  for (const [s, reason] of [["12 34", "INVALID_AMOUNT"], ["(-100)", "INVALID_AMOUNT"], ["--5", "INVALID_AMOUNT"], ["1 23 456", "INVALID_AMOUNT"],
    ["1.234,56.7", "INVALID_AMOUNT"], [".5", "INVALID_AMOUNT"], ["5.", "INVALID_AMOUNT"], ["1 234.5", "OK"], ["12,34", "OK"], ["0,1", "OK"]]) {
    const a = parseAmount(s, "UAH"); assert.equal(a.ok ? "OK" : a.reason, reason, s);
  }
  assert.equal(parseAmount("12,34", "UAH").value, 1234n);
  assert.equal(typeof parseAmount("99999999999999999999,99", "UAH").value, "bigint");
  assert.equal(parseAmount("99999999999999999999,99", "UAH").value, 9999999999999999999999n);
});
test("R2-09 strict CSV: stray quotes, text after quotes, row width, duplicate headers, column collisions", () => {
  assert.throws(() => parseCSV('a;b\nx"y;1'), CsvError);
  assert.throws(() => parseCSV('a;b\n"x"y;1'), CsvError);
  assert.throws(() => reconcile("order_id;amount;currency;Amount\nA;1,00;UAH;2", P([])), /повторюється/);
  assert.throws(() => reconcile(O(["A;1,00;UAH"]), P([]), { ordersMap: { order_id: 0, amount: 0, currency: 2 } }), /обрана і для/);
  const r = reconcile(O(["A;1,00;UAH;extra", "B;1,00"]), P([]));
  assert.deepEqual(r.rowErrors.map(e => e.issues[0]), ["ROW_WIDTH_MISMATCH", "ROW_WIDTH_MISMATCH"]);
});
test("R2-10 unknown currency codes and minor units", () => {
  assert.equal(parseCurrency("XYZ").reason, "UNKNOWN_CURRENCY_CODE");
  assert.equal(parseCurrency("usd").value, "USD");
  assert.equal(parseCurrency("$").reason, "INVALID_CURRENCY");
  assert.throws(() => reconcile(O(["A;1;"]), P([]), { defaultCurrency: "ABC" }), /ISO 4217/);
  assert.equal(parseAmount("5", "JPY").value, 5n); assert.equal(parseAmount("1,5", "JPY").reason, "PRECISION_EXCEEDS_CURRENCY");
  assert.equal(parseAmount("1.2345", "CLF").value, 12345n);
});
test("R2-11 export guards text after spaces and control characters", () => {
  for (const s of [" =1+1", "  @x", ch(0) + "=1", ch(0x1b) + "=1", ch(0x85) + "=1", ch(0xa0) + "=1", ch(0x2028) + "=1", ch(0xfeff) + "=1"]) {
    assert.ok(safeCell(s).replace(/^"/, "").startsWith("'"), JSON.stringify(s));
  }
  const r = reconcile(O(['" =cmd|x";1,00;UAH']), P([]));
  assert.ok(ordersReportCSV(r).includes("'=cmd|x")); // IDs are trimmed, then guarded
});
test("R2-12 limits: rows, columns and characters", () => {
  const many = O(Array.from({ length: LIMITS.maxRows + 1 }, (_, i) => `O${i};1,00;UAH`));
  assert.throws(() => reconcile(many, P([])), /рядків/);
  assert.throws(() => parseCSV(Array.from({ length: LIMITS.maxCols + 1 }, (_, i) => "c" + i).join(";")), /колонок/);
  assert.throws(() => parseCSV("x".repeat(LIMITS.maxChars + 1)), /символів/);
});
test("R2-13 50 000 x 50 000 rows within limits: time and heap (single run)", () => {
  const o = [], p = [];
  for (let i = 0; i < LIMITS.maxRows; i++) { o.push(`O${i};${i % 997},${String(i % 100).padStart(2, "0")};UAH`); p.push(`p${i};O${(i * 7) % LIMITS.maxRows};${i % 991},${String(i % 97).padStart(2, "0")};UAH;;ok`); }
  const ot = O(o), pt = P(p);
  globalThis.gc?.();
  const h0 = process.memoryUsage().heapUsed, t0 = performance.now();
  const r = reconcile(ot, pt);
  const ms = performance.now() - t0, h1 = process.memoryUsage().heapUsed;
  assert.equal(r.orders.length, LIMITS.maxRows); assert.ok(r.totals.every(t => t.rowsBalanceOk));
  console.log(`# R2-13: ${ms.toFixed(0)} ms, heap delta ~${((h1 - h0) / 1e6).toFixed(0)} MB, input ${((ot.length + pt.length) / 1e6).toFixed(1)} M chars (one run, Node, not a phone)`);
});
