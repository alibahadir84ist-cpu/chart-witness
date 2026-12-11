# Chart Witness

**[Live app](https://chart-witness.chart-witness-lab.workers.dev/) · [Event Replay](https://chart-witness.chart-witness-lab.workers.dev/event-replay)**

A crypto editor sees a chart that appears to show BONK up 1.5%. Before repeating that claim, they can use Chart Witness to check whether it held across Solana markets. In the recorded example, one of three BONK pools reached the threshold from its opening price, and that pool accounted for about 96% of the trading volume across the three. The evidence view gives the editor a copyable finding with its UTC window and sources.

![Recorded BONK evidence showing one of three pools reached the 1.5% open-to-peak threshold and that pool represented about 96% of volume](docs/screenshots/bonk-evidence.jpg)

## Run locally

Use Node.js 22.18 or later. Open the project directory in Windows PowerShell and run these commands.

```powershell
npm.cmd ci
npm.cmd run dev
```

Open [http://127.0.0.1:5173/](http://127.0.0.1:5173/). If another development server occupies that port, use `npm.cmd run dev -- --port 5174` and open [http://127.0.0.1:5174/](http://127.0.0.1:5174/). The recorded case runs without a CoinGecko key.

For live checks and Event Replay, prepare the local Worker configuration in PowerShell.

```powershell
Copy-Item .env.example .dev.vars
notepad .dev.vars
```

Set `COINGECKO_API_KEY` to your own key. Leave `COINGECKO_API_PLAN` blank for the default Pro API, including hackathon Analyst keys. Set it to `demo` for a Demo key. Save the file and restart the development server. Keep `.dev.vars` local.

Run `npm.cmd test` for the automated tests and `npm.cmd run build` for the production build.

## Try the recorded BONK case

1. Open the app and select **See the BONK evidence**.
2. Check the recorded 15-minute window starting at **23:45 UTC on December 8, 2026**. The default **1.5%** threshold gives **1 of 3** pools.
3. Set **Minimum move** to **0.5%** to see **2 of 3** pools. Open **View evidence** for a pool’s source or select **Copy finding** to copy the updated finding.

## How CoinGecko API is used

The Cloudflare Worker requests the [CoinGecko on-chain pool list](https://docs.coingecko.com/reference/top-pools-contract-address) for a Solana mint. A live claim check uses the first three distinct pools returned on the first page, in CoinGecko’s order at query time. Event Replay lets the editor request three or five. The Worker fetches [15-minute pool OHLCV data](https://docs.coingecko.com/reference/pool-ohlcv-contract-address) in USD, with the target mint specified in the request. Each replay uses a single OHLCV request per pool for the entire window.

The live charts link to CoinGecko. The recorded BONK case preserves its GeckoTerminal source links. Public results show pool pages and raw request URLs for checking the evidence. The API key is sent by the Worker in a request header. Complete evidence is cached for five minutes, and evidence with missing intervals or provider errors for 20 seconds.

## How Solana is used

Each live lookup starts with a validated 32-byte, base58 Solana token mint. Chart Witness uses the `solana` network in CoinGecko and reports evidence by on-chain liquidity-pool address. The token mint and the pool address identify which asset and market each price series describes.

## Method and limitations

- In **Price claim**, a pool reaches the threshold if its highest trade price in the 15-minute interval is at least that percentage above its opening price. The app compares source prices before rounding the display. The denominator includes only pools with usable trade data, and the result also shows how many pools were checked.
- **Event Replay** uses four full 15-minute candles on each side. If the announcement falls inside a candle, the chart marks that candle and excludes it from both periods. Open-to-close uses the first opening price and last closing price. Open-to-peak uses the first opening price and the highest price observed in the period. USD volume sums the four candles.
- **Data coverage** distinguishes missing candles, zero-trade intervals and provider errors. A replay period needs trade prices in all four candles for price changes. Confirmed zero-trade intervals contribute zero to volume. A missing response or provider error makes that period’s total unavailable. Historical queries use the pool lineup returned at lookup time. Price and volume comparisons describe timing only.

### Replay a real announcement

On October 13, 2026, [Jupiter announced that Q3 Active Staking Rewards claims were live](https://x.com/JupiterExchange/status/2109932940771700746). The post displayed **12:03 in Türkiye (UTC+3)**, which is **09:03 UTC** at the form’s minute precision. Jupiter’s [mint announcement](https://discuss.jup.ag/t/jup-minting-and-accountability/464) identifies the JUP mint as `JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN`.

In **Event Replay**, enter that mint, **October 13, 2026 at 09:03 UTC**, the announcement link and **5 pools**. The comparison is **08:00–09:00 UTC** and **09:15–10:15 UTC**, with **09:00–09:15 UTC** excluded.

> In Orca pool C1MgL…W8Wz, JUP fell 1.04% from open to close in the hour before Jupiter’s Q3 staking rewards announcement and 0.45% in the hour after it, while USD trading volume was $47,280.48 and $491,814.48, respectively.

This finding comes from the live replay captured for the demo, with four trading intervals on each side. Live lookups can reflect changes in pool ranking and coverage.

![Live JUP replay with the selected Orca pool, the announcement time, the two UTC windows, and the close and volume chart](docs/screenshots/event-replay.jpg)

![Expanded 15-minute JUP data table with the event interval marked and supporting pool and API links](docs/screenshots/event-replay-sources.jpg)

### Built for Long Tail

The recorded case, live Solana claim checks, Event Replay, and the copyable evidence workflows were built in December 2026 for the [Analytics, Data & Media track](https://superteam.fun/earn/listing/long-tail-analytics-data-and-media-with-coingecko-data/).
