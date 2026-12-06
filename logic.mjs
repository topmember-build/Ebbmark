// Pure rules, kept apart from network code so they can be tested.
export const SELLABLE = 0.9;
export const verdictFor = (exit, paper) => (exit / paper >= SELLABLE ? "sellable" : "loss");
export const isNoRoute = (err) => err.message.includes("Failed to get quotes");

// "No route" is only reported if the token fails twice and a SOL control quote still works afterwards.
export async function confirmedQuote(quoteToken, quoteControl) {
  const attempt = async () => {
    try {
      const value = await quoteToken();
      return value > 0 ? { status: "ok", exit: value } : { status: "unknown" };
    } catch (e) {
      return { status: isNoRoute(e) ? "noroute" : "unknown" };
    }
  };
  const first = await attempt();
  if (first.status !== "noroute") return first;
  const second = await attempt();
  if (second.status !== "noroute") return second;
  try { return (await quoteControl()) > 0 ? second : { status: "unknown" }; }
  catch { return { status: "unknown" }; }
}

// Plain-language context for a holding, built only from figures that were returned.
export function reasons({ paper, liquidity, volume, freeze }) {
  const out = [];
  const liq = liquidity == null ? null : Number(liquidity);
  if (liq != null && paper > liq) {
    const times = paper / Math.max(liq, 1);
    out.push(liq < 1 ? "Reported liquidity is under $1" : `Holding is ${times >= 10 ? Math.round(times).toLocaleString("en-US") : times.toFixed(1)} times the reported liquidity`);
  }
  if (volume != null && Number(volume) < paper) out.push(Number(volume) === 0 ? "No trading volume reported in 24 hours" : "Holding is larger than a full day of trading volume");
  if (freeze) out.push("Freeze authority is set, so whoever holds it can freeze token accounts");
  return out;
}

const DAY = 86400000;
const num = (v) => (v == null || v === "" ? null : Number(v));

export function mainPool(pools) {
  return [...pools].sort((a, b) => Number(b.attributes.reserve_in_usd || 0) - Number(a.attributes.reserve_in_usd || 0))[0] || null;
}

export function describePool(pool, candles, now = Date.now()) {
  const a = pool.attributes;
  const created = Date.parse(a.pool_created_at);
  const t = a.transactions?.h24 || {};
  const recent = candles && candles
    .filter(([ts, , , , , v]) => ts * 1000 > now - 30 * DAY && v > 0)
    .map(([ts, , , , close, volume]) => ({ ts, close, volume }))
    .sort((x, y) => x.ts - y.ts);
  return {
    name: a.name, address: a.address,
    liquidity: num(a.reserve_in_usd), volume: num(a.volume_usd?.h24), change: num(a.price_change_percentage?.h24),
    ageDays: Number.isFinite(created) ? Math.max(0, Math.floor((now - created) / DAY)) : null,
    buys: t.buys ?? null, sells: t.sells ?? null, buyers: t.buyers ?? null, sellers: t.sellers ?? null,
    days: recent,
  };
}

// Small in-memory limits. Each running copy of the server keeps its own.
export function limiter(max, windowMs) {
  const hits = new Map();
  return (key, now = Date.now()) => {
    if (hits.size > 5000) hits.clear();
    const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (recent.length >= max) { hits.set(key, recent); return false; }
    hits.set(key, [...recent, now]);
    return true;
  };
}
export function cache(ttlMs, max = 100) {
  const items = new Map();
  return {
    get(key, now = Date.now()) { const i = items.get(key); return i && now - i.at < ttlMs ? i.value : null; },
    set(key, value, now = Date.now()) { if (items.size >= max) items.delete(items.keys().next().value); items.set(key, { at: now, value }); },
  };
}
