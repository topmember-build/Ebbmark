import test from "node:test";
import assert from "node:assert/strict";
import { verdictFor, confirmedQuote, reasons, mainPool, describePool, limiter, cache } from "../logic.mjs";

const noRoute = () => Promise.reject(new Error("400 Failed to get quotes"));
const ok = (v) => () => Promise.resolve(v);

test("sellable starts at 90% of paper", () => {
  assert.equal(verdictFor(90, 100), "sellable");
  assert.equal(verdictFor(89.9, 100), "loss");
});
test("no route needs two failures and a working control", async () => {
  assert.deepEqual(await confirmedQuote(noRoute, ok(7)), { status: "noroute" });
  assert.deepEqual(await confirmedQuote(noRoute, noRoute), { status: "unknown" });
  assert.deepEqual(await confirmedQuote(noRoute, ok(0)), { status: "unknown" });
});
test("a second attempt that works wins", async () => {
  let n = 0;
  assert.deepEqual(await confirmedQuote(() => (n++ ? ok(5)() : noRoute()), ok(7)), { status: "ok", exit: 5 });
});
test("other errors and empty quotes are unknown", async () => {
  assert.deepEqual(await confirmedQuote(() => Promise.reject(new Error("500")), ok(7)), { status: "unknown" });
  assert.deepEqual(await confirmedQuote(ok(0), ok(7)), { status: "unknown" });
});
test("reasons use only known figures", () => {
  assert.deepEqual(reasons({ paper: 100 }), []);
  assert.equal(reasons({ paper: 1000, liquidity: "100", volume: 0, freeze: true }).length, 3);
});
test("main pool is the deepest, history covers 30 days", () => {
  const p = (r) => ({ attributes: { reserve_in_usd: r, pool_created_at: "2026-11-25T00:00:00Z" } });
  assert.equal(mainPool([p("5"), p("50")]).attributes.reserve_in_usd, "50");
  assert.equal(mainPool([]), null);
  const now = Date.parse("2026-12-05T00:00:00Z"), ts = (d) => now / 1000 - d * 86400;
  const out = describePool(p("50"), [[ts(1), 1, 1, 1, 1, 9], [ts(40), 1, 1, 1, 1, 9], [ts(2), 1, 1, 1, 1, 0]], now);
  assert.equal(out.ageDays, 10);
  assert.equal(out.days.length, 1);
});
test("limiter and cache expire", () => {
  const allow = limiter(2, 100);
  assert.deepEqual([allow("a", 0), allow("a", 1), allow("a", 2), allow("a", 200)], [true, true, false, true]);
  const c = cache(100); c.set("k", 1, 0);
  assert.equal(c.get("k", 50), 1);
  assert.equal(c.get("k", 150), null);
});
