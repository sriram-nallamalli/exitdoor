import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCoingeckoRequest, buildRpcRequest, buildJupiterRequest, BadRequest } from "../api/_lib.js";

const MINT = "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN";
const env = { COINGECKO_API_KEY: "test-key" };

test("Coingecko proxy: allowed path gets the pro key header", () => {
  const r = buildCoingeckoRequest(`onchain/networks/solana/tokens/multi/${MINT},${MINT}`, { include: "top_pools", include_composition: "true" }, env);
  assert.equal(r.url, `https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/multi/${MINT},${MINT}?include=top_pools&include_composition=true`);
  assert.equal(r.headers["x-cg-pro-api-key"], "test-key");
});

test("Coingecko proxy: demo plan switches host and header", () => {
  const r = buildCoingeckoRequest(`onchain/networks/solana/tokens/${MINT}/pools`, {}, { ...env, COINGECKO_PLAN: "demo" });
  assert.ok(r.url.startsWith("https://api.coingecko.com/api/v3/"));
  assert.equal(r.headers["x-cg-demo-api-key"], "test-key");
});

test("Coingecko proxy: refuses other paths and params", () => {
  assert.throws(() => buildCoingeckoRequest("coins/markets", {}, env), BadRequest);
  assert.throws(() => buildCoingeckoRequest("onchain/networks/eth/tokens/multi/0xabc", {}, env), BadRequest);
  assert.throws(() => buildCoingeckoRequest(`onchain/networks/solana/tokens/${MINT}/../../key`, {}, env), BadRequest);
  assert.throws(() => buildCoingeckoRequest(`onchain/networks/solana/tokens/${MINT}/pools`, { x_cg_pro_api_key: "steal" }, env), BadRequest);
  assert.throws(() => buildCoingeckoRequest(`onchain/networks/solana/tokens/${MINT}/pools`, { include: "a&b=c" }, env), BadRequest);
});

test("RPC proxy: only two read-only methods, params rebuilt", () => {
  const r = buildRpcRequest({ method: "getTokenAccountsByOwner", params: [MINT, { programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", extra: 1 }, { encoding: "base64" }, "x"] }, {});
  const body = JSON.parse(r.body);
  assert.deepEqual(body.params, [MINT, { programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" }, { encoding: "jsonParsed" }]);
  assert.equal(r.url, "https://api.mainnet-beta.solana.com");
  assert.equal(buildRpcRequest({ method: "getBalance", params: [MINT] }, { SOLANA_RPC_URL: "https://rpc.example" }).url, "https://rpc.example");
  assert.throws(() => buildRpcRequest({ method: "sendTransaction", params: ["x"] }, {}), BadRequest);
  assert.throws(() => buildRpcRequest({ method: "getTokenAccountsByOwner", params: [MINT, { programId: "11111111111111111111111111111111" }] }, {}), BadRequest);
  assert.throws(() => buildRpcRequest({ method: "getBalance", params: ["nope"] }, {}), BadRequest);
});

test("Jupiter proxy: validates mints and amount, adds optional key", () => {
  const usdc = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const r = buildJupiterRequest({ inputMint: MINT, outputMint: usdc, amount: "2000000000" }, { JUPITER_API_KEY: "j" });
  assert.ok(r.url.startsWith("https://api.jup.ag/swap/v1/quote?"));
  assert.ok(r.url.includes("amount=2000000000"));
  assert.equal(r.headers["x-api-key"], "j");
  assert.equal(buildJupiterRequest({ inputMint: MINT, outputMint: usdc, amount: "5" }, {}).headers["x-api-key"], undefined);
  assert.throws(() => buildJupiterRequest({ inputMint: MINT, outputMint: usdc, amount: "1.5" }, {}), BadRequest);
  assert.throws(() => buildJupiterRequest({ inputMint: "x", outputMint: usdc, amount: "1" }, {}), BadRequest);
});

test("without a key, on-chain calls go to the keyless GeckoTerminal API", () => {
  const r = buildCoingeckoRequest(`onchain/networks/solana/tokens/multi/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`, {}, {});
  assert.equal(r.url, "https://api.geckoterminal.com/api/v2/networks/solana/tokens/multi/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
  assert.deepEqual(r.headers, { accept: "application/json" });
  assert.throws(() => buildCoingeckoRequest("coins/list", {}, {}), BadRequest);
});
