<img src="public/brand/ebbmark-mark.svg" width="64" alt="">

# Ebbmark

Ebbmark turns CoinGecko onchain data into a clear picture of how much of a Solana wallet's paper value could really be sold. It checks any wallet, writes up what it finds, and includes a reproducible snapshot study of large holders.

Built for Long Tail, the Coingecko API x Superteam Solana hackathon (Analytics, Data & Media track). Built solo during the build window, December 2026, from the first commit.

**Live app:** https://ebbmark-online.vercel.app/
<<<<<<< HEAD
**Demo video:** https://youtu.be/nUM4Sr5QAvc
=======
**Demo video:** 
>>>>>>> e917cb292316f7f0e1a1edc4cdec6bd3a7e09239
**Snapshot study:** https://ebbmark-online.vercel.app/study.html

## The problem

A wallet balance multiplies each token by its last price. That price can come from a pool far too small to buy what you hold, so a balance can say far more than a sale would return. Ebbmark puts the balance next to a live sell quote and the CoinGecko pool data behind it, and says in plain words what the gap looks like. It is for anyone who reads, writes about or holds thinly traded Solana tokens and wants the numbers explained, not just listed.

## Screenshots

From live runs on 3 December 2026. Figures change between runs.

![Scan results: paper value, quoted exit and evidence per token](docs/scan-results.png)
![Sell sizes: quotes from 1% to 100% of one holding](docs/sell-sizes.png)
![A holding with no route at any tested size](docs/no-route-sizes.png)

## Run it

You need Node 20.6 or newer and a CoinGecko API key with onchain endpoint access. There are no packages to install.

```bash
git clone https://github.com/topmember-build/ebbmark.git
cd ebbmark
cp .env.example .env      # Windows: copy .env.example .env
# add your COINGECKO_API_KEY to .env
npm run dev
```

Open http://localhost:3000 and paste any Solana wallet address. A scan can take a minute or so, longer when many tokens have no route. Run the tests with `npm test`.

Set `EXAMPLE_WALLET` to a wallet you are happy to show publicly to add a "Try an example wallet" button.

To deploy on Vercel, import the repository, set the variables in the project settings and deploy; `api/` and `vercel.json` handle the rest. On a host that runs a long-lived server, set `HOST=0.0.0.0` and run `npm start`.

## What the data shows

In one real test run on 3 December 2026, a wallet's top 10 priced tokens were worth $240,314 on paper and were quoted at $17,415 to sell, 7.2% of paper value. Seven of the ten had no Jupiter route. The largest holding, $154,242 on paper, sat on $118 of pool liquidity and had no quote at any size down to 1%. These are figures from one wallet at one moment, not a market-wide study.

Every scan writes its own findings in plain language from the numbers it gets back. Results can be shared as a link, copied as a short summary, or downloaded as a CSV. A shared link contains the wallet address and runs a fresh scan.

## Snapshot study

Snapshot of 6 December 2026, 14:34 UTC: 30 large holders of trending Solana tokens, 146 positions checked. The typical wallet was quoted 81.6% of its paper value. Positions larger than their pool's reported liquidity had no route 6 of 23 times; positions within it, 0 of 123. Seventeen of the 23 oversized positions still had a route, so size is a risk signal, not a verdict. A value-weighted total is dominated by three positions with tiny pool liquidity and unreliable prices (one token using the symbol BTC had $238 of liquidity and a reported $36.6 billion), so the study leads with counts and the typical wallet. Small sample, trending tokens only. Full figures and method at [/study.html](https://ebbmark-online.vercel.app/study.html).

`npm run study` runs a reproducible snapshot: it takes the tokens in CoinGecko's trending Solana pools, collects their top holders (`/onchain/networks/solana/tokens/{address}/top_holders`), keeps only plain wallet accounts, scans up to 30 of them with the same rules as the app, and writes aggregate results to `public/study.json`. Wallet addresses stay in `study/raw.json`, which is not committed. Results are shown at `/study.html`. It needs a CoinGecko plan with holder access and takes 15 to 30 minutes, since quotes are paced for Jupiter's rate limit. A Jupiter key is recommended. The run can be stopped and resumed, and `--fresh` starts over.

The sample is large holders of trending tokens, so it leans towards unsellable positions. It is a snapshot, not a market-wide study.

## Architecture

```mermaid
flowchart TD
  B[Browser: scan, table, chart, sell sizes] <-->|streamed results| S[Ebbmark server: keeps keys, queues quotes]
  S -->|balances, freeze authority| R[Solana RPC]
  S -->|prices, liquidity, volume, pools, history, trending pools, top holders| C[Coingecko API]
  S -->|sell quotes into USDC| J[Jupiter]
```

## How Coingecko API is used

| Endpoint (under `/api/v3/onchain`) | Used for |
| --- | --- |
| `/simple/networks/solana/token_price/{addresses}` | Paper value of every token, and which 10 to check |
| `/networks/solana/tokens/multi/{addresses}` | Symbol, liquidity and 24h volume shown with each verdict, turned into plain-language reasons and plotted in the chart |
| `/networks/solana/tokens/{address}/pools` | The main pool behind a token: liquidity, age, 24h buys, sells, buyers and sellers |
| `/networks/solana/pools/{pool}/ohlcv/day` | 30 days of trading in that pool |
| `/networks/solana/trending_pools` | Seed tokens for the snapshot study |
| `/networks/solana/tokens/{address}/top_holders` | Large holders of those tokens, the wallets in the study |

## How Solana is used

- `getTokenAccountsByOwner` reads balances from the SPL Token and Token-2022 programs.
- `getMultipleAccounts` reads each mint's freeze authority.
- Exit quotes for each holding come from Jupiter, a Solana swap aggregator.

Ebbmark is read-only. It never connects a wallet, signs or sends a transaction.

## Verdicts

| Verdict | Rule |
| --- | --- |
| Sellable | Quote is at least 90% of paper value |
| At a loss | There is a quote below 90% of paper value |
| No route | Jupiter twice returned no quote for the full balance, and a SOL control quote still worked afterwards |
| Unknown | A check failed; left out of totals |

Before any verdict, a control quote for 0.1 SOL confirms Jupiter is answering.

**Sell sizes** quotes 1, 5, 10, 25, 50, 75 and 100% of one holding, and shows the largest tested size that keeps a chosen share of paper value. Nothing is interpolated.

## Limits

- Complete results are replayed for one minute, with their original times. Each visitor gets 8 uncached checks a minute. Both limits are held per running copy of the server.
- The snapshot study is one dated sample of large holders of trending tokens, not a market-wide result.
- Top 10 tokens priced at $1 or more. SOL, USDC and zero-decimal tokens are not counted.
- Each token is quoted as if sold alone, into USDC. A quote is not a guaranteed sale.
- "No route" describes Jupiter's answer at that time, not every venue.
- Not financial advice.

## Data

[Data by Coingecko API](https://www.coingecko.com/en/api)

## License

[MIT](LICENSE), Topmember-build. Data from third-party APIs remains subject to their terms.
