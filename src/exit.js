// Exit math for selling a token into its DEX liquidity.
//
// Model: constant-product pools (x * y = k). For a token whose pools hold
// L dollars of the token side in total, selling s dollars of it (valued at
// the current price) returns s * L / (L + s) dollars.
//
// Why one L for many pools: when every pool starts at the same price and a
// router splits the order to keep marginal prices equal, each pool takes a
// share of the order in proportion to its reserve. The result is the same
// as one pool holding the summed reserve. Coingecko's total_reserve_in_usd
// for a token is exactly that summed token-side reserve.
//
// Concentrated-liquidity pools (Orca Whirlpools, Raydium CLMM, Meteora DLMM)
// can be deeper near the price and thinner further out, so this is an
// estimate. The app offers a live Jupiter quote to check any row.

export const DEFAULT_THRESHOLD = 0.05;

const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/** Share of value lost to slippage when selling `sellUsd` into `liqUsd`. */
export function fillCost(sellUsd, liqUsd) {
  if (!isNum(sellUsd) || sellUsd <= 0) return 0;
  if (!isNum(liqUsd) || liqUsd <= 0) return 1;
  return sellUsd / (liqUsd + sellUsd);
}

/** Dollars received for selling `sellUsd` of the token at once. */
export function received(sellUsd, liqUsd) {
  if (!isNum(sellUsd) || sellUsd <= 0) return 0;
  return sellUsd * (1 - fillCost(sellUsd, liqUsd));
}

/** How far the pool price falls after the sale, as a share of the old price. */
export function priceDrop(sellUsd, liqUsd) {
  if (!isNum(sellUsd) || sellUsd <= 0) return 0;
  if (!isNum(liqUsd) || liqUsd <= 0) return 1;
  const r = liqUsd / (liqUsd + sellUsd);
  return 1 - r * r;
}

/** Largest sale, in dollars, whose fill cost stays at or under `threshold`. */
export function maxSellable(liqUsd, threshold = DEFAULT_THRESHOLD) {
  if (!isNum(liqUsd) || liqUsd <= 0) return 0;
  if (!isNum(threshold) || threshold <= 0) return 0;
  if (threshold >= 1) return Infinity;
  return (threshold * liqUsd) / (1 - threshold);
}

/**
 * One position. `liqUsd` null means Coingecko found no DEX pool for it.
 * Returns everything the table shows.
 */
export function analyzeHolding({ valueUsd, liqUsd, bondingCurve = false }, threshold = DEFAULT_THRESHOLD) {
  const value = isNum(valueUsd) && valueUsd > 0 ? valueUsd : 0;
  if (liqUsd == null || bondingCurve) {
    return {
      valueUsd: value,
      modelled: false,
      receivedUsd: null,
      costPct: null,
      priceDropPct: null,
      maxAtThresholdUsd: null,
      exitableUsd: 0,
      stuckUsd: value,
      exitablePct: 0,
    };
  }
  const cap = maxSellable(liqUsd, threshold);
  const exitable = Math.min(value, cap);
  return {
    valueUsd: value,
    modelled: true,
    receivedUsd: received(value, liqUsd),
    costPct: fillCost(value, liqUsd),
    priceDropPct: priceDrop(value, liqUsd),
    maxAtThresholdUsd: cap,
    exitableUsd: exitable,
    stuckUsd: value - exitable,
    exitablePct: value > 0 ? exitable / value : 1,
  };
}

/** Totals for a wallet. Each position is sold on its own, not all into one pool. */
export function analyzePortfolio(holdings, threshold = DEFAULT_THRESHOLD) {
  const rows = holdings.map((h) => ({ ...h, exit: analyzeHolding(h, threshold) }));
  let value = 0, exitable = 0, receivedAll = 0, unmodelled = 0;
  for (const r of rows) {
    value += r.exit.valueUsd;
    exitable += r.exit.exitableUsd;
    if (r.exit.modelled) receivedAll += r.exit.receivedUsd;
    else unmodelled += r.exit.valueUsd;
  }
  rows.sort((a, b) => b.exit.stuckUsd - a.exit.stuckUsd || b.exit.valueUsd - a.exit.valueUsd);
  return {
    rows,
    totals: {
      valueUsd: value,
      exitableUsd: exitable,
      exitScore: value > 0 ? exitable / value : 1,
      receivedIfAllSoldUsd: receivedAll,
      unmodelledUsd: unmodelled,
      threshold,
    },
  };
}

/**
 * Crowd exit: if holders of `share` of the market cap sell together,
 * what does it cost them and where does the price land?
 * Uses market cap when known, otherwise FDV.
 */
export function crowdExit({ mcapUsd, fdvUsd, liqUsd }, share) {
  const base = isNum(mcapUsd) && mcapUsd > 0 ? mcapUsd : fdvUsd;
  if (!isNum(base) || base <= 0 || liqUsd == null) return null;
  const sell = base * share;
  return {
    basis: base === mcapUsd ? "market cap" : "FDV",
    sellUsd: sell,
    costPct: fillCost(sell, liqUsd),
    priceDropPct: priceDrop(sell, liqUsd),
  };
}

/** Market cap (or FDV) per dollar of token-side liquidity. Higher is thinner. */
export function capToLiquidity({ mcapUsd, fdvUsd, liqUsd }) {
  const base = isNum(mcapUsd) && mcapUsd > 0 ? mcapUsd : fdvUsd;
  if (!isNum(base) || !isNum(liqUsd) || liqUsd <= 0) return null;
  return base / liqUsd;
}
