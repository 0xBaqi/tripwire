# Tripwire

**Liquidation cover for Solana perps.**
Set a tripwire at your liquidation price. If the price touches it before expiry, your cover pays out at settlement.

**[Live app (devnet)](#)** · **[2-minute demo](#)** · **[Crash Odds board](#)** · **[Resolution evidence](#)**

> **Devnet only.** Test tokens, no real money. Built for the Solana Foundation *Perps and Prediction Markets* hackathon, December 2026.

<!-- GIF: buy cover in one tap → price touches barrier → payout -->

---

## The problem

On perps, one wick can wipe out your collateral in seconds. Liquidation cascades unwound hundreds of millions of dollars of Solana positions in 2026, and a trader today has no simple way to hedge that one risk. Stop-losses fill late in a wick. Closing the position gives up the trade.

## What Tripwire does

Tripwire turns a prediction market into insurance. Each **cover market** asks one question:

> *Will SOL touch $X before 16:00 UTC tomorrow?*

If you hold a leveraged long with a liquidation price near $X, buying **YES** pays out when your position is in trouble: once the touch is confirmed, the market settles at expiry and each YES share redeems for 1 mUSDC. If the price never touches $X, you lose only the premium you paid. **Your maximum cost is known up front.**

Tripwire does **not** prevent liquidation. It pays you when liquidation-level prices happen.

## How it works

1. **Enter your position:** asset, side, entry, leverage. Tripwire shows your liquidation price and what you'd lose.
2. **Pick a cover market:** the nearest shared barrier (for example SOL −10%, expiring 16:00 UTC tomorrow). Markets are daily.
3. **Buy cover in one tap:** the calculator shows your outcome both ways, *liquidated and covered* or *safe and premium spent*.
4. **Settled by Pyth:** if Pyth's price touches the barrier before expiry, the market is marked *touched* (no more cover is sold) and resolves **YES** at expiry; then you redeem. Every resolution publishes its evidence, and an independent exchange feed cross-checks it.

## What's inside

| | |
|---|---|
| **Cover markets** | Shared barrier ladders per asset on [PREDICT's pm-AMM](https://predict-pm-amm.dev). Liquidity pools in a few markets instead of one market per user. |
| **Payout calculator** | Size cover against your real loss. Both outcomes are shown before you sign. |
| **Fair-price check** | A barrier-touch model price next to the pool price, so you can see whether cover is cheap or expensive. |
| **Crash Odds board** | The ladder prices read as the market's odds of a 5%, 10% or 15% drop. Free signal for every trader. |
| **Resolution evidence** | Price, confidence, publish time and source for every resolved market. Bad prints are refused, not settled. |
| **LP view** | Cover sellers see their premium earned and their risk. |

## Try it in 60 seconds

<!-- Filled in once deployed: burner wallet, faucet, buy cover, view evidence. -->

## How a market resolves

See [docs/RESOLUTION.md](docs/RESOLUTION.md) for the exact rule.

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Limitations

<!-- Honest list, written at submission: devnet liquidity seeded by us, keeper is a trusted resolver, model assumptions. -->

## Built before vs during the hackathon

The hackathon opened on 1 Dec 2026. Some of this repo was written before then, and only work built during the hackathon is meant to be judged, so here is the line.

**Before 1 Dec** (everything on the [`pre-hackathon`](../../tree/pre-hackathon) branch, commit `00121b3`):

- `packages/core`: barrier-touch pricing, ladder, cover planning and resolution rules, with tests
- `apps/sampler`: the Pyth reader on Cloudflare Workers, including two fixes found in pre-launch testing (Receiver owner check, shard fallback)
- `apps/keeper`: ladder creation, resolution and LP seed reclaim
- `supabase/`: the schema, the CI and deploy workflows, and the docs

It was committed in one batch when the hackathon opened, so the commit dates don't show when it was written.

**During the hackathon:** every commit after `00121b3`. That covers the web app, the live markets and their resolutions, the stats and evidence pages, and everything else listed in the submission.

## License

MIT
