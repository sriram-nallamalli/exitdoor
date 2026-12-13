# Exit Door

**How much of your Solana wallet can you actually sell?**

Portfolio trackers multiply your balance by the last price. That number assumes someone will buy your whole bag at that price. On Solana's long tail, they won't. A token can show a $100K position while its pools hold $200K, so selling all of it at once costs you a third.

Exit Door reads a wallet, checks every token against its real DEX liquidity with Coingecko onchain data, and shows:

- **Value at market price:** what your tracker shows.
- **Sellable within your slippage limit:** how much you can sell today without losing more than 1%, 2%, 5% or 10%.
- **If you sold everything right now:** what you'd actually receive, token by token.
- **Cap / liquidity:** market cap (or FDV) per dollar of pool liquidity. 50× means $50 of paper value for every $1 that can absorb a sale.
- **Crowd exit:** if holders of 0.1%, 1%, 5% or 10% of the market cap sold together, how far the price falls.
- **Check on Jupiter:** a live route quote for your exact amount, so you can compare the estimate with a real route.

Track: **Trading & Financial Markets** (Long Tail hackathon by Coingecko API and Superteam). Built from 11 Dec 2026.

Live demo: https://sriram-nallamalli.github.io/exitdoor/
Demo video (80 seconds): https://sriram-nallamalli.github.io/exitdoor/docs/demo.mp4

![Check tokens or a wallet](docs/screenshot-wallet.png)
![Per-token table with a live Jupiter route](docs/screenshot-tokens.png)
![A real wallet: 5 tokens worth $1 or more, checked](docs/screenshot-wallet-real.png)

## Who it's for

Anyone holding long-tail Solana tokens who needs to know what a position is really worth before sizing, trimming or borrowing against it: traders, small funds, DAO treasuries and LPs.

## How Coingecko API is used

Coingecko data drives every number on the screen.

| Endpoint | What Exit Door takes from it |
| --- | --- |
| `GET /onchain/networks/solana/tokens/multi/{addresses}?include=top_pools&include_composition=true` | Price, FDV, market cap, `total_reserve_in_usd` (the token's liquidity across all its pools), 24h volume, launchpad bonding-curve status, and the top pool's name, for up to 30 tokens per call |
| `GET /onchain/networks/solana/tokens/{address}/pools` | Allowed through the proxy for per-pool breakdowns |

Calls go through a serverless proxy (`api/cg.js`) that adds the key on the server and only allows these two paths and three query parameters. The key never reaches the browser.

"Data by Coingecko API" is shown under the results and in the footer, following the attribution guide.

## How Solana is used

- **Wallet connect:** Phantom connect, read-only. Exit Door takes the public address and never asks you to sign.
- **Onchain balances:** `getTokenAccountsByOwner` (SPL Token and Token-2022, `jsonParsed`) and `getBalance` on Solana mainnet RPC, through `api/rpc.js`, which forwards only those two read-only methods.
- **Routing:** Jupiter's Swap API v1 `/quote` for a live sell quote into USDC (`api/jup.js`). Quote only; nothing is signed or sent.
- **Any wallet:** paste an address, or link to `/?wallet=<address>`.

## The math

For each token, Coingecko gives `L`, the dollar value of that token held in all its Solana pools. Treating the pools as constant-product (x·y = k), selling `s` dollars of the token returns:

```
received   = s · L / (L + s)
cost       = s / (L + s)                (share of value lost)
price drop = 1 − (L / (L + s))²
max sale at slippage t = t · L / (1 − t)
```

Why one `L` for many pools: if the pools start at the same price and a router splits the order so marginal prices stay equal, each pool takes a share in proportion to its reserve, and the total output equals one pool holding the summed reserve. `test/exit.test.js` checks this against x·y = k directly.

Limits, stated in the app too:

- Concentrated-liquidity pools (Orca Whirlpools, Raydium CLMM, Meteora DLMM) can be deeper near the price and thinner further out. Swap fees are left out. Each row is an estimate; **Check on Jupiter** gives the real route for that amount.
- Tokens still on a launchpad bonding curve are flagged and not modelled.
- Unverified tokens have no market cap on Coingecko, so cap/liquidity and crowd exit fall back to FDV and say so.

## Run it

Needs Node 20 or later. No dependencies to install.

```bash
git clone <your repo URL> exitdoor
cd exitdoor
cp .env.example .env      # then put your Coingecko key in .env
npm run dev               # http://localhost:3000
npm test                  # 21 tests, all offline, using recorded API responses
```

### Deploy on Vercel

1. Import the GitHub repo in Vercel. Framework preset: **Other**. No build command.
2. Optionally, in **Settings > Environment Variables**, add `SOLANA_RPC_URL`, `JUPITER_API_KEY`, and `COINGECKO_API_KEY` with `COINGECKO_PLAN` (`demo` for a free Demo key, `pro` for a paid key). The app runs without any of them.
3. Deploy. The static page is served from the repo root and `api/*.js` become serverless functions.

## Environment variables

See `.env.example`. Never commit `.env`.

| Name | Required | Notes |
| --- | --- | --- |
| `COINGECKO_API_KEY` | No | Analyst or Demo key. Without one, the app uses Coingecko's keyless endpoints (on-chain data through the public GeckoTerminal API, lower rate limit) |
| `COINGECKO_PLAN` | No | `pro` (default) or `demo` |
| `SOLANA_RPC_URL` | No | Defaults to the public mainnet endpoint, which is rate limited. A free Helius URL is better |
| `JUPITER_API_KEY` | No | From portal.jup.ag, for the Jupiter check |

## Project layout

```
index.html, styles.css     page
src/exit.js                exit math (pure functions)
src/parse.js               RPC, Coingecko and Jupiter parsers
src/app.js                 UI
api/cg.js, rpc.js, jup.js  serverless proxies; api/_lib.js holds the checks
server.js                  local dev server, same routes as Vercel
test/                      node:test suites and recorded fixtures
```

## Not financial advice

Exit Door shows estimates from public market data. It doesn't tell you what to buy or sell.

## License

MIT

## Run it on a static host (no server, no keys)

The page also works as plain files, for example on GitHub Pages. When the host has no `/api` functions, `src/direct.js` sends the same read-only calls straight from the browser to Coingecko's public on-chain API (GeckoTerminal), api.coingecko.com, Solana's public RPC and Jupiter's keyless quote API. No key is needed, and nothing is signed or sent. To try it locally: `npx serve .` and open the printed address.
