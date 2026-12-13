// Shared request builders for the serverless proxies. Pure functions, so
// they can be tested without network. Keys only ever come from env.
// Vercel does not deploy files in /api whose names start with "_".

const B58 = "[1-9A-HJ-NP-Za-km-z]{32,44}";
const ADDR = new RegExp(`^${B58}$`);

const CG_PATHS = [
  new RegExp(`^onchain/networks/solana/tokens/multi/${B58}(,${B58}){0,49}$`),
  new RegExp(`^onchain/networks/solana/tokens/${B58}/pools$`),
];
const CG_QUERY = new Set(["include", "include_composition", "page"]);

export class BadRequest extends Error {}

/**
 * Where a Coingecko request goes. With COINGECKO_API_KEY set: the Pro or Demo API.
 * Without a key: Coingecko's keyless endpoints. On-chain paths go to GeckoTerminal's
 * public API (Coingecko's on-chain data, same JSON, 30 calls a minute), because
 * api.coingecko.com refuses on-chain calls without a key.
 */
export function cgUpstream(clean, env) {
  const key = env.COINGECKO_API_KEY;
  if (!key) {
    if (clean.startsWith("onchain/")) return { url: `https://api.geckoterminal.com/api/v2/${clean.slice(8)}`, headers: { accept: "application/json" } };
    return { url: `https://api.coingecko.com/api/v3/${clean}`, headers: { accept: "application/json" } };
  }
  const demo = (env.COINGECKO_PLAN ?? "pro").toLowerCase() === "demo";
  const base = demo ? "https://api.coingecko.com/api/v3" : "https://pro-api.coingecko.com/api/v3";
  return { url: `${base}/${clean}`, headers: { accept: "application/json", [demo ? "x-cg-demo-api-key" : "x-cg-pro-api-key"]: key } };
}

export function buildCoingeckoRequest(path, query, env) {
  const clean = String(path ?? "").replace(/^\/+/, "");
  if (!CG_PATHS.some((re) => re.test(clean))) throw new BadRequest("Path not allowed");
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) {
    if (k === "path") continue;
    if (!CG_QUERY.has(k)) throw new BadRequest(`Query parameter not allowed: ${k}`);
    if (!/^[a-z0-9_,]{1,40}$/i.test(String(v))) throw new BadRequest(`Bad value for ${k}`);
    params.set(k, String(v));
  }
  const qs = params.toString();
  const up = cgUpstream(clean, env);
  return {
    url: `${up.url}${qs ? `?${qs}` : ""}`,
    headers: up.headers,
  };
}

const PROGRAMS = new Set([
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
]);

/** Only two read-only RPC calls are forwarded, with checked params. */
export function buildRpcRequest(body, env) {
  const { method, params } = body ?? {};
  if (method === "getBalance") {
    if (!Array.isArray(params) || !ADDR.test(params[0])) throw new BadRequest("Bad address");
    params.length = 1;
  } else if (method === "getTokenAccountsByOwner") {
    if (!Array.isArray(params) || !ADDR.test(params[0])) throw new BadRequest("Bad address");
    if (!PROGRAMS.has(params[1]?.programId)) throw new BadRequest("Program not allowed");
    params.length = 2;
    params.push({ encoding: "jsonParsed" });
    params[1] = { programId: params[1].programId };
  } else {
    throw new BadRequest("Method not allowed");
  }
  return {
    url: env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com",
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  };
}

export function buildJupiterRequest(query, env) {
  const { inputMint, outputMint, amount } = query ?? {};
  if (!ADDR.test(inputMint ?? "") || !ADDR.test(outputMint ?? "")) throw new BadRequest("Bad mint");
  if (!/^[1-9][0-9]{0,25}$/.test(String(amount ?? ""))) throw new BadRequest("Bad amount");
  const slippage = String(query.slippageBps ?? "50");
  if (!/^[0-9]{1,4}$/.test(slippage)) throw new BadRequest("Bad slippageBps");
  const params = new URLSearchParams({
    inputMint, outputMint, amount: String(amount), slippageBps: slippage,
    swapMode: "ExactIn", restrictIntermediateTokens: "true",
  });
  const headers = { accept: "application/json" };
  if (env.JUPITER_API_KEY) headers["x-api-key"] = env.JUPITER_API_KEY;
  const base = env.JUPITER_BASE_URL || "https://api.jup.ag/swap/v1";
  return { url: `${base}/quote?${params}`, headers };
}

/** Send an upstream response back, never leaking the key or upstream URL. */
export async function relay(res, upstream, cacheSeconds) {
  const text = await upstream.text();
  res.statusCode = upstream.status;
  res.setHeader("content-type", "application/json");
  if (upstream.ok && cacheSeconds) res.setHeader("cache-control", `s-maxage=${cacheSeconds}, stale-while-revalidate=${cacheSeconds}`);
  res.end(text);
}

export function fail(res, err) {
  const bad = err instanceof BadRequest;
  res.statusCode = bad ? 400 : 500;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ error: bad ? err.message : "Server error. Check the function logs and env vars." }));
  if (!bad) console.error(err);
}
