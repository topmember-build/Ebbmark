// Ebbmark first-hour proof. Data by Coingecko API.
// Run (Node 20.6+): node --env-file=.env ebbmark-proof.mjs <WALLET_ADDRESS>
// .env needs: COINGECKO_API_KEY=...
const wallet = process.argv[2];
const KEY = process.env.COINGECKO_API_KEY;
if (!wallet || !KEY) throw new Error("Pass a wallet address and set COINGECKO_API_KEY");

const RPC = process.env.SOLANA_RPC || "https://api.mainnet-beta.solana.com";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const PROGRAMS = [
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", // SPL Token
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", // Token-2022
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function json(url, opts) {
  const res = await fetch(url, opts);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${res.status} ${JSON.stringify(body).slice(0, 200)}`);
  return body;
}

async function balances() {
  const totals = new Map();
  for (const programId of PROGRAMS) {
    const out = await json(RPC, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0", id: 1, method: "getTokenAccountsByOwner",
        params: [wallet, { programId }, { encoding: "jsonParsed" }],
      }),
    });
    if (out.error) throw new Error(out.error.message);
    for (const { account } of out.result.value) {
      const { mint, tokenAmount } = account.data.parsed.info;
      if (mint === USDC || tokenAmount.amount === "0" || tokenAmount.decimals === 0) continue;
      const t = totals.get(mint) || { mint, raw: 0n, decimals: tokenAmount.decimals };
      t.raw += BigInt(tokenAmount.amount);
      totals.set(mint, t);
    }
  }
  return [...totals.values()];
}

// Price every token in batches, so we can rank by value instead of taking the first 10.
async function prices(mints) {
  const all = {};
  for (let i = 0; i < mints.length; i += 30) {
    const out = await json(
      `https://pro-api.coingecko.com/api/v3/onchain/simple/networks/solana/token_price/${mints.slice(i, i + 30).join(",")}`,
      { headers: { "x-cg-pro-api-key": KEY } },
    );
    Object.assign(all, out.data?.attributes?.token_prices);
  }
  return all;
}

async function exitValue(t) {
  const q = new URLSearchParams({ inputMint: t.mint, outputMint: USDC, amount: t.raw.toString() });
  const headers = process.env.JUPITER_API_KEY ? { "x-api-key": process.env.JUPITER_API_KEY } : {};
  const out = await json(`https://api.jup.ag/swap/v2/order?${q}`, { headers });
  return Number(out.outAmount || 0) / 1e6;
}

// Why: pool liquidity and volume from CoinGecko, freeze authority straight from the Solana mint.
async function evidence(mints) {
  const info = Object.fromEntries(mints.map((m) => [m, {}]));
  try {
    const out = await json(
      `https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/multi/${mints.join(",")}`,
      { headers: { "x-cg-pro-api-key": KEY } },
    );
    for (const { attributes: a } of out.data) {
      Object.assign(info[a.address] || {}, { symbol: a.symbol, liquidity: a.total_reserve_in_usd, volume: a.volume_usd?.h24 });
    }
  } catch (err) {
    console.log("CoinGecko token data unavailable:", err.message);
  }
  try {
    const out = await json(RPC, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getMultipleAccounts", params: [mints, { encoding: "jsonParsed" }] }),
    });
    out.result.value.forEach((acc, i) => {
      const parsed = acc?.data?.parsed?.info;
      if (parsed) info[mints[i]].freeze = parsed.freezeAuthority ? "yes" : "no";
    });
  } catch (err) {
    console.log("Mint data unavailable:", err.message);
  }
  return info;
}

const usd = (v) => (v == null ? "unknown" : `$${Number(v).toFixed(0)}`);

// Control: if SOL itself cannot be quoted, Jupiter is the problem, not the wallet's tokens.
const control = await exitValue({ mint: "So11111111111111111111111111111111111111112", raw: 100000000n });
if (!control) throw new Error("Control quote (0.1 SOL) returned nothing");
console.log(`Control OK: 0.1 SOL = $${control.toFixed(2)}`);

const tokens = await balances();
const px = await prices(tokens.map((t) => t.mint));
const ranked = tokens
  .map((t) => ({ ...t, paper: (Number(t.raw) / 10 ** t.decimals) * Number(px[t.mint] || 0) }))
  .filter((t) => t.paper >= 1)
  .sort((a, b) => b.paper - a.paper);
console.log(`${tokens.length} tokens found, ${ranked.length} priced at $1 or more, quoting the top 10`);

const top = ranked.slice(0, 10);
const why = top.length ? await evidence(top.map((t) => t.mint)) : {};
console.log(`Checked at ${new Date().toISOString()}`);

let paper = 0, exit = 0, noRoute = 0, unknown = 0;
for (const t of top) {
  await sleep(2100); // keyless Jupiter limit is 0.5 requests per second
  const w = why[t.mint];
  const label = `${w.symbol || "?"} ${t.mint}  paper $${t.paper.toFixed(2)}`;
  const facts = `    liquidity ${usd(w.liquidity)} | 24h volume ${usd(w.volume)} | freeze authority ${w.freeze || "unknown"}`;
  try {
    const e = await exitValue(t);
    paper += t.paper; exit += e;
    console.log(`${label}  exit $${e.toFixed(2)}`);
  } catch (err) {
    if (err.message.includes("Failed to get quotes")) {
      paper += t.paper; noRoute++;
      console.log(`${label}  NO ROUTE (counted as $0 exit)`);
    } else {
      unknown++;
      console.log(`${label}  unknown, left out of totals: ${err.message}`);
    }
  }
  console.log(facts);
}
console.log(`\nPaper $${paper.toFixed(2)} | Ebbmark $${exit.toFixed(2)} | no route ${noRoute} | unknown ${unknown}`);
console.log("Each quote is for selling that token alone. Data by Coingecko API");
