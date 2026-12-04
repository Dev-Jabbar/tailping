require("dotenv").config({ quiet: true });
const { getRules, addRule, deleteRule } = require("./rulestore");

const API = `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MAX_RULES = 5;
const FIELDS = [
  "liquidity_usd",
  "volume_h1_usd",
  "price_change_h1_pct",
  "fdv_usd",
  "age_minutes",
  "buyers_h1",
];

const HELP = [
  "TailPing watches new Solana pools and tells you why each alert fired.",
  "",
  "Commands:",
  "/rules - list your rules",
  "/add <conditions> - create a rule",
  "/delete <number> - remove a rule",
  "/fields - list what you can filter on",
  "/help - show this message",
  "",
  "Example:",
  "/add liquidity_usd>=5000 age_minutes<=15 buyers_h1>=10",
  "",
  "Plain-language rules are coming next.",
  "Data by Coingecko API. Not financial advice.",
].join("\n");

// Send a message. Never log the URL: it contains the token.
async function send(chatId, text) {
  const res = await fetch(`${API}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text }),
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
  const parts = rule.conditions.map((c) => `${c.field} ${c.op} ${c.value}`);
  return `#${rule.id}: ${parts.join(" AND ")}`;
}

async function handle(msg) {
  const chatId = msg.chat.id;
  const text = (msg.text || "").trim();
  console.log(`Message from chat ${chatId}: ${text}`);

  const parts = text.split(/\s+/);
  const cmd = parts[0].toLowerCase().split("@")[0];
  const args = parts.slice(1);

  if (cmd === "/start" || cmd === "/help") {
    return send(chatId, HELP);
  }

  if (cmd === "/fields") {
    return send(
      chatId,
      "Fields you can use:\n" + FIELDS.map((f) => "- " + f).join("\n"),
    );
  }

  if (cmd === "/rules") {
    const rules = getRules(chatId);
    if (rules.length === 0) {
      return send(
        chatId,
        "You have no rules yet. Try:\n/add liquidity_usd>=5000 age_minutes<=15 buyers_h1>=10",
      );
    }
    return send(chatId, "Your rules:\n" + rules.map(describe).join("\n"));
  }

  if (cmd === "/add") {
    if (args.length === 0) {
      return send(
        chatId,
        "Add at least one condition, for example:\n/add liquidity_usd>=5000 age_minutes<=15",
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

  return send(
    chatId,
    "I don't know that yet. Send /help to see what I can do.",
  );
}

// Long polling: ask Telegram for new messages, wait up to 30 s for one.
let offset = 0;
async function poll() {
  console.log("Bot is listening. Press Ctrl+C to stop.");
  while (true) {
    try {
      const res = await fetch(`${API}/getUpdates?timeout=30&offset=${offset}`);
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
