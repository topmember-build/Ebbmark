// Ebbmark request handler, shared by the local server and Vercel. Keeps API keys out of the browser.
import { readFile } from "node:fs/promises";
import { scan, ladder, pool } from "./scan.mjs";
import { limiter, cache } from "./logic.mjs";

if (!process.env.COINGECKO_API_KEY) throw new Error("Set COINGECKO_API_KEY in .env");
let active = 0;
const allow = limiter(8, 60000);
const saved = cache(60000);
const address = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
// Vercel sets x-forwarded-for itself. Elsewhere a visitor could fake it, so use the socket.
const visitor = (req) => (process.env.VERCEL && String(req.headers["x-forwarded-for"] || "").split(",")[0].trim()) || req.socket.remoteAddress;

export default async function handler(req, res) {
  // A malformed path must not take the server down.
  let url;
  try { url = new URL("http://localhost" + req.url); }
  catch { res.writeHead(400); return res.end("Bad request"); }
  if (url.pathname === "/") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return res.end(await readFile(new URL("./public/index.html", import.meta.url)));
  }
  const files = { "/findings.mjs": "text/javascript; charset=utf-8", "/study.html": "text/html; charset=utf-8", "/study.json": "application/json" };
  if (files[url.pathname]) {
    try {
      const file = await readFile(new URL("./public" + url.pathname, import.meta.url));
      res.writeHead(200, { "content-type": files[url.pathname] });
      return res.end(file);
    } catch { res.writeHead(404); return res.end("Not found"); }
  }
  if (/^\/brand\/ebbmark-[a-z-]+\.svg$/.test(url.pathname)) {
    try {
      const file = await readFile(new URL("./public" + url.pathname, import.meta.url));
      res.writeHead(200, { "content-type": "image/svg+xml" });
      return res.end(file);
    } catch { /* falls through to 404 */ }
  }
  if (url.pathname === "/api/example") {
    const example = process.env.EXAMPLE_WALLET || "";
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify({ wallet: address.test(example) ? example : null }));
  }
  const kind = { "/api/scan": "scan", "/api/sizes": "sizes", "/api/pool": "pool" }[url.pathname];
  if (!kind) { res.writeHead(404); return res.end("Not found"); }

  const wallet = url.searchParams.get("wallet") || "";
  const mint = url.searchParams.get("mint") || "";
  res.writeHead(200, { "content-type": "application/x-ndjson", "cache-control": "no-store" });
  const line = (e) => res.write(JSON.stringify(e) + "\n");
  const stop = (message) => { line({ type: "error", message }); res.end(); };
  if ((kind !== "pool" && !address.test(wallet)) || (kind !== "scan" && !address.test(mint))) return stop("That is not a Solana address.");

  // A repeat within a minute replays the same results, with their original times.
  const key = `${kind}:${wallet}:${mint}`;
  const hit = saved.get(key);
  if (hit) { hit.forEach(line); return res.end(); }
  if (!allow(visitor(req))) return stop("Too many checks from your connection. Wait a minute and try again.");
  const quoting = kind !== "pool";
  if (quoting && active >= 3) return stop("Busy with other scans. Try again in a minute.");
  if (quoting) active++;
  const gone = new AbortController();
  res.on("close", () => gone.abort());
  const events = [];
  const send = (e) => { events.push(e); line(e); };
  try {
    if (kind === "scan") await scan(wallet, send, gone.signal);
    else if (kind === "sizes") await ladder(wallet, mint, send, gone.signal);
    else await pool(mint, send);
    // Only complete results with nothing unknown are worth replaying.
    const last = events.at(-1);
    if (last?.type === "done" && !last.partial && !events.some((e) => e.verdict === "unknown" || e.status === "unknown")) saved.set(key, events);
  } catch (err) {
    console.error(err.message);
    line({ type: "error", message: "The check stopped: a data source did not answer. Try again shortly." });
  } finally {
    if (quoting) active--;
    res.end();
  }
}
