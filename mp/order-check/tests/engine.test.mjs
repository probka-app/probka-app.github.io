// node --test mp/order-check/tests
// Synthetic data only. T002-* reproduce the 12 scenarios listed in UMIE-T002 (original code was not preserved,
// so these are a re-implementation from the written description, not the historical code).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { reconcile, parseAmount, parseCSV, safeCell, ordersReportCSV, paymentsReportCSV, formatMinor } from "../engine.js";

const O = rows => "order_id;amount;currency\n" + rows.join("\n");
const P = rows => "payment_id;order_id;amount;currency;type;status\n" + rows.join("\n");
const ord = (res, id) => res.orders.find(o => o.id === id);
const pay = (res, pid) => res.payments.filter(p => p.payment_id === pid);

// ---------- UMIE-T002 replicas ----------
test("T002-01 split payment = exact", () => {
  const r = reconcile(O(["A;100,00;UAH"]), P(["p1;A;40,00;UAH;;", "p2;A;60,00;UAH;;"]));
  assert.equal(ord(r, "A").status, "EXACT"); assert.equal(ord(r, "A").paid, 10000n);
});
test("T002-02 partial payment", () => {
  const r = reconcile(O(["A;100,00;UAH"]), P(["p1;A;30,00;UAH;;"]));
  assert.equal(ord(r, "A").status, "PARTIAL"); assert.equal(ord(r, "A").diff, -7000n);
});
test("T002-03 overpayment", () => {
  const r = reconcile(O(["A;100,00;UAH"]), P(["p1;A;100,01;UAH;;"]));
  assert.equal(ord(r, "A").status, "OVERPAID"); assert.equal(ord(r, "A").diff, 1n);
});
test("T002-04 unpaid", () => {
  const r = reconcile(O(["A;100,00;UAH"]), P([]));
  assert.equal(ord(r, "A").status, "NO_PAYMENT");
});
test("T002-05 unknown order -> separate unlinked list", () => {
  const r = reconcile(O(["A;100,00;UAH"]), P(["p1;Z;5,00;UAH;;"]));
  assert.equal(pay(r, "p1")[0].status, "UNKNOWN_ORDER");
});
test("T002-06 leading zeros are significant; flagged as possible match, never auto-matched", () => {
  const r = reconcile(O(["00123;50,00;UAH"]), P(["p1;123;50,00;UAH;;"]));
  assert.equal(pay(r, "p1")[0].status, "POSSIBLE_MATCH");
  assert.equal(ord(r, "00123").status, "NO_PAYMENT");
});
test("T002-07 repeated order id -> ambiguous, no money assigned", () => {
  const r = reconcile(O(["A;10,00;UAH", "A;10,00;UAH"]), P(["p1;A;10,00;UAH;;"]));
  assert.ok(r.orders.filter(o => o.id === "A").every(o => o.status === "AMBIGUOUS_ORDER_ID" && o.paid === 0n));
  assert.equal(pay(r, "p1")[0].status, "AMBIGUOUS_ORDER");
});
test("T002-08 repeated payment id -> all copies excluded for review", () => {
  const r = reconcile(O(["A;10,00;UAH"]), P(["p1;A;10,00;UAH;;", "p1;A;10,00;UAH;;"]));
  assert.ok(pay(r, "p1").every(p => p.status === "DUPLICATE_PAYMENT_ID"));
  assert.equal(ord(r, "A").status, "NO_PAYMENT"); assert.equal(ord(r, "A").needsReview, true);
});
test("T002-09 negative order amount / invalid amount rejected as row error", () => {
  const r = reconcile(O(["A;-10,00;UAH", "B;abc;UAH"]), P([]));
  assert.equal(r.orders.length, 0);
  assert.deepEqual(r.rowErrors.map(e => e.issues[0]), ["NEGATIVE_ORDER_AMOUNT", "INVALID_AMOUNT"]);
});
test("T002-10 result independent of row order", () => {
  const o = ["A;100,00;UAH", "B;50,00;UAH", "C;1,00;EUR"], p = ["p1;A;60,00;UAH;;", "p2;B;50,00;UAH;;", "p3;A;40,00;UAH;;", "p4;C;2,00;EUR;;"];
  const pick = r => r.orders.map(x => [x.id, x.status, x.net]).sort();
  assert.deepEqual(pick(reconcile(O(o), P(p))), pick(reconcile(O([...o].reverse()), P([...p].reverse()))));
});
test("T002-11 empty data sets", () => {
  const r = reconcile(O([]), P([]));
  assert.equal(r.orders.length, 0); assert.equal(r.payments.length, 0); assert.equal(r.totals.length, 0);
});
test("T002-12 10 000 orders x 10 000 payments, totals conserved", () => {
  const o = [], p = [];
  for (let i = 0; i < 10000; i++) { o.push(`O${i};${i % 997},${String(i % 100).padStart(2, "0")};UAH`); p.push(`p${i};O${(i * 7) % 10000};${i % 991},${String(i % 97).padStart(2, "0")};UAH;;`); }
  const t0 = performance.now(); const r = reconcile(O(o), P(p)); const ms = performance.now() - t0;
  assert.equal(r.orders.length, 10000); assert.equal(r.payments.length, 10000);
  assert.ok(r.totals.every(t => t.conservationOk));
  console.log(`# T002-12 timing: ${ms.toFixed(1)} ms (single run, in memory, this machine)`);
});

// ---------- New MP-003 checks ----------
test("refund typed as 'повернення' with positive amount reduces net", () => {
  const r = reconcile(O(["A;600,00;UAH"]), P(["p1;A;600,00;UAH;оплата;", "p2;A;600,00;UAH;повернення;"]));
  assert.equal(ord(r, "A").status, "FULLY_RETURNED"); assert.equal(ord(r, "A").refunded, 60000n);
});
test("negative payment amount is treated as refund, never double-negated", () => {
  const r = reconcile(O(["A;100,00;UAH"]), P(["p1;A;100,00;UAH;;", "p2;A;-20,00;UAH;refund;"]));
  assert.equal(ord(r, "A").net, 8000n); assert.equal(ord(r, "A").status, "PARTIAL");
});
test("refunds exceeding payments -> NEGATIVE_NET, needs review", () => {
  const r = reconcile(O(["A;100,00;UAH"]), P(["p1;A;50,00;UAH;;", "p2;A;80,00;UAH;refund;"]));
  assert.equal(ord(r, "A").status, "NEGATIVE_NET"); assert.equal(ord(r, "A").needsReview, true);
});
test("different currency is never converted", () => {
  const r = reconcile(O(["A;75,50;USD"]), P(["p1;A;3100,00;UAH;;"]));
  assert.equal(pay(r, "p1")[0].status, "CURRENCY_MISMATCH");
  assert.equal(ord(r, "A").status, "NO_PAYMENT"); assert.equal(ord(r, "A").needsReview, true);
});
test("currency symbols ₴/грн map to UAH; '$' is refused as ambiguous", () => {
  const r = reconcile(O(["A;10,00;UAH", "B;10,00;USD"]), P(["p1;A;10,00;₴;;", "p2;B;10,00;$;;"]));
  assert.equal(pay(r, "p1")[0].status, "MATCHED");
  assert.equal(r.rowErrors.find(e => e.file === "payments").issues[0], "INVALID_CURRENCY");
});
test("rounding: 0.10 + 0.20 equals 0.30 exactly; no float drift on 1000 x 0.01", () => {
  const r = reconcile(O(["A;0,30;UAH", "B;10,00;UAH"]), P(["p1;A;0,10;UAH;;", "p2;A;0,20;UAH;;", ...Array.from({ length: 1000 }, (_, i) => `q${i};B;0,01;UAH;;`)]));
  assert.equal(ord(r, "A").status, "EXACT"); assert.equal(ord(r, "B").status, "EXACT");
});
test("rounding: more decimals than currency allows is refused, not rounded", () => {
  assert.equal(parseAmount("10,0051", "UAH").reason, "PRECISION_EXCEEDS_CURRENCY");
  assert.equal(parseAmount("10.005", "UAH").reason, "AMBIGUOUS_AMOUNT"); // could be 10005 — never guessed
  assert.equal(parseAmount("10.50", "JPY").reason, "PRECISION_EXCEEDS_CURRENCY");
  assert.equal(parseAmount("10.500", "KWD").value, 10500n);
  assert.equal(parseAmount("10.10", "UAH").value, 1010n);
  assert.equal(parseAmount("1,234", "UAH").reason, "AMBIGUOUS_AMOUNT");
});
test("amount formats: spaces, NBSP, thousands, parentheses, unicode minus", () => {
  assert.equal(parseAmount("1 234,56", "UAH").value, 123456n);
  assert.equal(parseAmount("1 234,56", "UAH").value, 123456n);
  assert.equal(parseAmount("1,234.56", "USD").value, 123456n);
  assert.equal(parseAmount("1.234.567,8", "EUR").value, 123456780n);
  assert.equal(parseAmount("(12,00)", "UAH").value, -1200n);
  assert.equal(parseAmount("−5", "UAH").value, -500n);
  assert.equal(parseAmount("1e3", "UAH").ok, false);
  assert.equal(parseAmount("12,3,4", "UAH").ok, false);
});
test("incomplete data: missing id, amount, currency, reference", () => {
  const r = reconcile(O([";10,00;UAH", "B;;UAH", "C;10,00;"]), P(["p1;;10,00;UAH;;"]));
  assert.deepEqual(r.rowErrors.map(e => e.issues[0]), ["MISSING_ORDER_ID", "MISSING_AMOUNT", "MISSING_CURRENCY"]);
  assert.equal(pay(r, "p1")[0].status, "NO_REFERENCE");
});
test("default currency fills only missing values and is flagged", () => {
  const r = reconcile(O(["C;10,00;"]), P(["p1;C;10,00;;;"]), { defaultCurrency: "UAH" });
  assert.equal(ord(r, "C").status, "EXACT"); assert.ok(ord(r, "C").note.includes("за замовчуванням"));
});
test("declined / pending operations are listed but not counted", () => {
  const r = reconcile(O(["A;10,00;UAH"]), P(["p1;A;10,00;UAH;;відхилено", "p2;A;10,00;UAH;;pending"]));
  assert.equal(ord(r, "A").status, "NO_PAYMENT"); assert.ok(r.payments.every(p => p.status === "NOT_SETTLED"));
});
test("unknown type/status words are refused instead of guessed", () => {
  const r = reconcile(O(["A;10,00;UAH"]), P(["p1;A;10,00;UAH;бонус;", "p2;A;10,00;UAH;;maybe"]));
  assert.deepEqual(r.rowErrors.map(e => e.issues[0]), ["UNKNOWN_TYPE", "UNKNOWN_STATUS"]);
});
test("repeat without payment id: identical rows counted but flagged as possible repeat", () => {
  const o = "order_id,amount,currency\nA,20.00,UAH", p = "order_id,amount,currency,date\nA,10.00,UAH,2026-12-01\nA,10.00,UAH,2026-12-01";
  const r = reconcile(o, p);
  assert.equal(ord(r, "A").status, "EXACT"); assert.equal(ord(r, "A").needsReview, true);
  assert.ok(ord(r, "A").note.includes("можливий повтор"));
});
test("CSV parser: quotes, embedded delimiter/newline, BOM, CRLF, tab detection", () => {
  const { rows, delimiter } = parseCSV('﻿a;b\r\n"x;1";"line\nbreak"\r\n"q""q";2');
  assert.equal(delimiter, ";"); assert.deepEqual(rows, [["a", "b"], ["x;1", "line\nbreak"], ['q"q', "2"]]);
  assert.equal(parseCSV("a\tb\n1\t2").delimiter, "\t");
  assert.throws(() => parseCSV('a;b\n"open;1'));
});
test("CSV injection: formula-like cells get a ' prefix; plain negative numbers stay numeric", () => {
  for (const bad of ["=1+1", "+1+1", "-1+1", "@SUM(A1)", "\t=1", "\r=1", "＝1"]) assert.ok(safeCell(bad).replace(/^"/, "").startsWith("'"), bad);
  assert.equal(safeCell("-120,50"), "-120,50");
  assert.equal(safeCell('a"b'), '"a""b"');
  assert.equal(safeCell("x;y"), '"x;y"');
});
test("demo files: every case reaches the expected status; exports are BOM + ';' and injection-safe", () => {
  const dir = fileURLToPath(new URL("../demo/", import.meta.url));
  const r = reconcile(readFileSync(dir + "orders.csv", "utf8"), readFileSync(dir + "payments.csv", "utf8"));
  const st = id => ord(r, id)?.status;
  assert.deepEqual(
    ["ORD-1001", "ORD-1002", "ORD-1003", "ORD-1004", "ORD-1005", "ORD-1006", "ORD-1007", "ORD-1008", "ORD-1009", "00123", "ORD-1014", "ORD-1016"].map(st),
    ["EXACT", "EXACT", "PARTIAL", "OVERPAID", "NO_PAYMENT", "EXACT", "NO_PAYMENT", "FULLY_RETURNED", "PARTIAL", "NO_PAYMENT", "EXACT", "EXACT"]);
  assert.equal(st('=HYPERLINK("http://example.invalid","click")'), "EXACT");
  assert.equal(r.orders.filter(o => o.id === "ORD-1010").length, 2);
  assert.equal(r.rowErrors.length, 3);
  assert.ok(r.totals.every(t => t.conservationOk));
  const oc = ordersReportCSV(r), pc = paymentsReportCSV(r);
  for (const csv of [oc, pc]) {
    assert.ok(csv.startsWith("﻿"));
    const back = parseCSV(csv).rows;
    for (const row of back) for (const c of row) assert.ok(!/^[=+@\t\r]/.test(c) && !(/^-/.test(c) && !/^-\d+([.,]\d+)?$/.test(c)), `unsafe cell ${c}`);
  }
  assert.ok(oc.includes("'=HYPERLINK"));
  assert.ok(oc.includes("Не є бухгалтерським"));
});
test("inputs are not mutated and engine has no network/DOM references", () => {
  const src = readFileSync(fileURLToPath(new URL("../engine.js", import.meta.url)), "utf8");
  for (const w of ["fetch(", "XMLHttpRequest", "WebSocket", "localStorage", "indexedDB", "document.", "import("]) assert.ok(!src.includes(w), w);
  const o = O(["A;1,00;UAH"]), p = P(["p1;A;1,00;UAH;;"]), o2 = o.slice(), p2 = p.slice();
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
  assert.equal(m.schema, "yuvi.mp/v0"); assert.equal(m.network, "none"); assert.equal(m.data, "synthetic-only");
});
