// GET /api/jup?inputMint=...&outputMint=...&amount=<raw units>
// A Jupiter quote only. Nothing is signed or sent.
import { buildJupiterRequest, relay, fail } from "./_lib.js";

export default async function handler(req, res) {
  try {
    const { url, headers } = buildJupiterRequest(req.query, process.env);
    await relay(res, await fetch(url, { headers }), 5);
  } catch (err) {
    fail(res, err);
  }
}
