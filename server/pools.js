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


function median(values) {
  const sorted = [...values].sort((x, y) => x - y);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const CONTEXT_FIELDS = [
  ["liquidity_usd", "Liquidity", "$"],
  ["volume_h1_usd", "1h volume", "$"],
  ["buyers_h1", "1h buyers", ""],
];

function formatNumber(n, prefix) {
  return prefix + Math.round(n).toLocaleString("en-US");
}

function getContextOld(metrics, allMetrics) {
  const lines = [];
  for (const [field, label, prefix] of CONTEXT_FIELDS) {
    const actual = metrics[field];
    if (!Number.isFinite(actual)) continue;
    const values = allMetrics.map((m) => m[field]).filter(Number.isFinite);
    if (values.length < 5) continue;
    const below = values.filter((v) => v < actual).length;
    const med = formatNumber(median(values), prefix);
    lines.push(
      `${label}: ${formatNumber(actual, prefix)} vs median ${med} (more than ${below} of the ${values.length} pools)`,
    );
  }
  return lines;
}

module.exports = { fetchPools, getMetrics, evaluate, getContext, describeRule, suggestStricter };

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

function getContext(metrics, allMetrics) {
  return [];
  const parts = [];
  for (const [field, word] of [["liquidity_usd", "liquidity"], ["buyers_h1", "buyer count"]]) {
    const actual = metrics[field];
    if (!Number.isFinite(actual)) continue;
    const values = allMetrics.map((m) => m[field]).filter(Number.isFinite);
    if (values.length < 5) continue;
    const below = values.filter((v) => v < actual).length;
    parts.push(`its ${word} beats ${below} of them`);
  }
  if (parts.length === 0) return [];
  return [`Compared with the ${allMetrics.length} newest pools, ${parts.join(" and ")}.`];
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
