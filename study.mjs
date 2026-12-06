// Snapshot study: how much of large holders' paper value is quoted for sale.
// Run: npm run study   (needs COINGECKO_API_KEY with Analyst access; JUPITER_API_KEY recommended)
// Writes public/study.json (aggregate only, safe to publish) and study/raw.json (addresses, kept out of git).
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { scan, cg, rpc } from "./scan.mjs";
import { seedTokens, candidates, isPlainWallet, aggregate } from "./study-lib.mjs";

if (!process.env.COINGECKO_API_KEY) throw new Error("Set COINGECKO_API_KEY in .env");
const SEEDS = Number(process.env.STUDY_SEEDS || 10), WALLETS = Number(process.env.STUDY_WALLETS || 30);
const RAW = new URL("./study/raw.json", import.meta.url), OUT = new URL("./public/study.json", import.meta.url);
if (process.argv.includes("--fresh")) await rm(RAW, { force: true });
await mkdir(new URL("./study/", import.meta.url), { recursive: true });
const save = (state) => writeFile(RAW, JSON.stringify(state, null, 1));
let state = await readFile(RAW, "utf8").then(JSON.parse).catch(() => null);

if (!state || state.params.seeds !== SEEDS || state.params.wallets !== WALLETS) {
  console.log("Choosing tokens from CoinGecko trending Solana pools");
  const trending = await cg("/networks/solana/trending_pools?include=base_token,quote_token&page=1");
  const seeds = seedTokens(trending.data || [], trending.included || [], SEEDS);
  if (!seeds.length) throw new Error("CoinGecko returned no trending pools");
  const holders = [];
  for (const s of seeds) {
    const out = await cg(`/networks/solana/tokens/${s.mint}/top_holders?holders=40`);
    holders.push(out.data?.attributes?.holders || []);
  }
  const list = candidates(holders).slice(0, WALLETS * 4), plain = [];
  for (let i = 0; i < list.length; i += 100) {
    const chunk = list.slice(i, i + 100);
    const res = await rpc("getMultipleAccounts", [chunk, { encoding: "base64" }]);
    res.value.forEach((acc, j) => { if (isPlainWallet(acc)) plain.push(chunk[j]); });
  }
  state = { params: { seeds: SEEDS, wallets: WALLETS }, startedAt: new Date().toISOString(), seeds, wallets: plain.slice(0, WALLETS), done: {} };
  await save(state);
}
console.log(`${state.seeds.length} seed tokens, ${state.wallets.length} wallets (${Object.keys(state.done).length} already done)`);

for (const [i, wallet] of state.wallets.entries()) {
  if (state.done[wallet]) continue;
  const tokens = []; let found = 0, priced = 0;
  try {
    await scan(wallet, (e) => {
      if (e.type === "scope") { found = e.found; priced = e.priced; }
      if (e.type === "token") tokens.push({ mint: e.mint, symbol: e.symbol, paper: e.paper, exit: e.exit, verdict: e.verdict, liquidity: e.liquidity ?? null });
    }, new AbortController().signal);
    state.done[wallet] = { found, priced, tokens };
  } catch (err) {
    console.error(`wallet ${i + 1}: ${err.message}`);
    state.done[wallet] = { error: err.message, tokens: [] };
  }
  await save(state);
  console.log(`${i + 1}/${state.wallets.length} done`);
}

const result = aggregate(state.wallets.map((w) => state.done[w]), {
  generatedAt: new Date().toISOString(), startedAt: state.startedAt, walletsRequested: WALLETS,
  seedTokens: state.seeds.map((s) => s.symbol || s.mint.slice(0, 4) + "…" + s.mint.slice(-4)),
});
await writeFile(OUT, JSON.stringify(result, null, 1) + "\n");
console.log(`Wrote public/study.json: ${result.wallets.scanned} wallets, ${result.positions.checked} positions, ${result.value.quotedSharePct?.toFixed(1)}% of paper value quoted`);
