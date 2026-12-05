const FIELD_INFO = {
  liquidity_usd: "money in the pool, in US dollars",
  volume_h1_usd: "trading volume in the last hour, in US dollars",
  price_change_h1_pct:
    "price change in the last hour, in percent (-20 means down 20%)",
  fdv_usd: "fully diluted value of the coin, in US dollars",
  age_minutes: "minutes since the pool was created",
  buyers_h1: "number of different buyers in the last hour",
  usdt_price_usd: "current price of Tether (USDT), in US dollars, for example 0.995",
  usdc_price_usd: "current price of USD Coin (USDC), in US dollars, for example 0.995",
};

const FIELDS = Object.keys(FIELD_INFO);
const OPS = [">", ">=", "<", "<="];

module.exports = { FIELD_INFO, FIELDS, OPS };
