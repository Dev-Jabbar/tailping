require("dotenv").config();

async function main() {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) {
    console.error("No COINGECKO_API_KEY found. Check your .env file.");
    return;
  }

  const url =
    "https://pro-api.coingecko.com/api/v3/onchain/networks/solana/new_pools?include=base_token,dex";

  const res = await fetch(url, { headers: { "x-cg-pro-api-key": key } });
  console.log("HTTP status:", res.status);
  if (!res.ok) {
    console.log(await res.text());
    return;
  }

  const json = await res.json();
  console.log("Pools returned:", json.data.length);

  for (const pool of json.data.slice(0, 5)) {
    const a = pool.attributes;
    console.log("---");
    console.log("Name:      ", a.name);
    console.log("Created:   ", a.pool_created_at);
    console.log("Liquidity: ", a.reserve_in_usd);
    console.log("Volume 24h:", a.volume_usd?.h24);
    console.log("Price 1h %:", a.price_change_percentage?.h1);
  }
}

main();
