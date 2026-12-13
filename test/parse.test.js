import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseMultiTokens, parseHoldings, joinHoldings, chunk, parseJupiterQuote, isSolanaAddress, WSOL_MINT,
} from "../src/parse.js";
import { analyzePortfolio } from "../src/exit.js";

const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}`, import.meta.url)));
const TRUMP = "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN";
const WOJAK = "8J69rbLTzWWgUJziFY8jeu5tDwEPBwUz4pKBMr5rpump";

test("parseMultiTokens reads Coingecko's multi-token response", () => {
  const tokens = parseMultiTokens(fx("cg-multi-tokens.json"));
  const t = tokens.get(TRUMP);
  assert.equal(t.symbol, "TRUMP");
  assert.equal(t.priceUsd, 0.7318805702);
  assert.equal(Math.round(t.liqUsd), 4253073);
  assert.equal(Math.round(t.mcapUsd), 222395111);
  assert.equal(t.bondingCurve, false);
  const w = tokens.get(WOJAK);
  assert.equal(w.topPool.name, "WOJAK / SOL");
  assert.equal(w.bondingCurve, false, "graduated launchpad token is tradeable");
});

test("bonding-curve tokens are flagged", () => {
  const json = { data: [{ id: "solana_x", type: "token", attributes: { address: "x", symbol: "X", launchpad_details: { graduation_percentage: 40, completed: false } } }] };
  const t = parseMultiTokens(json).get("x");
  assert.equal(t.bondingCurve, true);
  assert.equal(t.graduationPct, 40);
});

test("parseHoldings merges accounts per mint, drops zeros, adds native SOL", () => {
  const h = parseHoldings([fx("rpc-token-accounts.json"), { value: [] }], 2_500_000_000);
  const trump = h.find((x) => x.mint === TRUMP);
  assert.equal(trump.rawAmount, "2000000000");
  assert.equal(trump.amount, 2000);
  assert.equal(h.some((x) => x.mint.startsWith("DezX")), false);
  const sol = h.find((x) => x.mint === WSOL_MINT);
  assert.equal(sol.amount, 2.5);
  assert.equal(sol.native, true);
});

test("end to end: fixtures to a wallet exit report", () => {
  const holdings = parseHoldings([fx("rpc-token-accounts.json")]);
  const rows = joinHoldings(holdings, parseMultiTokens(fx("cg-multi-tokens.json")));
  const { rows: out, totals } = analyzePortfolio(rows, 0.05);
  const trump = out.find((r) => r.mint === TRUMP);
  assert.ok(Math.abs(trump.valueUsd - 2000 * 0.7318805702) < 1e-6);
  assert.equal(trump.exit.exitablePct, 1, "$1.46k into $4.25M of liquidity is easy");
  const wojak = out.find((r) => r.mint === WOJAK);
  // 115.6M WOJAK at $0.000865 is about $100k against $206.75k of liquidity.
  assert.ok(wojak.valueUsd > 99_000 && wojak.valueUsd < 101_000);
  assert.ok(wojak.exit.costPct > 0.3 && wojak.exit.costPct < 0.34);
  assert.equal(out[0].mint, WOJAK, "thinnest exit is listed first");
  assert.ok(totals.exitScore < 0.2);
});

test("chunk", () => {
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
});

test("parseJupiterQuote converts USDC out amount and lists venues", () => {
  const q = parseJupiterQuote(fx("jupiter-quote.json"));
  assert.equal(q.outUsd, 1461.23);
  assert.deepEqual(q.venues, ["Meteora DLMM"]);
  assert.equal(parseJupiterQuote({}), null);
});

test("isSolanaAddress", () => {
  assert.ok(isSolanaAddress(TRUMP));
  assert.ok(!isSolanaAddress("0xdac17f958d2ee523a2206206994597c13d831ec7"));
  assert.ok(!isSolanaAddress("abc"));
});
