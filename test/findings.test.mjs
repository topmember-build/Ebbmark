import test from "node:test";
import assert from "node:assert/strict";
import { summarize, findings, shareText, toCsv } from "../public/findings.mjs";

const list = [
  { symbol: "THIN", mint: "A", paper: 150000, exit: 0, verdict: "noroute", liquidity: "118", at: "t" },
  { symbol: "DEEP", mint: "B", paper: 20000, exit: 19000, verdict: "sellable", liquidity: "500000", at: "t" },
  { symbol: "?", mint: "C", paper: 5, exit: null, verdict: "unknown" },
];
test("unknown tokens are left out of the summary", () => {
  const s = summarize(list);
  assert.equal(s.count, 2); assert.equal(s.unknown, 1); assert.equal(s.noRoute, 1);
  assert.equal(s.share.toFixed(1), "11.2");
});
test("findings only state returned figures", () => {
  const t = findings(list);
  assert.match(t, /11\.2%/); assert.match(t, /1 of 2 checked tokens had no sell route/);
  assert.match(t, /THIN: \$150,000 on paper, no quote, with \$118 of pool liquidity/);
  assert.match(t, /1 token\(s\) could not be checked/);
  assert.equal(findings([]), "");
});
test("wording does not say only for a high share", () => {
  const high = [{ symbol: "A", mint: "A", paper: 1000, exit: 995, verdict: "sellable", liquidity: "9" }];
  assert.match(findings(high), /^99\.5% of this wallet/);
  assert.match(findings(list), /^Only 11\.2%/);
});
test("share text carries link, time and attribution", () => {
  const t = shareText(list, "https://x.test/?wallet=W", new Date("2026-12-06T10:00:00Z"));
  assert.match(t, /2026-12-06 10:00 UTC/); assert.match(t, /https:\/\/x\.test/); assert.match(t, /Data by CoinGecko API/);
});
test("csv escapes quotes and spreadsheet formulas", () => {
  const csv = toCsv([{ symbol: '=SUM(1),"x"', mint: "A", paper: 1, exit: 0, verdict: "noroute" }]);
  assert.match(csv, /"'=SUM\(1\),""x"""/);
  assert.equal(csv.split("\n")[0].split(",")[0], "symbol");
});
