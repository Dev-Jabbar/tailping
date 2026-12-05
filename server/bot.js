require("dotenv").config({ quiet: true });
const { getRules, addRule, deleteRule } = require("./rulestore");
const { FIELD_INFO, FIELDS } = require("./fields");
const { parseRule } = require("./llm");
const { isStableRule, describeStableRule, stableTest } = require("./stable");

const { fetchPools, getMetrics, evaluate, describeRule, suggestStricter } = require("./pools");
const API = `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MAX_RULES = 5;
const AI_LIMIT_PER_HOUR = 10;
const pending = {}; // chatId -> { conditions, at }, waiting for /yes or /no
const aiCalls = {}; // chatId -> timestamps of recent AI requests

const HELP = [
  "TailPing watches new Solana pools and stablecoin prices, and tells you why each alert fired.",
  "",
  "Just type a rule in a sentence, for example:",
  "alert me to new pools with over $5k liquidity and at least 10 buyers",
  "or for stablecoins: alert me if Tether drops below 0.9995",
  "I will show you what I understood. Send /yes to save it or /no to cancel.",
  "",
  "Commands:",
  "/rules - list your rules",
  "/delete <number> - remove a rule",
  "/add <conditions> - advanced: write a rule in code form (see /fields)",
  "/fields - list what you can filter on",
  "/help - show this message",
  "",
  "Data by Coingecko API. Not financial advice.",
].join("\n");

// Send a message. Never log the URL: it contains the token.
async function send(chatId, text) {
  const res = await fetch(`${API}/sendMessage`, {
    signal: AbortSignal.timeout(15000),
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, link_preview_options: { is_disabled: true } }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    console.log("Send failed:", res.status, body.description);
  }
}

// "age_minutes<=15" -> { field, op, value }, or an error message.
function parseCondition(token) {
  const m = token.match(/^([a-z0-9_]+)(>=|<=|>|<)(-?\d+(?:\.\d+)?)$/i);
  if (!m)
    return { error: `I can't read "${token}". Use the form field>=number.` };
  const field = m[1].toLowerCase();
  if (!FIELDS.includes(field)) {
    return { error: `Unknown field "${field}". Send /fields to see the list.` };
  }
  return { cond: { field, op: m[2], value: Number(m[3]) } };
}

function describe(rule) {
  const lines = isStableRule(rule) ? describeStableRule(rule) : describeRule(rule);
  return `#${rule.id}:\n${lines}`;
}

// Check a rule against the newest pools right now, so you know how noisy it is.
async function testRule(conditions) {
  try {
    const pools = await fetchPools();
    const rule = { conditions };
    const ages = pools
      .map((p) => getMetrics(p).age_minutes)
      .filter(Number.isFinite);
    const span = ages.length ? Math.round(Math.max(...ages)) : 0;
    const hits = pools.filter((p) => evaluate(rule, getMetrics(p)).matched);
    const head = `Test on live data: it matches ${hits.length} of the ${pools.length} newest pools (the last ~${span} minutes).`;
    if (hits.length === 0) {
      return (
        head + "\nThat may be too strict, so you might get very few alerts."
      );
    }
    const names = hits
      .slice(0, 3)
      .map((p) => p.attributes.name)
      .join(", ");
    const tail =
      hits.length >= pools.length / 2
        ? "\nThat is a lot. You may get many alerts, so consider tightening it."
        : "";
    return (
      head +
      "\nExamples: " +
      names +
      tail +
      suggestText(conditions, pools, hits) +
      "\nThis is a small sample, a rough guide only."
    );
  } catch (err) {
    console.log("Rule test failed:", err.message);
    return "(I couldn't test it on live pools right now.)";
  }
}

async function handle(msg) {
  const chatId = msg.chat.id;
  const text = (msg.text || "").trim();
  console.log(`Message from chat ${chatId}: ${text.slice(0, 80)}`);

  const parts = text.split(/\s+/);
  const cmd = parts[0].toLowerCase().split("@")[0];
  const args = parts.slice(1);

  if (cmd === "/start") return send(chatId, WELCOME);
  if (cmd === "/help") return send(chatId, HELP);

  if (cmd === "/fields") {
    const lines = ["- Liquidity right now: the money in the pool, in US dollars", "- Trading volume in the last hour, in US dollars", "- Price change in the last hour, in percent (-20 means down 20%)", "- Fully diluted value of the coin, in US dollars", "- Pool age, in minutes", "- Buyers in the last hour: how many different people bought", "- Tether (USDT) price in US dollars", "- USD Coin (USDC) price in US dollars"];
    return send(chatId, "You can ask about:\n" + lines.join("\n") + "\n\nPut them in a sentence, for example: alert me when a new pool has over $5,000 liquidity and at least 10 buyers. Stablecoin prices are a separate kind of rule, for example: alert me if Tether drops below 0.9995.");
  }

  if (cmd === "/rules") {
    const rules = getRules(chatId);
    if (rules.length === 0) {
      return send(
        chatId,
        "You have no rules yet. Type one in a sentence, for example:\nalert me to new pools with over $5k liquidity and at least 10 buyers",
      );
    }
    return send(chatId, "Your rules:\n" + rules.map(describe).join("\n"));
  }

  if (cmd === "/add") {
    if (args.length === 0) {
      return send(
        chatId,
        "Just tell me the rule in your own words, no command needed.\nExample: alert me when a new pool has over $5,000 liquidity and at least 10 buyers.",
      );
    }
    if (args.length > 6)
      return send(chatId, "Please use at most 6 conditions per rule.");
    if (getRules(chatId).length >= MAX_RULES) {
      return send(
        chatId,
        `You already have ${MAX_RULES} rules. Remove one with /delete <number>.`,
      );
    }
    const conditions = [];
    for (const token of args) {
      const r = parseCondition(token);
      if (r.error) return send(chatId, r.error);
      conditions.push(r.cond);
    }
    const rule = addRule(chatId, conditions);
    return send(chatId, "Saved. " + describe(rule));
  }

  if (cmd === "/delete") {
    const id = Number(args[0]);
    if (!Number.isInteger(id))
      return send(chatId, "Use /delete <number>, for example /delete 1");
    const ok = deleteRule(chatId, id);
    return send(
      chatId,
      ok ? `Deleted rule #${id}.` : `You have no rule #${id}.`,
    );
  }

  if (cmd === "/yes") {
    const p = pending[chatId];
    if (!p || Date.now() - p.at > 10 * 60 * 1000) {
      delete pending[chatId];
      return send(chatId, "Nothing to save. Type a rule in a sentence first.");
    }
    if (getRules(chatId).length >= MAX_RULES) {
      return send(
        chatId,
        `You already have ${MAX_RULES} rules. Remove one with /delete <number>.`,
      );
    }
    delete pending[chatId];
    const rule = addRule(chatId, p.conditions);
    return send(chatId, "Saved. " + describe(rule));
  }

  if (cmd === "/no") {
    delete pending[chatId];
    return send(chatId, "Okay, cancelled.");
  }

  if (text.startsWith("/")) {
    return send(
      chatId,
      "I don't know that command. Send /help to see what I can do.",
    );
  }
  if (text.length === 0) return;

  // A plain sentence: ask the AI to turn it into a rule, then ask you to confirm.
  if (text.length > 300)
    return send(chatId, "Please keep it under 300 characters.");
  const now = Date.now();
  aiCalls[chatId] = (aiCalls[chatId] || []).filter((t) => now - t < 3600000);
  if (aiCalls[chatId].length >= AI_LIMIT_PER_HOUR) {
    return send(
      chatId,
      "You've used the AI helper a lot this hour. Try again later, or use /add.",
    );
  }
  aiCalls[chatId].push(now);

  const result = await parseRule(text);
  if (result.busy) aiCalls[chatId].pop();
  if (result.error)
    return send(chatId, result.error + "\nSend /help to see how this works.");

  pending[chatId] = { conditions: result.conditions, at: now };
  const stable = isStableRule({ conditions: result.conditions });
  const preview = stable ? describeStableRule({ conditions: result.conditions }) : describeRule({ conditions: result.conditions });
  const test = stable ? await stableTest(result.conditions) : await testRule(result.conditions);
  return send(
    chatId,
    `I understood this rule:\n${preview}\n\n${test}\n\nSend /yes to save it or /no to cancel.`,
  );
}

// Long polling: ask Telegram for new messages, wait up to 30 s for one.
let offset = 0;
async function poll() {
  console.log("Bot is listening. Press Ctrl+C to stop.");
  while (true) {
    try {
      const res = await fetch(`${API}/getUpdates?timeout=30&offset=${offset}`, {
        signal: AbortSignal.timeout(45000),
      });
      const data = await res.json();
      if (!data.ok) {
        console.log("getUpdates failed:", data.description);
        await sleep(5000);
        continue;
      }
      for (const update of data.result) {
        offset = update.update_id + 1;
        if (update.message) await handle(update.message);
      }
    } catch (err) {
      console.log("Poll error:", err.message);
      await sleep(5000);
    }
  }
}

module.exports = { poll, send };

// Still lets you run the bot alone with: node bot.js
if (require.main === module) poll();

function suggestText(conditions, pools, hits) {
  if (hits.length < pools.length / 2) return "";
  const s = suggestStricter(conditions, pools);
  if (!s) return "";
  return `\nA stricter version would match about ${s.count}:\n${describeRule({ conditions: s.conditions })}\nTo try it, send /no, then describe that rule.`;
}

const WELCOME = "Hi, I'm TailPing.\n\nI watch new Solana pools and stablecoin prices, and ping you when your rule matches, with the numbers behind it.\n\nTo start, type a rule in your own words, for example:\nalert me to new pools with over $5k liquidity and at least 10 buyers\n\nI will test it on live data before you save it. Send /help for all commands.\n\nData by Coingecko API. Not financial advice.";

const WELCOME = "Hi, I'm TailPing.\n\nI watch new Solana pools and stablecoin prices, and ping you when your rule matches, with the numbers behind it.\n\nTo start, type a rule in your own words, for example:\nalert me to new pools with over $5k liquidity and at least 10 buyers\n\nI will test it on live data before you save it. Send /help for all commands.\n\nData by Coingecko API. Not financial advice.";
