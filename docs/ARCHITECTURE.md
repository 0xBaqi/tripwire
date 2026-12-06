# Architecture

```mermaid
flowchart TB
    subgraph Browser
      APP[Cover · Stats · Evidence]
      BW[Play wallet<br/>localStorage, devnet only]
      WS[Wallet-standard wallet<br/>Phantom · Solflare · Backpack]
    end
    subgraph Vercel["apps/web on Vercel"]
      GAS["/api/gas"]
      IMP["/api/import/phoenix"]
      OG["/opengraph-image"]
    end
    subgraph CF["Cloudflare"]
      S[apps/sampler<br/>cron, every minute]
    end
    subgraph GH["GitHub Actions"]
      R[resolve<br/>every 10 min]
      X[index-trades<br/>every 10 min]
      L[create-ladder<br/>16:10 UTC + hourly fill runs to 20:15]
    end
    DB[(Supabase)]
    PM[(pm-AMM program<br/>Solana devnet)]
    PY[(Pyth Push Oracle accounts<br/>Solana mainnet)]
    PX[Phoenix perps API]
    CB[Coinbase 1-min candles]
    FA[PREDICT devnet faucet]

    APP --> BW & WS
    BW -- swap · claim --> PM
    WS -- swap · claim --> PM
    APP -- read-only --> DB
    APP --> GAS
    APP --> IMP --> PX
    BW -- mUSDC --> FA
    S -- read --> PY
    S -- price_samples --> DB
    L -- create market --> PM
    L -- top-up --> FA
    R -- mark & close touched · resolve · reclaim seed --> PM
    R -- cross-check --> CB
    R -- evidence --> DB
    X -- read transactions --> PM
    X -- trades --> DB
    OG -- odds --> PM
```

## Components

| Path | Runs on | Role |
|---|---|---|
| `packages/core` | anywhere | Pure TypeScript, no network, tested: liquidation price, barrier-touch fair price (reflection principle with a Broadie–Glasserman correction for one-minute sampling), ladder construction, cover planning, the resolution rule. |
| `apps/web` | Vercel | Next.js App Router. Reads markets and samples from Supabase with the public key, pool state from the chain, and signs swaps and claims in the user's wallet. Three server routes, listed below. |
| `apps/sampler` | Cloudflare Workers | Per-minute cron. One batched RPC call reads the Pyth Push Oracle accounts for SOL, ETH and BTC on mainnet (shards 0 and 7). It checks each account is owned by the Pyth Receiver (`rec5EKMG…`) and fully verified, keeps the newest update per asset, and writes it to `price_samples`. |
| `apps/keeper` | GitHub Actions | The only component that signs. `resolve` marks touches and closes touched pools (withdraws keeper liquidity), resolves expired markets with evidence and reclaims LP seed. `index-trades` reads every swap and claim on Tripwire markets into `trades`. `create-ladder` opens the next day's ladder. `fund-sponsor` tops up the web sponsor with SOL and mUSDC. All tasks refuse to run unless the RPC's genesis hash is devnet's. |
| `supabase/` | Supabase | `markets`, `price_samples`, `trades`, the `trade_stats` view. Row-level security: public read, writes only with the service key. |

### Web server routes

| Route | Why it exists |
|---|---|
| `/api/gas` | PREDICT's faucet sends mUSDC but skips SOL when its reserve is low, and a wallet with no SOL can't pay fees. This sends 0.015 devnet SOL from a separate sponsor wallet (never the keeper), only to wallets that already hold mUSDC and are nearly out of SOL. It never lets the sponsor drop below a floor. |
| `/api/fund` | PREDICT's devnet faucet has a daily cap shared by every project using it. When it refuses with 429, a brand-new play wallet gets 100 mUSDC and fee SOL from the same sponsor wallet instead. One claim per wallet (only wallets that never held mUSDC), and it stops when the sponsor runs low. |
| `/api/import/phoenix` | Reads a wallet's open Phoenix perps positions from Phoenix's public API (mainnet, read-only). Returns side, entry, notional and Phoenix's own liquidation price. It runs server-side so the browser doesn't depend on Phoenix's CORS policy. Nothing is signed or stored. |
| `/opengraph-image` | Link-preview card of today's crash and pump odds, built from live pools and refreshed every 5 minutes. |

## Daily cycle (UTC)

| Time | What happens |
|---|---|
| every minute | Sampler stores a Pyth sample per asset. |
| every 10 min, and at once when the sampler sees a sample cross a live barrier | Keeper marks touched markets and withdraws their liquidity so they can't sell YES that has already won, resolves any market more than 2 minutes past expiry, reclaims LP seed from markets resolved in the last 3 days, then indexes new trades. |
| 16:00 | The day's ladder expires. |
| 16:10 | Keeper resolves it, reclaims its seed, then creates the next ladder. Barriers are ±5/10/15% of the latest Pyth price; seeds are 1,000/750/400 mUSDC; each pool opens at the model's fair price using 24 hours of realized volatility. |
| 17:15–20:15 | Fill runs create any barriers skipped because mUSDC ran short (the faucet allows 1,000 mUSDC per hour). |

## Decisions

- **No custom on-chain program.** pm-AMM already provides binary markets, a pool built for prediction-market prices, and creator resolution. Tripwire is the product layer: pricing, sizing, settlement evidence and the trader-facing flow.
- **Shared ladders, not one market per user.** Six markets a day concentrate liquidity where cover demand is; per-user markets would each be too thin to price.
- **Seed weighted to demand.** The ±5% barriers get the deepest seed (1,000 vs 400 mUSDC). Seeds were doubled-plus on 4 Dec 2026 after pricing live pools: at 250 mUSDC, $200 of -10% cover averaged 23¢ per $1 on a 1¢ pool; at 750 it averages about 3.5¢. When the first ladder was seeded evenly, a few test buys pushed the nearest barrier from 17% to 56%.
- **Duplicate protection by percentage, not name.** Barriers are rounded from the live price, so a rerun later in the day produced different names and, once, a second ladder. Rungs are now matched by their percentage from the opening price. The extra markets from that day are marked `listed = false`: hidden in the app, still resolved.
- **Sampler and signer split.** The per-minute job stays within Cloudflare's free CPU limit, and signing keys live only in GitHub Actions secrets.
- **Mainnet Pyth, read-only.** Devnet price feeds can go quiet for days; the mainnet accounts are what real perps settle against. No Pyth API key is used.
- **Cross-check holds, never settles.** Coinbase candles can stop a resolution and flag it for review. They can never decide one.
- **Stats exclude ourselves.** The indexer stores every trade but flags Tripwire's own wallets (`INTERNAL` in `apps/keeper/src/index-trades.ts`), and `trade_stats` counts only the rest.
- **One network switch.** `NEXT_PUBLIC_CLUSTER` selects RPC and USDC mint. On mainnet the play wallet refuses to load, so only real wallets can trade.
