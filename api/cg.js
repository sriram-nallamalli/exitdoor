// GET /api/cg?path=onchain/networks/solana/tokens/multi/<mints>&include=top_pools
// Adds the Coingecko key on the server, so it never reaches the browser.
import { buildCoingeckoRequest, relay, fail } from "./_lib.js";

export default async function handler(req, res) {
  try {
    const { path, ...query } = req.query ?? {};
    const { url, headers } = buildCoingeckoRequest(path, query, process.env);
    await relay(res, await fetch(url, { headers }), 15);
  } catch (err) {
    fail(res, err);
  }
}
