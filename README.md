<p align="center">
  <img src="assets/tailping-logo.png" alt="TailPing logo" width="120">
</p>

# TailPing

**An alert bot you talk to. It tests your rule against live data before you save it, and shows its working in every alert.**

TailPing is a Telegram bot that watches new Solana pools and stablecoin prices and pings you when a rule you wrote in plain words matches. Built for the **Long Tail** hackathon (Coingecko API x Superteam), **AI Agents** track.

- Bot: [@tailping_jab_bot](https://t.me/tailping_jab_bot)
- Demo video (up to 3 minutes): TODO: paste the YouTube, Loom or X link here
- Started: 3 December 2026 (first commit), inside the build window. Everything in this repo was written during the hackathon. It is a new project, not an existing one.

Data by Coingecko API. Not financial advice.

## Try it

1. Open [@tailping_jab_bot](https://t.me/tailping_jab_bot) and press **Start**.
2. Type a rule in your own words, for example:
   - `alert me to new pools with over $5k liquidity and at least 10 buyers`
   - `alert me if Tether drops below 0.9995`
3. The bot shows what it understood, then tests the rule on live data (how many of the 20 newest pools match right now).
4. Send `/yes` to save the rule or `/no` to cancel.
5. When a pool or price matches, you get an alert with the real numbers next to your rule.

The hosted bot runs on a free hosting plan. If it is ever offline, run it yourself (see **Setup** below).

## Screenshots

![Rule preview and live test](docs/screenshots/preview.png)

_A rule typed in plain words. The bot shows what it understood and tests it on the 20 newest pools before saving._

![A live alert](docs/screenshots/alert.png)

_A saved rule and its alerts. Each shows the real number next to your rule, a GeckoTerminal link and the Coingecko attribution._

![A stablecoin rule](docs/screenshots/stablecoin.png)

_A stablecoin rule. The bot shows the live Tether price and warns that the rule is already true._

![Welcome message](docs/screenshots/welcome.png)

_The welcome message a new user gets._

## How it works

1. **You write a rule in a sentence.** Gemini turns the sentence into a small structured rule (a list of conditions such as `liquidity_usd >= 5000`).
2. **Code checks the rule.** The result is validated against a fixed list of fields and operators before anything is saved. Anything that is not on the list is refused.
3. **Live test before you save.** The bot runs your rule against the 20 newest pools right now and tells you how many match, with a warning if the rule looks too strict (matches none) or too loose (matches half or more). If it is too loose, it suggests a stricter version, found by plain code.
4. **You confirm** with `/yes` or `/no`.
5. **Every 60 seconds** the bot fetches the newest pools and checks every saved rule.
6. **Alerts show their working.** Each alert lists the actual value next to your rule, for example `Liquidity right now: $9,413 (your rule: at least $1,000)`, plus a GeckoTerminal link.

**The AI never produces a number you see.** Gemini is used once per sentence, only to turn your words into a rule. Rules are evaluated by plain code, and alert text is a template filled with data from the Coingecko API. The prompt tells the model not to invent thresholds, and a sentence with no real condition is refused.

### What you can filter on

| Pool rules                            | Stablecoin rules            |
| ------------------------------------- | --------------------------- |
| Liquidity right now (USD)             | Tether (USDT) price (USD)   |
| Trading volume in the last hour (USD) | USD Coin (USDC) price (USD) |
| Price change in the last hour (%)     |                             |
| Fully diluted value (USD)             |                             |
| Pool age (minutes)                    |                             |
| Buyers in the last hour               |                             |

Stablecoin rules fire once when the price crosses your limit, then reset after the price recovers.

### Commands

| Command             | What it does                                                                                                   |
| ------------------- | -------------------------------------------------------------------------------------------------------------- |
| `/start`            | Short welcome                                                                                                  |
| `/help`             | Full list of commands                                                                                          |
| `/rules`            | List your rules                                                                                                |
| `/delete <number>`  | Remove a rule                                                                                                  |
| `/fields`           | List what you can filter on                                                                                    |
| `/add <conditions>` | Advanced: write a rule in code form, for example `/add liquidity_usd>=1000 buyers_h1>=5`. Works without the AI |
| `/yes`, `/no`       | Confirm or cancel the rule the bot just showed you                                                             |

Limits: 5 rules per user, 6 conditions per rule, 300 characters per sentence, 10 AI requests per hour per chat, and at most 3 alerts per chat per check (every 60 seconds).

## How TailPing differs

TailPing is not unique. Screening new Solana pools against rules and posting reasons to Telegram is one of the example ideas on this track's listing, and other bots and entries do similar things. TailPing's angle is:

- **You write the rule in plain words**, not in a settings screen or a fixed filter list.
- **The bot tests your rule on live data before you save it**, and warns you if it will be too quiet or too noisy.
- **Every alert shows its working** in plain words, with the real numbers next to your rule.
- **Code, not the model, decides.** The language model only translates your sentence.

It is also not based on a Long Tail Builder Kit recipe. The AI Agents recipe in the kit (a 24/7 market agent) starts from a wallet and explains why a portfolio moved. TailPing starts from a rule you write and watches the market for it.

## How Coingecko API is used

Coingecko data drives the whole product. Both calls send the API key in the `x-cg-pro-api-key` header.

| Endpoint                                                               | Used for                                                                                                                                                                                                     | How often                                                     |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| `GET /api/v3/onchain/networks/solana/new_pools?include=base_token,dex` | The newest Solana pools. Liquidity, volume, price change, fully diluted value, pool age and buyer counts are read from this response. Used for the live test before saving and for the 60-second rule check. | Every 60 seconds (responses are cached for 20 seconds)        |
| `GET /api/v3/simple/price?ids=tether,usd-coin&vs_currencies=usd`       | Tether and USD Coin prices for stablecoin rules and their live preview.                                                                                                                                      | Once per minute, and only while someone has a stablecoin rule |

Coingecko data is attributed wherever it is shown: in `/start`, `/help`, every alert, and the bot's description in Telegram.

## How Solana is used

TailPing reads **Solana onchain data**: the newest Solana pools and their liquidity, volume, buyers and age, through Coingecko's onchain API (network `solana`). Each alert links to the pool on GeckoTerminal.

TailPing does not connect a wallet, sign transactions or hold funds. It only reads and alerts.

## Setup

You need Node.js 22 or newer, a Telegram bot token from [@BotFather](https://t.me/BotFather), a Coingecko API key and a Gemini API key from [Google AI Studio](https://aistudio.google.com).

```bash
git clone https://github.com/Dev-Jabbar/tailping.git
cd tailping/server
npm install
cp .env.example .env
```

Open `.env` and fill in your own values:

| Variable             | What it is                                                       |
| -------------------- | ---------------------------------------------------------------- |
| `COINGECKO_API_KEY`  | Your Coingecko API key                                           |
| `TELEGRAM_BOT_TOKEN` | The token BotFather gave you                                     |
| `TELEGRAM_CHAT_ID`   | Your Telegram chat ID                                            |
| `GEMINI_API_KEY`     | Your Gemini API key                                              |
| `RULES_FILE`         | Optional. Where rules are saved. Defaults to `server/rules.json` |

Then start the bot:

```bash
node app.js
```

Open your bot in Telegram and send `/start`. Only one copy of the bot can run at a time, because Telegram allows only one process to poll a bot. Never commit your `.env` file (it is already in `.gitignore`).

If the AI helper is busy (Gemini's free tier sometimes is), `/add` still works because it does not use the AI.

## Deploying

The repo has a small `package.json` in the root, so a host can run `npm start`, which installs the `server` packages and starts `server/app.js`. The hosted bot runs on a free FadeHost plan, with the rules file kept on persistent storage by setting `RULES_FILE=/data/rules.json`. On that plan a push does not redeploy automatically, so the latest commit is pulled with the "Redeploy" button.

## Project layout

```
server/
  app.js        starts the rule engine and the bot
  bot.js        Telegram long polling and commands
  engine.js     60-second loop, alert text, alert limits
  pools.js      fetches pools, reads metrics, evaluates rules, suggests stricter rules
  stable.js     stablecoin price rules
  llm.js        turns a sentence into a rule with Gemini
  fields.js     the allowed fields and operators
  rulestore.js  saves rules per chat in a JSON file
assets/         logo
```

## Known limits

- The live test looks at the 20 newest pools only, so it is a rough guide, not a forecast.
- Brand-new pools are mostly small, so strict rules fire rarely. The live test tells you this before you save.
- Stablecoin depegs are rare. The demo rule ("below 0.9995") is set just under today's price so it fires at once. It is a demo setting, not a real depeg.
- Rules are kept in a JSON file on one server, and alert history is not stored yet.
- Gemini's free tier can be busy. If so, the bot says so, and `/add` still works without it.

Data by Coingecko API. Not financial advice.
