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
      describe(c, actual),
    );
  }
  return { matched: true, reasons };
}






module.exports = { fetchPools, getMetrics, evaluate, describeRule, suggestStricter };

const LABELS = {
  liquidity_usd: ["Liquidity right now", "$"],
  volume_h1_usd: ["Volume in the last hour", "$"],
  price_change_h1_pct: ["Price change in the last hour", ""],
  fdv_usd: ["Fully diluted value", "$"],
  age_minutes: ["Pool age", ""],
  buyers_h1: ["Buyers in the last hour", ""],
};
const WORDS = { ">": "more than", ">=": "at least", "<": "less than", "<=": "at most" };

function describe(c, actual) {
  const [name, prefix] = LABELS[c.field] || [c.field, ""];
  let unit = "";
  if (c.field === "age_minutes") unit = " min";
  if (c.field === "price_change_h1_pct") unit = "%";
  const fmt = (n) => prefix + (prefix === "$" ? Math.round(n) : Math.round(n * 100) / 100).toLocaleString("en-US") + unit;
  return `${name}: ${fmt(actual)} (your rule: ${WORDS[c.op]} ${fmt(c.value)})`;
}

function describeRule(rule) {
  return rule.conditions
    .map((c) => {
      const [name, prefix] = LABELS[c.field] || [c.field, ""];
      let unit = "";
      if (c.field === "age_minutes") unit = " min";
      if (c.field === "price_change_h1_pct") unit = "%";
      const n = (Math.round(c.value * 100) / 100).toLocaleString("en-US");
      return `- ${name}: ${WORDS[c.op]} ${prefix}${n}${unit}`;
    })
    .join("\n");
}


function niceRound(n, up) {
  if (Math.abs(n) < 10) return up ? Math.ceil(n) : Math.floor(n);
  const step = Math.pow(10, Math.floor(Math.log10(Math.abs(n))) - 1);
  return (up ? Math.ceil(n / step) : Math.floor(n / step)) * step;
}

function suggestStricter(conditions, pools) {
  const run = (conds) =>
    pools.filter((p) => evaluate({ conditions: conds }, getMetrics(p)).matched);
  const hits = run(conditions);
  if (hits.length < 6) return null;
  for (let i = 0; i < conditions.length; i++) {
    const c = conditions[i];
    const lower = c.op === ">" || c.op === ">=";
    const vals = hits
      .map((p) => getMetrics(p)[c.field])
      .filter(Number.isFinite)
      .sort((x, y) => (lower ? y - x : x - y));
    if (vals.length < 6) continue;
    const value = niceRound(vals[2], !lower);
    if (lower ? value <= c.value : value >= c.value) continue;
    const next = conditions.map((x, j) => (j === i ? { ...x, value } : x));
    const count = run(next).length;
    if (count >= 1 && count <= 6) return { conditions: next, count };
  }
  return null;
}
