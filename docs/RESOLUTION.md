# Resolution rule

Every cover market resolves by this rule. The rule is fixed when the market is created and written into its metadata.

## Market definition

- **Asset:** a Pyth price feed (SOL/USD, ETH/USD, BTC/USD).
- **Barrier `B`:** set at creation as a percentage below (or above, for short cover) the Pyth reference price at open.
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
- If the cross-check candle low touched `B` (within a configured tolerance) but no Pyth sample did, or data has a gap longer than the configured limit, the market is **HELD**, not resolved, and flagged on the evidence page.

## Timing

pm-AMM markets can only be resolved by their creator after `endTs`. So a touch on Tuesday morning pays at Tuesday's 16:00 UTC settlement, not instantly. As soon as the keeper sees a touching sample (it checks every 10 minutes) the market is marked **touched** and the app stops selling cover on it. The market itself stays tradable on-chain until expiry, so anyone trading it directly can still buy YES that has effectively already won; liquidity providers bear that cost. Daily expiries keep the exposure short.

## Known limit

Samples are one per minute, so a touch that lives entirely between two samples can be missed. The cross-check exists to catch exactly that case and hold the market.
- Every resolution stores: the touching print (or the window minimum), its confidence, publish time, source, and the resolve transaction signature.

## Trust model

On pm-AMM the market creator is the resolution authority. Tripwire's keeper is therefore a **trusted resolver**. The evidence page exists so anyone can check every decision it made.
