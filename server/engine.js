require("dotenv").config({ quiet: true });
const { load } = require("./rulestore");
const { send } = require("./bot");

const MAX_ALERTS_PER_CHAT_PER_CYCLE = 3;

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

// Alert text is a template, no LLM involved.
function buildAlert(pool, rule, reasons) {
  const a = pool.attributes;
  return [
    `TailPing alert: ${a.name}`,
    `Rule #${rule.id}`,
    "",
    ...reasons.map((r) => "- " + r),
    "",
    `https://www.geckoterminal.com/solana/pools/${a.address}`,
    "Data by Coingecko API. Not financial advice.",
  ].join("\n");
}

const seen = new Set(); // chat|rule|pool, so nobody is alerted twice

async function check() {
  try {
    const allRules = load(); // { chatId: [rules] }
    const chatIds = Object.keys(allRules).filter(
      (id) => allRules[id].length > 0,
    );

    if (chatIds.length === 0) {
      console.log(`[${new Date().toISOString()}] no rules saved, skipping`);
      return;
    }

    const res = await fetch(URL, {
      headers: { "x-cg-pro-api-key": process.env.COINGECKO_API_KEY },
    });
    if (!res.ok) {
      console.log("Fetch failed:", res.status);
      return;
    }
    const { data } = await res.json();
    console.log(
      `[${new Date().toISOString()}] checked ${data.length} pools for ${chatIds.length} user(s)`,
    );

    const sent = {}; // alerts sent per chat this cycle
    for (const pool of data) {
      const metrics = getMetrics(pool);
      for (const chatId of chatIds) {
        for (const rule of allRules[chatId]) {
          const key = `${chatId}|${rule.id}|${pool.id}`;
          if (seen.has(key)) continue;
          const { matched, reasons } = evaluate(rule, metrics);
          if (!matched) continue;

          seen.add(key);
          console.log(
            `MATCH: ${pool.attributes.name} -> chat ${chatId}, rule #${rule.id}`,
          );
          sent[chatId] = sent[chatId] || 0;
          if (sent[chatId] < MAX_ALERTS_PER_CHAT_PER_CYCLE) {
            sent[chatId]++;
            await send(chatId, buildAlert(pool, rule, reasons));
          } else {
            console.log("  (alert cap reached for this chat, not sent)");
          }
        }
      }
    }
    if (seen.size > 50000) seen.clear(); // keep memory small
  } catch (err) {
    console.log("Check failed:", err.message);
  }
}

function startEngine() {
  check();
  setInterval(check, 60 * 1000); // every 60 seconds
}

module.exports = { startEngine };
