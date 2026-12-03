require("dotenv").config({ quiet: true });

// A rule is just data. Later, the LLM will turn a sentence into this shape.
const rules = [
  {
    name: "Fresh pool with some traction",
    conditions: [
      { field: "liquidity_usd", op: ">=", value: 1500 },
      { field: "age_minutes", op: "<=", value: 30 },
      { field: "buyers_h1", op: ">=", value: 3 },
    ],
  },
];

const URL =
  "https://pro-api.coingecko.com/api/v3/onchain/networks/solana/new_pools?include=base_token,dex";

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

const seen = new Set(); // don't alert twice for the same pool

async function check() {
  const res = await fetch(URL, {
    headers: { "x-cg-pro-api-key": process.env.COINGECKO_API_KEY },
  });
  if (!res.ok) {
    console.log("Fetch failed:", res.status);
    return;
  }
  const { data } = await res.json();
  console.log(`[${new Date().toISOString()}] checked ${data.length} pools`);

  for (const pool of data) {
    for (const rule of rules) {
      const key = pool.id + "|" + rule.name;
      if (seen.has(key)) continue;
      const { matched, reasons } = evaluate(rule, getMetrics(pool));
      if (matched) {
        seen.add(key);
        console.log(`\nMATCH: ${pool.attributes.name} -> rule "${rule.name}"`);
        reasons.forEach((r) => console.log("  - " + r));
      }
    }
  }
}

check();
setInterval(check, 60 * 1000); // every 60 seconds
