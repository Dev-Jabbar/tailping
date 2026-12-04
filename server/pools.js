require("dotenv").config({ quiet: true });

const URL =
  "https://pro-api.coingecko.com/api/v3/onchain/networks/solana/new_pools?include=base_token,dex";

// Remember the last answer for 20 seconds, so tests don't spam the API.
let cache = { at: 0, data: null };

async function fetchPools() {
  if (cache.data && Date.now() - cache.at < 20000) return cache.data;
  const res = await fetch(URL, {
    signal: AbortSignal.timeout(20000),
    headers: { "x-cg-pro-api-key": process.env.COINGECKO_API_KEY },
  });
  if (!res.ok) throw new Error("CoinGecko returned " + res.status);
  const { data } = await res.json();
  cache = { at: Date.now(), data };
  return data;
}

// Turn a raw pool into simple named numbers we can compare.
function getMetrics(pool) {
  const a = pool.attributes;
  return {
    liquidity_usd: Number(a.reserve_in_usd),
    volume_h1_usd: Number(a.volume_usd?.h1),
    price_change_h1_pct: Number(a.price_change_percentage?.h1),
    fdv_usd: Number(a.fdv_usd),
    age_minutes: (Date.now() - Date.parse(a.pool_created_at)) / 60000,
    buyers_h1: Number(a.transactions?.h1?.buyers),
  };
}

const ops = {
  ">": (x, y) => x > y,
  ">=": (x, y) => x >= y,
  "<": (x, y) => x < y,
  "<=": (x, y) => x <= y,
};

// Check one rule against one pool. Missing data counts as "no match".
function evaluate(rule, metrics) {
  const reasons = [];
  for (const c of rule.conditions) {
    const actual = metrics[c.field];
    if (!Number.isFinite(actual) || !ops[c.op](actual, c.value)) {
      return { matched: false, reasons: [] };
    }
    reasons.push(
      `${c.field} = ${Math.round(actual * 100) / 100} (${c.op} ${c.value})`,
    );
  }
  return { matched: true, reasons };
}

module.exports = { fetchPools, getMetrics, evaluate };
