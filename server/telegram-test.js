require("dotenv").config({ quiet: true });

const token = process.env.TELEGRAM_BOT_TOKEN;

async function main() {
  if (!token) return console.error("Missing TELEGRAM_BOT_TOKEN in .env");
  const base = `https://api.telegram.org/bot${token}`;

  const upd = await (await fetch(`${base}/getUpdates`)).json();
  if (!upd.ok) return console.error("Telegram error:", upd.description);

  const chatId = upd.result.at(-1)?.message?.chat?.id;
  if (!chatId) {
    return console.log(
      "No messages found. Send 'hi' to your bot in Telegram, then run again.",
    );
  }
  console.log("Your chat id:", chatId);

  const r = await (
    await fetch(`${base}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: "TailPing is alive." }),
    })
  ).json();
  console.log("Message sent:", r.ok);
}

main();
