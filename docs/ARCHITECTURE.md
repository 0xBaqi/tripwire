# Architecture

```
               ┌──────────────────────────┐
  trader ────▶ │  apps/web  (Next.js)     │ ──▶ pm-AMM program (devnet)
               │  Cover · Crash Odds ·    │      via @pm-amm/sdk
               │  Evidence · LP           │
               └──────────┬───────────────┘
                          │ reads
                          ▼
               ┌──────────────────────────┐
               │  Supabase                │  markets, price samples,
               │                          │  resolution evidence
               └──────▲───────────▲───────┘
                      │           │
   every minute       │           │  scheduled
┌─────────────────────┴──┐   ┌────┴─────────────────────┐
│ apps/sampler           │   │ apps/keeper              │
│ Cloudflare Worker cron │   │ GitHub Actions           │
│ reads Pyth on-chain    │   │ creates ladders, resolves│
│ price (mainnet RPC)    │   │ markets with evidence    │
└────────────────────────┘   └──────────────────────────┘
```

## Packages

| Path | Role |
|---|---|
| `packages/core` | Pure TypeScript, fully tested: ladder config, liquidation price, payout calculator, barrier-touch fair price, resolution rule. No network. |
| `apps/web` | Next.js on Vercel. Wallet adapter and burner wallet. |
| `apps/sampler` | Cloudflare Worker, per-minute cron. Light work only (free plan CPU limit). |
| `apps/keeper` | Node scripts run by GitHub Actions. All transaction signing happens here. |

## Decisions

- **No custom on-chain program.** The pm-AMM program and SDK already provide markets, trading and resolution.
- **Devnet only.** The pm-AMM program also runs on mainnet with real USDC; Tripwire never signs against mainnet.
- **Sampler and signer are split** so the per-minute job stays within free-tier limits and signing keys live in one place.
- **Mainnet Pyth, read-only,** through OrbitFlare RPC, because devnet price feeds can go quiet for long periods. No Pyth API key is used anywhere.
- **Cross-check, not a second oracle.** A public exchange candle feed can hold a market, never settle one.
