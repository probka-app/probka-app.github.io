// node --test "mp/order-check/tests/*.test.mjs"
// Synthetic data only. T002-* reproduce the 12 scenarios listed in UMIE-T002 (original code was not preserved,
// so these are a re-implementation from the written description, not the historical code).
// R2 (YUVI-MP-003-R2): expectations that changed are marked "R2 CHANGE" with the reason.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { reconcile, parseAmount, parseCSV, parseCurrency, safeCell, Num, ordersReportCSV, paymentsReportCSV, formatMinor, LIMITS, CsvError } from "../engine.js";
import { createHash } from "node:crypto";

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
  // R3 CHANGE: was NO_PAYMENT. The similar-ID payment is still not matched (basis NO_PAYMENT, paid 0), but the order is flagged REVIEW.
  assert.equal(ord(r, "00123").status, "REVIEW"); assert.equal(ord(r, "00123").basis, "NO_PAYMENT"); assert.equal(ord(r, "00123").paid, 0n);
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
  // R3 CHANGE: ORD-1009 -> REVIEW (P-11 is typed "оплата" with a negative amount: conflict, no longer an implicit refund).
  // R3 CHANGE: 00123 -> REVIEW (P-13 references "123", a similar ID; still not matched).
  // R3 CHANGE: P-15 has no order reference (UAH), so every UAH order that is not REVIEW is LIMITED, not WITHIN_FILES.
  assert.deepEqual(
    ["ORD-1001", "ORD-1002", "ORD-1003", "ORD-1004", "ORD-1005", "ORD-1006", "ORD-1007", "ORD-1008", "ORD-1009", "00123", "ORD-1014", "ORD-1016"].map(st),
    ["REVIEW", "EXACT", "REVIEW", "OVERPAID", "NO_PAYMENT", "EXACT", "REVIEW", "FULLY_RETURNED", "REVIEW", "REVIEW", "EXACT", "EXACT"]);
  assert.equal(ord(r, "ORD-1009").basis, "EXACT"); assert.equal(pay(r, "P-11")[0].status, "REVIEW_CONFLICT");
  assert.equal(ord(r, "ORD-1002").certainty, "LIMITED"); assert.equal(ord(r, "ORD-1006").certainty, "WITHIN_FILES");
  assert.deepEqual(r.register.limitedCurrencies, ["UAH"]);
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
  assert.ok(oc.includes("Порожній тип") && pc.includes("Порожній статус")); // R3: semantics written into both reports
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

// ---------- R3: the five independent counterexamples (YUVI-MP-003-R3, run on bdafb45) ----------
const R3O = "order_id;amount;currency\nA;100;UAH";
const R3P = rows => "payment_id;order_id;amount;currency;type;status\n" + rows.join("\n");
const R3 = [
  ["R3-CE1 two rows without ID written 50 and 50,00", [";A;50;UAH;payment;paid", ";A;50,00;UAH;payment;paid"], "REVIEW", "REVIEW", ["REVIEW_POSSIBLE_REPEAT", "REVIEW_POSSIBLE_REPEAT"]],
  ["R3-CE2 same payment with and without ID", ["P1;A;50;UAH;payment;paid", ";A;50;UAH;payment;paid"], "REVIEW", "REVIEW", ["REVIEW_POSSIBLE_REPEAT", "REVIEW_POSSIBLE_REPEAT"]],
  ["R3-CE3 refund without order ID limits the register", ["P1;A;100;UAH;payment;paid", "P2;;100;UAH;refund;paid"], "EXACT", "LIMITED", ["MATCHED", "NO_REFERENCE"]],
  ["R3-CE4 refund with a similar order ID marks A for review", ["P1;A;100;UAH;payment;paid", "P2;a;100;UAH;refund;paid"], "REVIEW", "REVIEW", ["MATCHED", "POSSIBLE_MATCH"]],
  ["R3-CE5 explicit payment with a negative amount is a conflict", ["P1;A;100;UAH;payment;paid", "P2;A;-100;UAH;payment;paid"], "REVIEW", "REVIEW", ["MATCHED", "REVIEW_CONFLICT"]],
];
for (const [name, rows, status, certainty, pays] of R3) test(name, () => {
  const r = reconcile(R3O, R3P(rows));
  assert.equal(r.orders[0].status, status); assert.equal(r.orders[0].certainty, certainty);
  assert.deepEqual(r.payments.map(p => p.status), pays);
  assert.equal(r.summary.final, 0, "no final conclusion in any of the five cases");
});

// ---------- R3: class-level regressions ----------
test("R3-01 repeats by canonical value: every equivalent spelling of 50 UAH is the same amount", () => {
  for (const [x, y] of [["50", "50,00"], ["50", "50.00"], ["+50", "50,0"], ["50,00", "(−50)".replace("(−50)", "50")], ["0050", "50"], ["1 500,00", "1500"], ["1,500.00", "1500"]]) {
    const r = reconcile("order_id;amount;currency\nA;10000;UAH", R3P([`;A;${x};UAH;;ok`, `;A;${y};UAH;;ok`]));
    assert.ok(r.payments.every(p => p.status === "REVIEW_POSSIBLE_REPEAT"), `${x} vs ${y}`);
  }
});
test("R3-02 two different real payment IDs with the same amount are two payments", () => {
  const r = reconcile(R3O, R3P(["P1;A;50;UAH;payment;paid", "P2;A;50;UAH;payment;paid"]));
  assert.equal(r.orders[0].status, "EXACT"); assert.equal(r.orders[0].certainty, "WITHIN_FILES");
});
test("R3-03 mixed group: two IDs plus one row without ID -> all three in review, none dropped", () => {
  const r = reconcile(R3O, R3P(["P1;A;50;UAH;;ok", "P2;A;50;UAH;;ok", ";A;50;UAH;;ok"]));
  assert.equal(r.payments.length, 3); assert.ok(r.payments.every(p => p.status === "REVIEW_POSSIBLE_REPEAT"));
  assert.equal(r.orders[0].uncertain, 15000n);
});
test("R3-04 different direction or currency or reference is not a repeat", () => {
  const r = reconcile("order_id;amount;currency\nA;100;UAH\nB;100;UAH", R3P([";A;50;UAH;payment;ok", ";A;50;UAH;refund;ok", ";B;50;UAH;payment;ok"]));
  assert.ok(r.payments.every(p => p.status === "MATCHED"));
});
test("R3-05 a similar ID flags only the similar order, not the whole register", () => {
  const r = reconcile("order_id;amount;currency\nA;100;UAH\nB;100;UAH", R3P(["P1;A;100;UAH;;ok", "P2;B;100;UAH;;ok", "P3;a;5;UAH;;ok"]));
  assert.equal(ord(r, "A").certainty, "REVIEW"); assert.equal(ord(r, "B").certainty, "WITHIN_FILES");
  assert.equal(ord(r, "A").basis, "EXACT"); assert.equal(ord(r, "A").paid, 10000n); // never auto-matched
});
test("R3-06 unattributed rows limit only the same currency; unknown currency limits all", () => {
  const o = "order_id;amount;currency\nA;100;UAH\nE;10;EUR";
  const r1 = reconcile(o, R3P(["P1;A;100;UAH;;ok", "P2;E;10;EUR;;ok", "P3;;7;EUR;;ok"]));
  assert.equal(ord(r1, "A").certainty, "WITHIN_FILES"); assert.equal(ord(r1, "E").certainty, "LIMITED");
  const r2 = reconcile(o, R3P(["P1;A;100;UAH;;ok", "P2;E;10;EUR;;ok", "P3;;7;$;;ok"]));
  assert.equal(ord(r2, "A").certainty, "LIMITED"); assert.equal(ord(r2, "E").certainty, "LIMITED"); assert.ok(r2.register.limitedAll);
  const r3 = reconcile(o, R3P(["P1;A;100;UAH;;ok", "P2;E;10;EUR;;ok", "P3;E;7;EUR;;ok;extra"]));
  assert.equal(r3.payments[2].status, "UNATTRIBUTED_ROW"); assert.equal(ord(r3, "E").certainty, "LIMITED"); assert.equal(ord(r3, "E").paid, 1000n);
});
test("R3-07 direction semantics: type, sign, status and source policy", () => {
  const one = (row, opt) => reconcile(R3O, R3P(["P1;A;100;UAH;;ok", row]), opt).payments[1];
  assert.equal(one("P2;A;-10;UAH;payment;ok").status, "REVIEW_CONFLICT");
  assert.equal(one("P2;A;-10;UAH;;ok").status, "REVIEW_CONFLICT");
  assert.equal(one("P2;A;-10;UAH;;ok", { negativeAmount: "refund-if-untyped" }).status, "MATCHED");
  assert.equal(one("P2;A;-10;UAH;payment;ok", { negativeAmount: "refund-if-untyped" }).status, "REVIEW_CONFLICT"); // explicit type wins over policy
  assert.equal(one("P2;A;10;UAH;refund;ok").direction, "refund");
  assert.equal(one("P2;A;-10;UAH;refund;ok").amount, -1000n);
  assert.equal(one("P2;A;10;UAH;payment;refunded").status, "REVIEW_CONFLICT");
  assert.equal(one("P2;A;10;UAH;refund;refunded").status, "MATCHED");
  assert.equal(one("P2;A;0;UAH;payment;ok").status, "REVIEW_CONFLICT");
  const r = reconcile(R3O, R3P(["P1;A;100;UAH;;ok"]), { negativeAmount: "refund-if-untyped", emptyStatus: "settled" });
  assert.equal(r.policy.negativeAmount, "refund-if-untyped");
  assert.ok(ordersReportCSV(r).includes("ви підтвердили цю політику джерела"));
});

// ---------- R3: invariants over generated data (seeded, reproducible) ----------
function rng(seed) { let x = seed >>> 0 || 1; return () => ((x ^= x << 13, x ^= x >>> 17, x ^= x << 5) >>> 0) / 4294967296; }
const pick = (rnd, a) => a[Math.floor(rnd() * a.length)];
function spell(rnd, minor) { // equivalent spellings of the same UAH amount
  const neg = minor < 0, v = neg ? -minor : minor, i = Math.floor(v / 100), f = String(v % 100).padStart(2, "0");
  const plain = [`${i},${f}`, `${i}.${f}`, f === "00" ? `${i}` : `${i},${f}`, f.endsWith("0") ? `${i},${f[0]}` : `${i},${f}`];
  if (i >= 1000) plain.push(`${Math.floor(i / 1000)} ${String(i % 1000).padStart(3, "0")},${f}`);
  const s = pick(rnd, plain);
  return neg ? pick(rnd, ["-" + s, "(" + s + ")"]) : pick(rnd, [s, "+" + s]);
}
function gen(seed) {
  const rnd = rng(seed), nO = 1 + Math.floor(rnd() * 12), ids = Array.from({ length: nO }, (_, i) => `O-${i}`);
  const oRows = ids.map(id => ({ id: rnd() < 0.08 ? ids[0] : id, minor: Math.floor(rnd() * 5000) * 10, ccy: rnd() < 0.8 ? "UAH" : "EUR", bad: rnd() < 0.05 }));
  const pRows = [];
  const nP = Math.floor(rnd() * 25);
  for (let k = 0; k < nP; k++) {
    const target = pick(rnd, oRows);
    const refKind = rnd();
    const ref = refKind < 0.75 ? target.id : refKind < 0.83 ? "" : refKind < 0.9 ? target.id.toLowerCase() : "ZZ-" + k;
    const minor = pick(rnd, [target.minor, Math.floor(target.minor / 2), 500, -500, 0, 12345]);
    pRows.push({ pid: rnd() < 0.3 ? "" : rnd() < 0.1 ? "DUP" : `P${k}`, ref, minor, ccy: rnd() < 0.9 ? target.ccy : pick(rnd, ["EUR", "UAH", "", "XYZ"]),
      type: pick(rnd, ["", "", "payment", "оплата", "refund", "повернення", "bonus"]), status: pick(rnd, ["ok", "ok", "paid", "", "pending", "failed", "refunded", "??"]), bad: rnd() < 0.04 });
  }
  return { oRows, pRows };
}
function render(d, fmtSeed, order) {
  const rnd = rng(fmtSeed);
  const os = d.oRows.map(o => `${o.id};${o.bad ? "1,2,3" : spell(rnd, o.minor)};${o.ccy}`);
  const ps = d.pRows.map(p => `${p.pid};${p.ref};${p.bad ? "12 34" : spell(rnd, p.minor)};${p.ccy};${p.type};${p.status}`);
  const perm = (a, s) => { if (!s) return a; const r2 = rng(s), b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(r2() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
  return ["order_id;amount;currency\n" + perm(os, order).join("\n"), "payment_id;order_id;amount;currency;type;status\n" + perm(ps, order && order + 1).join("\n")];
}
const proj = r => JSON.stringify({
  o: r.orders.map(o => [o.id, o.status, o.basis, o.certainty, String(o.net), String(o.uncertain), o.uncertainOther]).sort(),
  p: r.payments.map(p => [p.payment_id, p.ref, p.currency, String(p.amount), p.direction, p.status, p.bucket]).map(String).sort(),
  t: r.totals.map(t => [t.currency, ...["ordersDue", "rowsPlus", "rowsMinus", "counted", "uncertain", "excluded", "unlinked"].map(k => String(t[k]))]).sort(),
});
const SEEDS = Array.from({ length: 400 }, (_, i) => 1000 + i * 7919);
test("R3-INV coverage, exclusivity, per-currency conservation, order independence, format equivalence (400 seeded datasets)", () => {
  const BUCKETS = new Set(["counted", "uncertain", "excluded", "unlinked"]);
  const digest = createHash("sha256");
  for (const seed of SEEDS) {
    const d = gen(seed);
    for (const opt of [{}, { emptyStatus: "settled", negativeAmount: "refund-if-untyped" }]) {
      const [ot, pt] = render(d, seed, 0), r = reconcile(ot, pt, opt);
      // coverage: every payment row exactly once; every order row either in results or in row errors
      assert.equal(r.payments.length, d.pRows.length);
      assert.deepEqual(r.payments.map(p => p.line), d.pRows.map((_, i) => i + 2));
      const oLines = new Set([...r.orders.map(o => o.line), ...r.rowErrors.filter(e => e.file === "orders").map(e => e.line)]);
      for (let i = 0; i < d.oRows.length; i++) assert.ok(oLines.has(i + 2), `order line ${i + 2} lost (seed ${seed})`);
      // exclusivity: exactly one bucket per payment row
      for (const p of r.payments) assert.ok(BUCKETS.has(p.bucket), `bucket ${p.bucket}`);
      // conservation, per currency, of all readable rows
      for (const t of r.totals) assert.ok(t.rowsBalanceOk, `balance ${t.currency} seed ${seed}`);
      const byCcy = {};
      for (const p of r.payments) if (p.amount !== null && p.currency) byCcy[p.currency] = (byCcy[p.currency] || 0n) + p.amount;
      for (const t of r.totals) assert.equal(t.counted + t.uncertain + t.excluded + t.unlinked, byCcy[t.currency] || 0n);
      // safety: a WITHIN_FILES order has no uncertain or possibly-linked rows, and no unattributed rows in its currency
      for (const o of r.orders.filter(o => o.certainty === "WITHIN_FILES")) {
        assert.equal(o.uncertainLines.length, 0);
        assert.ok(!r.register.limitedAll && !r.register.limitedCurrencies.includes(o.currency));
        const nk = x => x.toLowerCase().replace(/[\s\-_#№]/g, "").replace(/^0+(?=.)/, "");
        assert.ok(!r.payments.some(p => p.status === "POSSIBLE_MATCH" && nk(p.ref) === nk(o.id)), `similar-ID payment left ${o.id} final (seed ${seed})`);
      }
      // any possible repeat makes its order REVIEW
      for (const p of r.payments.filter(p => p.status === "REVIEW_POSSIBLE_REPEAT")) assert.equal(ord(r, p.ref).certainty, "REVIEW");
      // order independence and format equivalence: same projection under shuffling and other spellings
      const base = proj(r);
      assert.equal(proj(reconcile(...render(d, seed, seed + 3), opt)), base, `row order changed result (seed ${seed})`);
      assert.equal(proj(reconcile(...render(d, seed + 11, 0), opt)), base, `amount spelling changed result (seed ${seed})`);
      digest.update(base);
    }
  }
  console.log(`# R3-INV: ${SEEDS.length} datasets x 2 policies x 3 variants, projection digest ${digest.digest("hex").slice(0, 16)}`);
});
