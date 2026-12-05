require("dotenv").config({ quiet: true });

const STABLE = {
  usdt_price_usd: { id: "tether", name: "Tether (USDT)" },
  usdc_price_usd: { id: "usd-coin", name: "USD Coin (USDC)" },
};
const WORDS = { ">": "above", ">=": "at or above", "<": "below", "<=": "at or below" };
const ops = {
  ">": (x, y) => x > y,
  ">=": (x, y) => x >= y,
  "<": (x, y) => x < y,
  "<=": (x, y) => x <= y,
};
const dollars = (n) => "$" + Number(n).toFixed(4);

function isStableRule(rule) {
  return rule.conditions.length > 0 && rule.conditions.every((c) => STABLE[c.field]);
}

function describeStableRule(rule) {
  return rule.conditions
    .map((c) => `- ${STABLE[c.field].name} price: ${WORDS[c.op]} ${dollars(c.value)}`)
    .join("\n");
}

let cache = { at: 0, data: null };

async function fetchPrices() {
  if (cache.data && Date.now() - cache.at < 20000) return cache.data;
  const ids = Object.values(STABLE).map((s) => s.id).join(",");
  const res = await fetch(
    `https://pro-api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=usd`,
    {
      signal: AbortSignal.timeout(20000),
      headers: { "x-cg-pro-api-key": process.env.COINGECKO_API_KEY },
    },
  );
  if (!res.ok) throw new Error("CoinGecko returned " + res.status);
  const json = await res.json();
  const prices = {};
  for (const [field, s] of Object.entries(STABLE)) prices[field] = Number(json[s.id]?.usd);
  cache = { at: Date.now(), data: prices };
  return prices;
}

function evaluateStable(rule, prices) {
  const reasons = [];
  for (const c of rule.conditions) {
    const actual = prices[c.field];
    if (!Number.isFinite(actual) || !ops[c.op](actual, c.value)) {
      return { matched: false, reasons: [] };
    }
    reasons.push(
      `${STABLE[c.field].name} price: ${dollars(actual)} (your rule: ${WORDS[c.op]} ${dollars(c.value)})`,
    );
  }
  return { matched: true, reasons };
}

async function stableTest(conditions) {
  try {
    const prices = await fetchPrices();
    const now = conditions
      .map((c) => `${STABLE[c.field].name}: ${Number.isFinite(prices[c.field]) ? dollars(prices[c.field]) : "unknown"}`)
      .join(", ");
    const hit = evaluateStable({ conditions }, prices).matched;
    return (
      `Right now: ${now}.\n` +
      (hit
        ? "This rule is already true, so you would be alerted straight away."
        : "This rule is not true right now. I will alert you when it becomes true.") +
      "\nI check prices every minute."
    );
  } catch (err) {
    console.log("Stable test failed:", err.message);
    return "(I couldn't check live prices right now.)";
  }
}

const active = new Set(); // chat|rule, so one alert per depeg, not one per minute

async function checkStable(load, send) {
  try {
    const all = load();
    const jobs = [];
    for (const chatId of Object.keys(all))
      for (const rule of all[chatId]) if (isStableRule(rule)) jobs.push({ chatId, rule });
    const keys = jobs.map((j) => `${j.chatId}|${j.rule.id}`);
    for (const k of [...active]) if (!keys.includes(k)) active.delete(k);
    if (jobs.length === 0) return;
    const prices = await fetchPrices();
    for (const { chatId, rule } of jobs) {
      const key = `${chatId}|${rule.id}`;
      const { matched, reasons } = evaluateStable(rule, prices);
      if (!matched) {
        active.delete(key);
        continue;
      }
      if (active.has(key)) continue;
      active.add(key);
      console.log(`STABLE MATCH: chat ${chatId}, rule #${rule.id}`);
      const text = ["TailPing alert: stablecoin price", `Rule #${rule.id}`, "", ...reasons.map((r) => "- " + r), "", "Data by Coingecko API. Not financial advice."];
      await send(chatId, text.join("\n"));
    }
  } catch (err) {
    console.log("Stable check failed:", err.message);
  }
}

module.exports = { STABLE, isStableRule, describeStableRule, stableTest, checkStable };
