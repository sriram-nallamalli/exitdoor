// Turns Solana RPC and Coingecko responses into plain objects.

export const WSOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const isSolanaAddress = (s) => typeof s === "string" && BASE58.test(s);

const num = (v) => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * Merge the results of getTokenAccountsByOwner (jsonParsed) for one or more
 * token programs, plus the native SOL balance, into one list keyed by mint.
 * Raw amounts stay as strings so Jupiter gets exact integers.
 */
export function parseHoldings(tokenAccountResults, lamports = 0) {
  const byMint = new Map();
  for (const result of tokenAccountResults) {
    for (const acc of result?.value ?? []) {
      const info = acc?.account?.data?.parsed?.info;
      const ta = info?.tokenAmount;
      if (!info?.mint || !ta || ta.amount === "0") continue;
      const prev = byMint.get(info.mint);
      const raw = BigInt(ta.amount) + (prev ? BigInt(prev.rawAmount) : 0n);
      byMint.set(info.mint, {
        mint: info.mint,
        decimals: ta.decimals,
        rawAmount: raw.toString(),
        amount: Number(raw) / 10 ** ta.decimals,
      });
    }
  }
  if (lamports > 0) {
    const prev = byMint.get(WSOL_MINT);
    const raw = BigInt(lamports) + (prev ? BigInt(prev.rawAmount) : 0n);
    byMint.set(WSOL_MINT, { mint: WSOL_MINT, decimals: 9, rawAmount: raw.toString(), amount: Number(raw) / 1e9, native: true });
  }
  return [...byMint.values()];
}

/**
 * Parse /onchain/networks/solana/tokens/multi/{addresses}
 * ?include=top_pools&include_composition=true
 */
export function parseMultiTokens(json) {
  const pools = new Map();
  for (const inc of json?.included ?? []) {
    if (inc.type !== "pool") continue;
    const a = inc.attributes ?? {};
    pools.set(inc.id, {
      address: a.address,
      name: a.name,
      reserveUsd: num(a.reserve_in_usd),
      dex: inc.relationships?.dex?.data?.id ?? null,
    });
  }
  const out = new Map();
  for (const t of json?.data ?? []) {
    const a = t.attributes ?? {};
    const lp = a.launchpad_details;
    const topId = t.relationships?.top_pools?.data?.[0]?.id;
    out.set(a.address, {
      address: a.address,
      name: a.name ?? "Unknown",
      symbol: a.symbol ?? "?",
      decimals: a.decimals ?? null,
      imageUrl: a.image_url ?? null,
      coingeckoId: a.coingecko_coin_id ?? null,
      priceUsd: num(a.price_usd),
      fdvUsd: num(a.fdv_usd),
      mcapUsd: num(a.market_cap_usd),
      liqUsd: num(a.total_reserve_in_usd),
      volume24hUsd: num(a.volume_usd?.h24),
      bondingCurve: Boolean(lp && lp.completed === false),
      graduationPct: lp ? num(lp.graduation_percentage) : null,
      lastTrade: num(a.last_trade_timestamp),
      topPool: topId ? pools.get(topId) ?? null : null,
    });
  }
  return out;
}

/** Split addresses into chunks the multi endpoint accepts. */
export function chunk(list, size = 30) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Join wallet holdings with token data into rows for analyzePortfolio. */
export function joinHoldings(holdings, tokens) {
  return holdings.map((h) => {
    const t = tokens.get(h.mint);
    const priceUsd = t?.priceUsd ?? null;
    return {
      ...h,
      token: t ?? null,
      symbol: t?.symbol ?? h.mint.slice(0, 4) + "…",
      name: t?.name ?? "Not on Coingecko",
      priceUsd,
      valueUsd: priceUsd != null ? h.amount * priceUsd : 0,
      liqUsd: t ? t.liqUsd : null,
      bondingCurve: t?.bondingCurve ?? false,
    };
  });
}

/** Parse a Jupiter /swap/v1/quote response for a sale into USDC. */
export function parseJupiterQuote(json, outDecimals = 6) {
  if (!json || json.outAmount == null) return null;
  return {
    outUsd: Number(json.outAmount) / 10 ** outDecimals,
    priceImpactPct: num(json.priceImpactPct),
    hops: Array.isArray(json.routePlan) ? json.routePlan.length : null,
    venues: Array.isArray(json.routePlan)
      ? [...new Set(json.routePlan.map((r) => r?.swapInfo?.label).filter(Boolean))]
      : [],
  };
}
