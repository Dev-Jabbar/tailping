require("dotenv").config({ quiet: true });
const { load } = require("./rulestore");
const { send } = require("./bot");
const { fetchPools, getMetrics, evaluate, getContext } = require("./pools");
const { isStableRule, checkStable } = require("./stable");

const MAX_ALERTS_PER_CHAT_PER_CYCLE = 3;

// Alert text is a template, no LLM involved.
function buildAlert(pool, rule, reasons, context) {
  const a = pool.attributes;
  return [
    `TailPing alert: ${a.name}`,
    `Rule #${rule.id}`,
    "",
    ...reasons.map((r) => "- " + r),
    ...(context.length ? ["", ...context] : []),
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

    const data = await fetchPools();
    console.log(
      `[${new Date().toISOString()}] checked ${data.length} pools for ${chatIds.length} user(s)`,
    );

    const allMetrics = data.map(getMetrics);
    const sent = {}; // alerts sent per chat this cycle
    for (const pool of data) {
      const metrics = allMetrics[data.indexOf(pool)];
      for (const chatId of chatIds) {
        for (const rule of allRules[chatId]) {
          if (isStableRule(rule)) continue;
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
            await send(chatId, buildAlert(pool, rule, reasons, getContext(metrics, allMetrics)));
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
  checkStable(load, send);
  setInterval(() => checkStable(load, send), 60 * 1000);
}

module.exports = { startEngine };
