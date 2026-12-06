import test from "node:test";
import assert from "node:assert/strict";
import { seedTokens, candidates, isPlainWallet, aggregate } from "../study-lib.mjs";

const pool = (b, q) => ({ relationships: { base_token: { data: { id: "solana_" + b } }, quote_token: { data: { id: "solana_" + q } } } });
const SOL = "So11111111111111111111111111111111111111112";

test("seed tokens skip SOL and stables, dedupe, keep order and symbols", () => {
  const inc = [{ type: "token", attributes: { address: "AAA", symbol: "AA" } }];
  const out = seedTokens([pool(SOL, "AAA"), pool("AAA", SOL), pool("BBB", SOL)], inc, 10);
  assert.deepEqual(out, [{ mint: "AAA", symbol: "AA" }, { mint: "BBB", symbol: null }]);
  assert.equal(seedTokens([pool("X", SOL), pool("Y", SOL)], [], 1).length, 1);
});
test("candidates go rank by rank across tokens, skipping labels and duplicates", () => {
  const h = (address, label = null) => ({ address, label });
  const out = candidates([[h("a"), h("b", "Raydium"), h("c")], [h("d"), h("a"), h("e")]]);
  assert.deepEqual(out, ["a", "d", "c", "e"]);
});
test("only system-owned, non-executable accounts count as wallets", () => {
  const sys = "11111111111111111111111111111111";
  assert.equal(isPlainWallet({ owner: sys, executable: false }), true);
  assert.equal(isPlainWallet({ owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" }), false);
  assert.equal(isPlainWallet({ owner: sys, executable: true }), false);
  assert.equal(isPlainWallet(null), false);
});
const t = (verdict, paper, exit, liquidity) => ({ verdict, paper, exit, liquidity });
test("aggregate counts only known positions and splits by pool size", () => {
  const out = aggregate([
    { tokens: [t("noroute", 1000, 0, "100"), t("sellable", 200, 190, "5000"), t("unknown", 50, null, "10")] },
    { tokens: [t("loss", 100, 50, "10000")] },
    { error: "boom", tokens: [] },
    { tokens: [] },
  ], { walletsRequested: 4, generatedAt: "x" });
  assert.deepEqual(out.wallets, { requested: 4, scanned: 3, failed: 1, withPricedTokens: 2 });
  assert.equal(out.positions.checked, 3); assert.equal(out.positions.unknownLeftOut, 1);
  assert.equal(out.value.paper, 1300); assert.equal(out.value.exit, 240);
  assert.deepEqual(out.liquidity.holdingLargerThanPool, { n: 1, noRoute: 1 });
  assert.deepEqual(out.liquidity.holdingWithinPool, { n: 2, noRoute: 0 });
  assert.equal(out.value.medianWalletSharePct, (15.833333333333332 + 50) / 2);
  assert.equal(out.perWallet[0].id, "w01");
  assert.equal(out.value.largest[0].paper, 1000); assert.equal(out.value.largest[0].verdict, "noroute");
  assert.equal(Math.round(out.value.largest[0].pctOfPaper), 77); assert.equal(out.value.noRoutePaper, 1000);
  assert.ok(!JSON.stringify(out).includes("mint"));
});
