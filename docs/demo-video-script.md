# Exit Door: 3-minute demo script

Record the screen with Loom or OBS at 1280×800. Read it in your own words; the timings are a guide.

## 0:00 to 0:20 — the problem
Show a portfolio tracker or Phantom's balance screen.
"Every wallet app tells you what your tokens are worth by multiplying your balance by the last price. On Solana's long tail, that number is fiction. If you tried to sell, the pool would run out of buyers long before you got that price. Exit Door tells you what you can actually sell."

## 0:20 to 1:10 — a wallet
Open the live app. Click Connect Phantom (or paste a wallet that holds a few memecoins).
- Point at the three cards: value at market price, sellable within 5% slippage, and what you'd get if you sold everything now.
- "This wallet shows $X. Within 5% slippage, I can only get out of $Y. If I dumped everything now, I'd walk away with $Z."
- Point at the top row: "The worst exit is listed first. This token's pools hold only $L, so my position is a third of the liquidity."

## 1:10 to 1:40 — check the estimate
Press Check on Jupiter on the top row.
"The estimate uses Coingecko's liquidity data and constant-product math. To check it, Exit Door asks Jupiter for a real route for this exact amount. Here the route returns $Q." Say whether it's close and why (concentrated liquidity, fees).

## 1:40 to 2:20 — tokens without a wallet
Open "Or check tokens without a wallet", click the BONK, WIF, JUP, TRUMP sample at $10,000 each.
- Point at Cap / liquidity: "This one has $N of market cap for every dollar in its pools."
- Change Crowd exit to 1%: "If holders of just 1% of the market cap sold together, the price would fall by P%."
- Change the slippage limit from 5% to 1% and show the sellable number shrink.

## 2:20 to 2:50 — how it's built
Show the README quickly.
"Coingecko's onchain multi-token endpoint gives price, market cap and the token's liquidity across all its Solana pools in one call for up to 30 tokens. Balances come from Solana RPC, routes from Jupiter. Keys stay on the server, and the math is covered by 21 tests."

## 2:50 to 3:00 — close
"Exit Door: know your exit before you need it. Data by Coingecko API."
