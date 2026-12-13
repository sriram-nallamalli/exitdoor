import { test } from "node:test";
import assert from "node:assert/strict";
import {
  fillCost, received, priceDrop, maxSellable, analyzeHolding, analyzePortfolio, crowdExit, capToLiquidity,
} from "../src/exit.js";

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${a} != ${b}`);

test("selling into a constant-product pool matches x*y=k exactly", () => {
  // Pool: 1,000,000 tokens at $1 against $1,000,000 USDC, so L = $1,000,000 token side.
  const X = 1_000_000, Y = 1_000_000, k = X * Y;
  const dx = 50_000; // sell 50k tokens, $50k at spot
  const out = Y - k / (X + dx);
  close(received(50_000, 1_000_000), out);
  close(fillCost(50_000, 1_000_000), 1 - out / 50_000);
  const newPrice = (k / (X + dx)) / (X + dx);
  close(priceDrop(50_000, 1_000_000), 1 - newPrice / 1);
});

test("two pools at the same price behave like one pool with summed liquidity", () => {
  // Pools of 300k and 700k token-side liquidity. Optimal split is 30/70.
  const s = 120_000;
  const outA = received(s * 0.3, 300_000);
  const outB = received(s * 0.7, 700_000);
  close(outA + outB, received(s, 1_000_000));
  // Any other split does worse.
  assert.ok(received(s * 0.5, 300_000) + received(s * 0.5, 700_000) < outA + outB);
});

test("maxSellable inverts fillCost", () => {
  for (const t of [0.01, 0.02, 0.05, 0.1]) close(fillCost(maxSellable(250_000, t), 250_000), t);
  assert.equal(maxSellable(0, 0.05), 0);
  assert.equal(maxSellable(100, 0), 0);
});

test("edge cases: no liquidity, nothing to sell", () => {
  assert.equal(fillCost(100, 0), 1);
  assert.equal(received(100, 0), 0);
  assert.equal(fillCost(0, 1000), 0);
  assert.equal(priceDrop(0, 1000), 0);
});

test("analyzeHolding caps exitable value at the threshold", () => {
  const h = analyzeHolding({ valueUsd: 100_000, liqUsd: 200_000 }, 0.05);
  close(h.maxAtThresholdUsd, 0.05 * 200_000 / 0.95);
  close(h.exitableUsd, h.maxAtThresholdUsd);
  close(h.stuckUsd, 100_000 - h.maxAtThresholdUsd);
  close(h.costPct, 1 / 3);
  const small = analyzeHolding({ valueUsd: 1_000, liqUsd: 5_000_000 }, 0.05);
  assert.equal(small.exitablePct, 1);
});

test("unmodelled positions: no pool or bonding curve", () => {
  assert.equal(analyzeHolding({ valueUsd: 500, liqUsd: null }).modelled, false);
  const b = analyzeHolding({ valueUsd: 500, liqUsd: 9000, bondingCurve: true });
  assert.equal(b.modelled, false);
  assert.equal(b.stuckUsd, 500);
});

test("analyzePortfolio totals and sorts by stuck value", () => {
  const { rows, totals } = analyzePortfolio([
    { symbol: "DEEP", valueUsd: 10_000, liqUsd: 50_000_000 },
    { symbol: "THIN", valueUsd: 10_000, liqUsd: 20_000 },
    { symbol: "NOPOOL", valueUsd: 2_000, liqUsd: null },
  ], 0.05);
  assert.equal(rows[0].symbol, "THIN");
  close(totals.valueUsd, 22_000);
  close(totals.unmodelledUsd, 2_000);
  close(totals.exitableUsd, 10_000 + maxSellable(20_000, 0.05));
  close(totals.receivedIfAllSoldUsd, received(10_000, 50_000_000) + received(10_000, 20_000));
  assert.ok(totals.exitScore > 0 && totals.exitScore < 1);
});

test("crowdExit uses market cap, falls back to FDV", () => {
  const a = crowdExit({ mcapUsd: 222_395_111, fdvUsd: 731_879_625, liqUsd: 4_253_073 }, 0.01);
  assert.equal(a.basis, "market cap");
  close(a.sellUsd, 2_223_951.11);
  const b = crowdExit({ mcapUsd: null, fdvUsd: 864_979, liqUsd: 206_750 }, 0.01);
  assert.equal(b.basis, "FDV");
  assert.equal(crowdExit({ mcapUsd: 1, fdvUsd: 1, liqUsd: null }, 0.01), null);
});

test("capToLiquidity", () => {
  close(capToLiquidity({ mcapUsd: 200, fdvUsd: 400, liqUsd: 10 }), 20);
  close(capToLiquidity({ mcapUsd: null, fdvUsd: 400, liqUsd: 10 }), 40);
  assert.equal(capToLiquidity({ mcapUsd: 200, liqUsd: 0 }), null);
});
