// node --test tests/studio/sign-in-check.test.mjs — the optional check on the Studio sign-in forms (no network, a small fake page)
import { test } from "node:test"; import assert from "node:assert/strict"; import { readFileSync } from "node:fs";
const made = []; const el = () => ({ style: {}, append() {}, set src(v) { made.push(v); } });
globalThis.document = { createElement: el, head: el(), body: el() }; globalThis.window = {};
const { captchaToken, KEY } = await import("../../s/assets/captcha.js");
test("off by default: nothing is loaded and no token is sent", async () => { assert.equal(KEY, ""); assert.equal(await captchaToken(), undefined); assert.equal(made.length, 0); });
test("with a key every request gets its own token, a failed check gives none", async () => {
  let n = 0, o, ok = true; window.turnstile = { render: (_, x) => { o = x; return ++n; }, remove() {}, execute: () => ok ? o.callback("t" + n) : o["error-callback"]() };
  assert.equal(await captchaToken("k"), "t1"); assert.equal(await captchaToken("k"), "t2"); ok = false; assert.equal(await captchaToken("k"), undefined);
});
test("sign in, sign up and password reset all pass the token on", () => { const s = readFileSync(new URL("../../s/assets/core.js", import.meta.url), "utf8"); assert.equal(s.match(/await human\(\)/g).length, 3); assert.match(s, /import \{ captchaToken \} from "\.\/captcha\.js"/); });
