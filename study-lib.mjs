// Pure helpers for the snapshot study: choosing wallets and summarising results. No network here.
const SYSTEM = "11111111111111111111111111111111";
const IGNORED = new Set([
  "So11111111111111111111111111111111111111112",
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
]);

// Seed tokens from pools: the token in each pool that is not SOL or a stablecoin, first seen first.
export function seedTokens(pools, included = [], limit = 10) {
  const symbols = new Map(included.filter((i) => i.type === "token").map((i) => [i.attributes.address, i.attributes.symbol]));
  const out = [], seen = new Set();
  for (const p of pools) {
    for (const side of ["base_token", "quote_token"]) {
      const mint = (p.relationships?.[side]?.data?.id || "").replace(/^solana_/, "");
      if (!mint || IGNORED.has(mint) || seen.has(mint)) continue;
      seen.add(mint); out.push({ mint, symbol: symbols.get(mint) || null });
      break;
    }
    if (out.length >= limit) break;
  }
  return out;
}

// Fixed rule, no judgement: rank 1 of every seed, then rank 2 of every seed, and so on.
// Labelled holders (exchanges, pools and the like) are skipped.
export function candidates(holdersBySeed) {
  const out = [], seen = new Set();
  const depth = Math.max(0, ...holdersBySeed.map((h) => h.length));
  for (let r = 0; r < depth; r++) {
    for (const list of holdersBySeed) {
      const h = list[r];
      if (!h || h.label || seen.has(h.address)) continue;
      seen.add(h.address); out.push(h.address);
    }
  }
  return out;
}

// A normal wallet is an account owned by the System Program. Token accounts, pools and programs are not.
export const isPlainWallet = (account) => Boolean(account && account.owner === SYSTEM && !account.executable);

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };
const pct = (a, b) => (b ? a / b * 100 : null);

export function aggregate(records, meta) {
  const scanned = records.filter((r) => !r.error);
  const withTokens = scanned.map((r) => ({ ...r, known: r.tokens.filter((t) => t.verdict !== "unknown") })).filter((r) => r.known.length);
  const positions = withTokens.flatMap((r) => r.known);
  const sum = (xs, f) => xs.reduce((s, x) => s + f(x), 0);
  const paper = sum(positions, (t) => t.paper), exit = sum(positions, (t) => t.exit);
  const verdicts = Object.fromEntries(["sellable", "loss", "noroute"].map((v) => [v, positions.filter((t) => t.verdict === v).length]));
  const withLiq = positions.filter((t) => t.liquidity != null);
  const above = withLiq.filter((t) => t.paper > Number(t.liquidity)), below = withLiq.filter((t) => t.paper <= Number(t.liquidity));
  const noRoute = (xs) => xs.filter((t) => t.verdict === "noroute").length;
  const shares = withTokens.map((r) => pct(sum(r.known, (t) => t.exit), sum(r.known, (t) => t.paper))).filter((v) => v != null);
  return {
    ...meta,
    wallets: { requested: meta.walletsRequested, scanned: scanned.length, failed: records.length - scanned.length, withPricedTokens: withTokens.length },
    positions: { checked: positions.length, unknownLeftOut: sum(scanned, (r) => r.tokens.length) - positions.length, ...verdicts },
    value: {
      paper, exit, quotedSharePct: pct(exit, paper), medianWalletSharePct: median(shares),
      noRoutePaper: sum(positions.filter((t) => t.verdict === "noroute"), (t) => t.paper),
      // The few biggest positions, so a total dominated by them can be seen as such.
      largest: [...positions].sort((a, b) => b.paper - a.paper).slice(0, 3).map((t) => ({
        symbol: t.symbol || null, paper: t.paper, liquidity: t.liquidity == null ? null : Number(t.liquidity), verdict: t.verdict, pctOfPaper: pct(t.paper, paper),
      })),
    },
    liquidity: {
      positionsWithLiquidity: withLiq.length,
      holdingLargerThanPool: { n: above.length, noRoute: noRoute(above) },
      holdingWithinPool: { n: below.length, noRoute: noRoute(below) },
    },
    perWallet: withTokens.map((r, i) => ({
      id: "w" + String(i + 1).padStart(2, "0"),
      paper: sum(r.known, (t) => t.paper), exit: sum(r.known, (t) => t.exit), positions: r.known.length, noRoute: noRoute(r.known),
    })),
  };
}
