# Resolution rule

Every cover market resolves by this rule. The rule is fixed when the market is created and written into its metadata.

## Market definition

- **Asset:** a Pyth price feed. Live markets are SOL/USD; ETH/USD and BTC/USD are sampled and supported by the rule.
- **Barrier `B`:** set at creation as ±5%, ±10% or ±15% from the Pyth reference price at open. Below covers longs, above covers shorts.
- **Window:** from market open to `endTs`. Ladders are daily and expire at 16:00 UTC.
- **Name format (≤ 64 bytes, pm-AMM limit):** `TW:SOL<=142.50:2026-12-05T16:00Z`

## Outcome

- **YES** if any Pyth price sample inside the window is at or below `B` (at or above for short cover).
- **NO** if the window ends and no qualifying sample touched `B`, and the cross-check agrees.

## Evidence sources

1. **Settlement source: Tripwire sampler.** Per-minute reads of Pyth's on-chain price account (mainnet, read-only), stored with slot, publish time and confidence. No paid API key is needed.
2. **Cross-check only: Coinbase Exchange public 1-minute candles** (no key), fetched at resolution. It never settles a market; it can only stop one from resolving.

## Safety rules

- A sample is ignored if its confidence interval is wider than the configured limit (bad-print guard).
- Only cross-check candles wholly inside the window count. A candle covers one minute from its open time, so one that opens before market open or ends after `endTs` holds prices from outside the contract and is ignored; the partial first minute is left to the Pyth samples. (Clarified 4 Dec 2026: earlier code also read the candle before open and the one starting at `endTs`, which could only hold a market, never settle it.)
- If the cross-check candle low touched `B` (within a configured tolerance) but no Pyth sample did, or data has a gap longer than the configured limit, the market is **HELD**, not resolved, and flagged on the evidence page.

## Timing

pm-AMM markets can only be resolved by their creator after `endTs`. So a touch on Tuesday morning pays at Tuesday's 16:00 UTC settlement, not instantly. The app stops selling cover on a market the minute a sample touches its barrier. The sampler sees the same sample and starts the keeper at once instead of waiting for its 10-minute run; the keeper re-checks the touch with its own rules and marks the market **touched**. pm-AMM keeps the market tradable on-chain until expiry, so in that same run the keeper **closes** it: it withdraws all its liquidity (it is the only LP), and from then on the program rejects buys with `InsufficientLiquidity`. Withdrawing pays the keeper its share of the reserves, so closing changes nobody's payout; YES holders still claim $1 per share after resolution. The remaining exposure is the time between the touch and that run finishing, usually a minute or two, mostly GitHub Actions queue time. If the early start fails, the regular 10-minute run closes it.

Closing is not a lock. `deposit_liquidity` takes any signer, so someone could add liquidity to a closed pool. That doesn't put the keeper's funds at risk, since they're already out. A depositor who then buys YES is buying from their own liquidity and gets back what they paid, minus the 2% fee. The only person exposed is a third party who adds liquidity to a touched pool, or another LP who was already in the pool when the touch happened; the keeper warns in its log in that case. We haven't tested whether the program accepts a deposit into a fully withdrawn pool.

## Evidence record

Every resolution stores the touching print (or the window's extreme), its confidence and publish time, the number of samples and cross-check candles examined, the config used, and the resolve transaction signature. Anyone can read it on [/evidence](https://tripwire.baronal.xyz/evidence) or in the `markets.evidence` column.

## Known limit

Samples are one per minute, so a touch that lives entirely between two samples can be missed. The cross-check exists to catch exactly that case and hold the market.

## Trust model

On pm-AMM the market creator is the resolution authority. Tripwire's keeper is therefore a **trusted resolver**. The evidence page exists so anyone can check every decision it made.
