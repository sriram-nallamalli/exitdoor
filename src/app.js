import "./direct.js";
import { analyzePortfolio, crowdExit, capToLiquidity } from "./exit.js";
import {
  parseHoldings, parseMultiTokens, joinHoldings, chunk, parseJupiterQuote,
  isSolanaAddress, TOKEN_PROGRAM, TOKEN_2022_PROGRAM, USDC_MINT,
} from "./parse.js";

const SAMPLE_MINTS = [
  "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", // BONK
  "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", // WIF
  "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", // JUP
  "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN", // TRUMP
];

const $ = (id) => document.getElementById(id);
const state = { rows: [], mode: null, skipped: 0 };

// ---------- formatting ----------
const usd = (v) => {
  if (v == null || !Number.isFinite(v)) return "n/a";
  const a = Math.abs(v);
  if (a >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `$${(v / 1e3).toFixed(1)}K`;
  if (a >= 100) return `$${Math.round(v).toLocaleString("en-US")}`;
  if (a >= 1) return `$${v.toFixed(2)}`;
  return `$${v.toPrecision(2)}`;
};
const pct = (v, d = 1) => {
  if (v == null || !Number.isFinite(v)) return "n/a";
  if (v > 0 && v * 100 < 10 ** -d) return `<${10 ** -d}%`;
  return `${(v * 100).toFixed(d)}%`;
};
const ratio = (v) => (v == null ? "n/a" : v >= 100 ? `${Math.round(v)}×` : `${v.toFixed(1)}×`);

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v);
  }
  for (const kid of kids) if (kid != null) n.append(kid);
  return n;
}

const status = (msg, kind = "") => { $("status").textContent = msg; $("status").className = `status ${kind}`; };

// ---------- data ----------
async function api(path, init) {
  const r = await fetch(path, init);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || body.status?.error_message || `Request failed (${r.status})`);
  return body;
}

async function rpc(method, params) {
  const body = await api("/api/rpc", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ method, params }),
  });
  if (body.error) throw new Error(body.error.message || "Solana RPC error");
  return body.result;
}

async function loadTokens(mints) {
  const tokens = new Map();
  for (const group of chunk(mints, 30)) {
    const q = new URLSearchParams({
      path: `onchain/networks/solana/tokens/multi/${group.join(",")}`,
      include: "top_pools",
      include_composition: "true",
    });
    const json = await api(`/api/cg?${q}`);
    for (const [k, v] of parseMultiTokens(json)) tokens.set(k, v);
  }
  return tokens;
}

async function loadWallet(owner) {
  status("Reading wallet balances from Solana…");
  const [spl, t22, bal] = await Promise.all([
    rpc("getTokenAccountsByOwner", [owner, { programId: TOKEN_PROGRAM }]),
    rpc("getTokenAccountsByOwner", [owner, { programId: TOKEN_2022_PROGRAM }]),
    rpc("getBalance", [owner]),
  ]);
  const holdings = parseHoldings([spl, t22], bal?.value ?? 0);
  if (!holdings.length) throw new Error("This wallet holds no SOL or tokens.");
  status(`Found ${holdings.length} tokens. Pricing them with Coingecko onchain data…`);
  const tokens = await loadTokens(holdings.map((h) => h.mint));
  const rows = joinHoldings(holdings, tokens);
  // Dust and tokens Coingecko can't price add rows but no information.
  const kept = rows.filter((r) => r.valueUsd >= 1);
  state.skipped = rows.length - kept.length;
  return kept;
}

async function loadMints(mints, sizeUsd) {
  status("Loading token data from Coingecko…");
  const tokens = await loadTokens(mints);
  return mints.map((mint) => {
    const t = tokens.get(mint);
    const amount = t?.priceUsd ? sizeUsd / t.priceUsd : 0;
    const decimals = t?.decimals ?? 0;
    return {
      mint, decimals, amount,
      rawAmount: t?.priceUsd ? BigInt(Math.floor(amount * 10 ** decimals)).toString() : "0",
      token: t ?? null,
      symbol: t?.symbol ?? mint.slice(0, 4) + "…",
      name: t?.name ?? "Not found on Coingecko",
      priceUsd: t?.priceUsd ?? null,
      valueUsd: t?.priceUsd ? sizeUsd : 0,
      liqUsd: t ? t.liqUsd : null,
      bondingCurve: t?.bondingCurve ?? false,
    };
  });
}

// ---------- render ----------
function render() {
  const threshold = Number($("threshold").value);
  const crowd = Number($("crowd").value);
  const { rows, totals } = analyzePortfolio(state.rows, threshold);

  const summary = $("summary");
  summary.replaceChildren(
    card("Value at market price", usd(totals.valueUsd), state.mode === "wallet" ? "What a portfolio tracker shows you" : "Per token, at your chosen size"),
    card(`Sellable within ${pct(threshold, 0)} slippage`, usd(totals.exitableUsd), `${pct(totals.exitScore, 0)} of the value`, totals.exitScore),
    card("If you sold everything right now", usd(totals.receivedIfAllSoldUsd),
      totals.valueUsd - totals.unmodelledUsd > 0
        ? `You'd lose ${usd(totals.valueUsd - totals.unmodelledUsd - totals.receivedIfAllSoldUsd)} to slippage`
        : "No modelled tokens"),
  );
  if (totals.unmodelledUsd > 0) summary.append(card("Not modelled", usd(totals.unmodelledUsd), "No DEX pool found, or still on a bonding curve"));
  summary.hidden = false;

  const body = $("rows");
  body.replaceChildren(...rows.map((r) => row(r, threshold, crowd)));
  $("results").hidden = false;
}

function card(label, value, note, score) {
  const c = el("div", { class: "card" }, el("div", { class: "label", text: label }), el("div", { class: "value", text: value }));
  if (score != null) {
    const bar = el("div", { class: "bar", role: "img", "aria-label": `${Math.round(score * 100)} percent` });
    const fill = el("span", { class: score >= 0.8 ? "good" : score >= 0.4 ? "mid" : "bad" });
    fill.style.width = `${Math.max(2, score * 100)}%`;
    bar.append(fill);
    c.append(bar);
  }
  c.append(el("div", { class: "note", text: note }));
  return c;
}

function row(r, threshold, crowd) {
  const t = r.token;
  const x = r.exit;
  const nameCell = el("td", { class: "tok" },
    el("div", { class: "sym", text: r.symbol }),
    el("div", { class: "name", text: r.name }),
  );
  if (r.bondingCurve) nameCell.append(el("span", { class: "pill warn", text: `Bonding curve ${t?.graduationPct ?? "?"}%` }));
  if (t?.topPool?.name) nameCell.append(el("div", { class: "pool", text: `Top pool: ${t.topPool.name}` }));

  const cap = t ? capToLiquidity({ mcapUsd: t.mcapUsd, fdvUsd: t.fdvUsd, liqUsd: t.liqUsd }) : null;
  const ce = t ? crowdExit({ mcapUsd: t.mcapUsd, fdvUsd: t.fdvUsd, liqUsd: t.liqUsd }, crowd) : null;

  const sellAll = x.modelled
    ? el("td", { class: "num" }, el("div", { text: usd(x.receivedUsd) }), el("div", { class: `sub ${sev(x.costPct)}`, text: `lose ${pct(x.costPct)} to slippage` }))
    : el("td", { class: "num muted", text: "n/a" });

  const sellable = x.modelled
    ? el("td", { class: "num" },
        el("div", { text: usd(x.exitableUsd) }),
        el("div", { class: "sub", text: x.exitablePct >= 1 ? "All of it" : `${pct(x.exitablePct, 0)}; the rest needs time` }))
    : el("td", { class: "num muted", text: "n/a" });

  const crowdCell = ce
    ? el("td", { class: "crowd" }, el("div", { class: sev(ce.priceDropPct), text: `Price −${pct(ce.priceDropPct, 0)}` }),
        el("div", { class: "sub", text: `${usd(ce.sellUsd)} of ${ce.basis} sold` }))
    : el("td", { class: "muted", text: "n/a" });

  const check = el("td", {});
  if (x.modelled && r.rawAmount && r.rawAmount !== "0" && r.mint !== USDC_MINT) {
    const btn = el("button", { type: "button", class: "small", text: "Check on Jupiter" });
    btn.addEventListener("click", () => checkJupiter(r, btn, check));
    check.append(btn);
  }

  return el("tr", {}, nameCell,
    el("td", { class: "num", text: usd(r.valueUsd) }),
    el("td", { class: "num", text: t?.liqUsd != null ? usd(t.liqUsd) : "No pool" }),
    el("td", { class: `num ${cap != null && cap > 50 ? "bad" : cap != null && cap > 15 ? "mid" : ""}`, text: ratio(cap) }),
    sellAll, sellable, crowdCell, check);
}

const sev = (p) => (p == null ? "" : p >= 0.15 ? "bad" : p >= 0.05 ? "mid" : "good");

async function checkJupiter(r, btn, cell) {
  btn.disabled = true;
  btn.textContent = "Asking Jupiter…";
  try {
    const q = new URLSearchParams({ inputMint: r.mint, outputMint: USDC_MINT, amount: r.rawAmount, slippageBps: "100" });
    const quote = parseJupiterQuote(await api(`/api/jup?${q}`));
    if (!quote) throw new Error("No route");
    const actualCost = r.valueUsd > 0 ? 1 - quote.outUsd / r.valueUsd : null;
    cell.replaceChildren(
      el("div", { text: `Jupiter: ${usd(quote.outUsd)}` }),
      el("div", { class: `sub ${sev(actualCost)}`, text: `${pct(Math.max(0, actualCost))} below market value` }),
      el("div", { class: "sub", text: quote.venues.slice(0, 3).join(", ") || "route found" }),
    );
  } catch (e) {
    btn.disabled = false;
    btn.textContent = "Retry Jupiter";
    btn.title = e.message;
  }
}

// ---------- actions ----------
async function runWallet(owner) {
  if (!isSolanaAddress(owner)) return status("That doesn't look like a Solana address.", "err");
  setBusy(true);
  try {
    state.mode = "wallet";
    state.rows = await loadWallet(owner);
    if (!state.rows.length) throw new Error("No priced tokens worth $1 or more in this wallet.");
    render();
    const skipped = state.skipped ? ` Left out ${state.skipped} worth under $1 or not priced.` : "";
    status(`Checked ${state.rows.length} tokens in ${owner.slice(0, 4)}…${owner.slice(-4)}.${skipped}`);
  } catch (e) {
    status(e.message, "err");
  } finally {
    setBusy(false);
  }
}

async function runMints() {
  const mints = [...new Set($("mints").value.split(/[\s,]+/).filter(Boolean))];
  const bad = mints.filter((m) => !isSolanaAddress(m));
  if (!mints.length || bad.length) return status(bad.length ? `Not a Solana mint: ${bad[0]}` : "Paste at least one token mint.", "err");
  const size = Number($("size").value);
  if (!(size > 0)) return status("Enter a position size in dollars.", "err");
  setBusy(true);
  try {
    state.mode = "tokens";
    state.rows = await loadMints(mints.slice(0, 50), size);
    render();
    status(`Checked ${state.rows.length} tokens at ${usd(size)} each.`);
  } catch (e) {
    status(e.message, "err");
  } finally {
    setBusy(false);
  }
}

function setBusy(b) {
  for (const id of ["go", "go-tokens", "connect"]) $(id).disabled = b;
}

$("go").addEventListener("click", () => runWallet($("addr").value.trim()));
$("addr").addEventListener("keydown", (e) => e.key === "Enter" && runWallet($("addr").value.trim()));
$("go-tokens").addEventListener("click", runMints);
$("threshold").addEventListener("change", () => state.rows.length && render());
$("crowd").addEventListener("change", () => state.rows.length && render());
document.querySelector("[data-sample]").addEventListener("click", () => {
  $("mints").value = SAMPLE_MINTS.join("\n");
  runMints();
});

$("connect").addEventListener("click", async () => {
  const provider = window.phantom?.solana ?? (window.solana?.isPhantom ? window.solana : null);
  if (!provider) {
    status("Phantom isn't installed in this browser. You can paste a wallet address instead.", "err");
    return;
  }
  try {
    const { publicKey } = await provider.connect();
    const owner = publicKey.toString();
    $("addr").value = owner;
    runWallet(owner);
  } catch {
    status("Wallet connection was cancelled.", "err");
  }
});

// Deep link: /?wallet=<address>
const deep = new URLSearchParams(location.search).get("wallet");
if (deep && isSolanaAddress(deep)) {
  $("addr").value = deep;
  runWallet(deep);
}

