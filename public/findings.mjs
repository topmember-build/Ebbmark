// Plain-language findings, sharing text and CSV. Built only from figures the scan returned.
const usd = (v) => "$" + Math.round(Number(v)).toLocaleString("en-US");

export function summarize(list) {
  const known = list.filter((t) => t.verdict !== "unknown");
  if (!known.length) return null;
  const sum = (a, f) => a.reduce((s, t) => s + f(t), 0);
  const paper = sum(known, (t) => t.paper), exit = sum(known, (t) => t.exit);
  const gaps = known.map((t) => ({ t, gap: t.paper - t.exit })).sort((a, b) => b.gap - a.gap);
  return {
    count: known.length, unknown: list.length - known.length, paper, exit,
    share: paper ? exit / paper * 100 : 0,
    noRoute: known.filter((t) => t.verdict === "noroute").length,
    biggest: gaps[0].t,
  };
}

export function findings(list) {
  const s = summarize(list);
  if (!s) return "";
  const b = s.biggest;
  const lines = [
    `${s.share < 90 ? "Only " : ""}${s.share.toFixed(1)}% of this wallet's checked paper value (${usd(s.paper)}) was quoted for sale (${usd(s.exit)}).`,
    s.noRoute ? `${s.noRoute} of ${s.count} checked tokens had no sell route.` : `Every checked token had a sell route.`,
    `The largest gap is ${b.symbol || "an unnamed token"}: ${usd(b.paper)} on paper, ${b.verdict === "noroute" ? "no quote" : usd(b.exit) + " quoted"}` +
      (b.liquidity != null ? `, with ${usd(b.liquidity)} of pool liquidity.` : "."),
  ];
  if (s.unknown) lines.push(`${s.unknown} token(s) could not be checked and are left out.`);
  return lines.join(" ");
}

export function shareText(list, link, when = new Date()) {
  const s = summarize(list);
  if (!s) return "";
  return `${findings(list)} Checked ${when.toISOString().slice(0, 16).replace("T", " ")} UTC with Ebbmark. Quotes change and are not guarantees.\n${link}\nData by CoinGecko API`;
}

const cell = (v) => {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
export function toCsv(list) {
  const head = ["symbol", "mint", "paper_usd", "quoted_exit_usd", "verdict", "pool_liquidity_usd", "volume_24h_usd", "freeze_authority", "checked_at_utc"];
  const rows = list.map((t) => [t.symbol, t.mint, t.paper, t.exit, t.verdict, t.liquidity, t.volume, t.freeze == null ? "" : t.freeze ? "yes" : "no", t.at]);
  return [head, ...rows].map((r) => r.map(cell).join(",")).join("\n") + "\n";
}
