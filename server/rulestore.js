const fs = require("fs");
const path = require("path");

const FILE = process.env.RULES_FILE || path.join(__dirname, "rules.json");

function load() {
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch {
    return {};
  }
}

function save(data) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
}

function getRules(chatId) {
  return load()[chatId] || [];
}

function addRule(chatId, conditions) {
  const data = load();
  const list = data[chatId] || [];
  const id = list.reduce((m, r) => Math.max(m, r.id), 0) + 1;
  const rule = { id, name: `Rule ${id}`, conditions };
  list.push(rule);
  data[chatId] = list;
  save(data);
  return rule;
}

function deleteRule(chatId, id) {
  const data = load();
  const list = data[chatId] || [];
  const next = list.filter((r) => r.id !== id);
  if (next.length === list.length) return false;
  data[chatId] = next;
  save(data);
  return true;
}

module.exports = { load, getRules, addRule, deleteRule };
