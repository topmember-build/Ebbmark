// Ebbmark server. Keeps API keys out of the browser. No dependencies.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { scan, ladder } from "./scan.mjs";

if (!process.env.COINGECKO_API_KEY) throw new Error("Set COINGECKO_API_KEY in .env");
const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || "127.0.0.1";
let active = 0;

createServer(async (req, res) => {
  // A malformed path must not take the server down.
  let url;
  try { url = new URL("http://localhost" + req.url); }
  catch { res.writeHead(400); return res.end("Bad request"); }
  if (url.pathname === "/") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return res.end(await readFile(new URL("./public/index.html", import.meta.url)));
  }
  if (/^\/brand\/ebbmark-[a-z-]+\.svg$/.test(url.pathname)) {
    try {
      const file = await readFile(new URL("./public" + url.pathname, import.meta.url));
      res.writeHead(200, { "content-type": "image/svg+xml" });
      return res.end(file);
    } catch { /* falls through to 404 */ }
  }
  if (url.pathname !== "/api/scan" && url.pathname !== "/api/sizes") { res.writeHead(404); return res.end("Not found"); }

  const wallet = url.searchParams.get("wallet") || "";
  res.writeHead(200, { "content-type": "application/x-ndjson", "cache-control": "no-store" });
  const send = (e) => res.write(JSON.stringify(e) + "\n");
  const sizing = url.pathname === "/api/sizes";
  const mint = url.searchParams.get("mint") || "";
  const address = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
  if (!address.test(wallet) || (sizing && !address.test(mint))) {
    send({ type: "error", message: "That is not a Solana address." });
    return res.end();
  }
  if (active >= 3) {
    send({ type: "error", message: "Busy with other scans. Try again in a minute." });
    return res.end();
  }
  active++;
  const gone = new AbortController();
  res.on("close", () => gone.abort());
  try {
    await (sizing ? ladder(wallet, mint, send, gone.signal) : scan(wallet, send, gone.signal));
  } catch (err) {
    console.error(err.message);
    send({ type: "error", message: "The check stopped: a data source did not answer. Try again shortly." });
  } finally {
    active--;
    res.end();
  }
}).listen(PORT, HOST, () => console.log(`Ebbmark on http://localhost:${PORT}`));
