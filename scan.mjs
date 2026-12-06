// Network calls and the scan itself, emitting events as results arrive.
import { verdictFor, confirmedQuote, reasons, mainPool, describePool } from "./logic.mjs";

const RPC = process.env.SOLANA_RPC || "https://api.mainnet-beta.solana.com";
const CG = "https://pro-api.coingecko.com/api/v3/onchain";
const SOL = "So11111111111111111111111111111111111111112";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const PROGRAMS = ["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function json(url, opts = {}) {
  const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(20000) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(`${res.status} ${body.error?.message || body.error || ""}`), { status: res.status });
  return body;
}
export const cg = (path) => json(CG + path, { headers: { "x-cg-pro-api-key": process.env.COINGECKO_API_KEY } });
export async function rpc(method, params) {
  const out = await json(RPC, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (out.error) throw new Error(out.error.message);
  return out.result;
}

// One shared queue, so parallel scans still respect Jupiter's rate limit.
let queue = Promise.resolve();
function quote(mint, raw) {
  const run = queue.then(async () => {
    const q = new URLSearchParams({ inputMint: mint, outputMint: USDC, amount: String(raw) });
    const headers = process.env.JUPITER_API_KEY ? { "x-api-key": process.env.JUPITER_API_KEY } : {};
    const call = () => json(`https://api.jup.ag/swap/v2/order?${q}`, { headers });
    try {
      return await call().catch(async (e) => { if (e.status !== 429) throw e; await sleep(5000); return call(); });
    } finally {
      await sleep(2100);
    }
  });
  queue = run.catch(() => {});
  return run.then((o) => Number(o.outAmount || 0) / 1e6);
}

async function balances(wallet) {
  const totals = new Map();
  for (const programId of PROGRAMS) {
    const out = await rpc("getTokenAccountsByOwner", [wallet, { programId }, { encoding: "jsonParsed" }]);
    for (const { account } of out.value) {
      const { mint, tokenAmount } = account.data.parsed.info;
      if (mint === USDC || tokenAmount.amount === "0" || tokenAmount.decimals === 0) continue;
      const t = totals.get(mint) || { mint, raw: 0n, decimals: tokenAmount.decimals };
      t.raw += BigInt(tokenAmount.amount);
      totals.set(mint, t);
    }
  }
  return [...totals.values()];
}

async function evidence(mints) {
  const info = Object.fromEntries(mints.map((m) => [m, {}]));
  await Promise.all([
    cg(`/networks/solana/tokens/multi/${mints.join(",")}`).then((out) => {
      for (const { attributes: a } of out.data) {
        if (info[a.address]) Object.assign(info[a.address], { symbol: a.symbol, liquidity: a.total_reserve_in_usd, volume: a.volume_usd?.h24 });
      }
    }).catch((e) => console.error("token data:", e.message)),
    rpc("getMultipleAccounts", [mints, { encoding: "jsonParsed" }]).then((out) => {
      out.value.forEach((acc, i) => {
        const p = acc?.data?.parsed?.info;
        if (p) info[mints[i]].freeze = Boolean(p.freezeAuthority);
      });
    }).catch((e) => console.error("mint data:", e.message)),
  ]);
  return info;
}

const control = () => quote(SOL, 100000000);

export async function scan(wallet, send, signal) {
  send({ type: "status", message: "Reading the wallet on Solana" });
  const tokens = await balances(wallet);
  send({ type: "status", message: `Pricing ${tokens.length} tokens with CoinGecko` });
  const px = {};
  for (let i = 0; i < tokens.length; i += 30) {
    const out = await cg(`/simple/networks/solana/token_price/${tokens.slice(i, i + 30).map((t) => t.mint).join(",")}`);
    Object.assign(px, out.data?.attributes?.token_prices);
  }
  const ranked = tokens
    .map((t) => ({ ...t, paper: (Number(t.raw) / 10 ** t.decimals) * Number(px[t.mint] || 0) }))
    .filter((t) => t.paper >= 1)
    .sort((a, b) => b.paper - a.paper);
  const top = ranked.slice(0, 10);
  const why = top.length ? await evidence(top.map((t) => t.mint)) : {};
  send({ type: "scope", found: tokens.length, priced: ranked.length, checking: top.length, paper: top.reduce((s, t) => s + t.paper, 0) });
  if (top.length) {
    // Control quote: if SOL cannot be quoted, no token may be reported as having no route.
    if (!(await control())) throw new Error("control quote failed");
  }
  for (const t of top) {
    if (signal.aborted) return;
    const q = await confirmedQuote(() => quote(t.mint, t.raw), control);
    const exit = q.status === "ok" ? q.exit : q.status === "noroute" ? 0 : null;
    const verdict = q.status === "ok" ? verdictFor(q.exit, t.paper) : q.status;
    const facts = why[t.mint];
    send({ type: "token", mint: t.mint, paper: t.paper, exit, verdict, ...facts, reasons: reasons({ paper: t.paper, ...facts }), at: new Date().toISOString() });
  }
  send({ type: "done", at: new Date().toISOString() });
}

export const SIZES = [1, 5, 10, 25, 50, 75, 100];

// Quote one holding at several sizes. Each result is a real quote, nothing is interpolated.
export async function ladder(wallet, mint, send, signal) {
  const out = await rpc("getTokenAccountsByOwner", [wallet, { mint }, { encoding: "jsonParsed" }]);
  let raw = 0n, decimals = 0;
  for (const { account } of out.value) {
    const a = account.data.parsed.info.tokenAmount;
    raw += BigInt(a.amount); decimals = a.decimals;
  }
  if (!raw) return send({ type: "error", message: "This wallet no longer holds that token." });
  const data = await cg(`/simple/networks/solana/token_price/${mint}`);
  const price = Number(data.data?.attributes?.token_prices?.[mint] || 0);
  if (!price) return send({ type: "error", message: "CoinGecko has no current price for that token." });
  if (!(await control())) throw new Error("control quote failed");
  for (const pct of SIZES) {
    if (signal.aborted) return;
    const part = (raw * BigInt(pct)) / 100n;
    if (!part) { send({ type: "size", pct, status: "unknown" }); continue; }
    const amount = Number(part) / 10 ** decimals;
    const e = { type: "size", pct, amount, paper: amount * price, at: new Date().toISOString() };
    Object.assign(e, await confirmedQuote(() => quote(mint, part), control));
    send(e);
  }
  send({ type: "done" });
}

// The token's largest pool and its recent trading, both from CoinGecko.
export async function pool(mint, send) {
  const found = await cg(`/networks/solana/tokens/${mint}/pools`);
  const main = mainPool(found.data || []);
  if (!main) return send({ type: "error", message: "CoinGecko lists no pool for this token." });
  const history = await cg(`/networks/solana/pools/${main.attributes.address}/ohlcv/day?limit=30&currency=usd&token=${mint}`)
    .then((o) => o.data.attributes.ohlcv_list)
    .catch((e) => { console.error("pool history:", e.message); return null; });
  send({ type: "pool", pools: found.data.length, ...describePool(main, history) });
  send({ type: "done", partial: !history });
}
