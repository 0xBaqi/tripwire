<p align="center">
  <img src="apps/web/src/app/apple-icon.png" width="88" alt="Tripwire logo" />
</p>

<h1 align="center">Tripwire</h1>

<p align="center"><b>Liquidation cover for Solana perps.</b><br/>
Set a tripwire at your liquidation price. If SOL touches it before expiry, your cover pays out.</p>

<p align="center">
  <a href="https://tripwire.baronal.xyz"><b>Live app</b></a> ·
  <a href="https://youtu.be/cMLhSR9yMzE"><b>Demo video (2:16, narrated)</b></a> ·
  <a href="https://tripwire.baronal.xyz/stats">Stats</a> ·
  <a href="https://tripwire.baronal.xyz/evidence">Resolution evidence</a> ·
  <a href="docs/ARCHITECTURE.md">Architecture</a> ·
  <a href="docs/RESOLUTION.md">Resolution rule</a>
</p>

<p align="center">
  Built on <a href="https://predict-pm-amm.dev">PREDICT's pm-AMM</a> · settled by <a href="https://pyth.network">Pyth</a> · on Solana<br/>
  <sub>Solana Foundation <i>Perps and Prediction Markets</i> hackathon, December 2026 · pm-AMM by PREDICT bounty</sub>
</p>

> **Devnet, test money.** Every market trades mock USDC on Solana devnet, and opening the app gives you a funded play wallet. pm-AMM runs the same program on mainnet with real USDC; Tripwire's network is a single setting (see [Mainnet-ready](#mainnet-ready)).

<p align="center">
  <img src="docs/img/demo.gif" width="860" alt="Demo: an 8x SOL long liquidates at $64.81; Tripwire picks the $65.56 barrier and covers $25 for $0.52" />
</p>

<p align="center"><sub>An 8× SOL long with $25 at risk liquidates at $64.81. Tripwire picks the $65.56 barrier just above it, prices the cover at $0.52, and buys it in one tap. Real devnet transaction, unedited recording.</sub></p>

---

## The problem

On perps, one wick can wipe out your collateral in seconds, and there is no simple way to hedge that one risk:

- **Stop-losses** fill late in a wick, or not at all.
- **Lower leverage** gives up the trade you actually wanted.
- **Options** on SOL are thin on-chain, priced for professionals, and don't map to "my liquidation price".

A trader's real question is simple: *"If SOL dumps to my liquidation price before tomorrow, I want to get paid."* Nothing on Solana sells that.

## What Tripwire does

Tripwire turns a prediction market into insurance. Every cover market asks one question:

> **Will SOL touch $65.56 before 16:00 UTC tomorrow?**

If you hold a SOL long that liquidates near $65.56, buying **YES** pays you exactly when your position is in trouble. Each YES share redeems for $1 once the touch is confirmed at settlement. If SOL never touches the barrier, you lose only the premium you paid. **Your worst case is known before you sign.**

| You enter | Tripwire shows |
|---|---|
| Long or short, entry, leverage, collateral (or **import a live Phoenix position**) | Your liquidation price, the barrier that triggers before it, the premium, and your net result both ways: *touched and liquidated* vs *never touched* |

Already trade on [Phoenix](https://phoenix.trade)? Paste your wallet and Tripwire reads your live position and fills the ticket with Phoenix's own liquidation price.

Tripwire does **not** stop liquidation. It pays you when liquidation-level prices happen.

## Screenshots

| Desktop | Mobile |
|---|---|
| <img src="docs/img/desktop.png" alt="Cover screen on desktop: live Pyth chart with barriers and liquidation line, cover ticket" /> | <img src="docs/img/mobile.png" width="300" alt="Cover screen on mobile" /> |

| Cover ticket | Covered | Import from Phoenix |
|---|---|---|
| <img src="docs/img/ticket.png" alt="Cover ticket with premium, odds and both outcomes" /> | <img src="docs/img/covered.png" alt="Ticket after buying cover, with transaction and share links" /> | <img src="docs/img/phoenix-import.png" alt="A real Phoenix SOL short imported, with Phoenix's liquidation price and the pool capacity guard" /> |

| Your positions | Live stats | Resolution evidence |
|---|---|---|
| <img src="docs/img/positions.png" alt="Positions tab: cover held, payout, premium paid, status" /> | <img src="docs/img/stats.png" alt="Stats page: real demand (traders, cover paid for, paid back, fee) kept apart from the Dec 6 stress test" /> | <img src="docs/img/evidence.png" alt="Evidence page: rule, window, running extreme, samples checked, transactions" /> |

**Share card.** Every shared link previews today's live odds:

<img src="docs/img/odds-card.png" width="600" alt="Share card: SOL crash and pump odds for today's ladder" />

## Try it in 60 seconds

1. Open **[tripwire.baronal.xyz](https://tripwire.baronal.xyz)**. A play wallet is created in your browser and funded with 1,000 mUSDC from PREDICT's faucet, plus a little devnet SOL for fees from Tripwire's gas sponsor. Nothing to install.
2. Set **leverage** and **collateral**, or tap **Import my position from Phoenix** and paste any Solana wallet that trades Phoenix perps.
3. Tripwire picks the barrier that triggers before your liquidation. Choose a payout of **50%** or **100%** of your collateral, check both outcomes, and tap **Buy cover**.
4. Your cover shows under **Your positions**. If SOL touches the barrier, the market resolves YES at 16:00 UTC and a **Claim** button appears.
5. See every trade on **[/stats](https://tripwire.baronal.xyz/stats)** and every settlement decision on **[/evidence](https://tripwire.baronal.xyz/evidence)**.

Prefer your own wallet? **Connect wallet** works with Phantom, Solflare, Backpack and any wallet-standard wallet. Switch it to **devnet** first (Phantom: Settings → Developer Settings → Testnet Mode). A connected devnet wallet gets the same faucet and fee top-up.

## Settlement, proven on-chain

The full loop has run on devnet with real outcomes on both sides:

- **Dec 2:** all 9 markets resolved **NO** (SOL never reached a barrier).
- **Dec 3:** SOL fell to about $62.44. **SOL ≤ $68.78** and **SOL ≤ $65.16** resolved **YES** ([resolve](https://solscan.io/tx/8YsGEmE6P21pjM3bEERZUjAhz935d297KXkPqrm5Q4ozpf8mPdXwbazLCQAjnCB7Rke67oqQrRTrbGU4rmoZ7vN?cluster=devnet), [resolve](https://solscan.io/tx/5ihKi2MvZybAQutYUgaQ9ULpxdJuGNNc7QcDH3CDwvvqmtHxEwCE778r8DUwMBXxktCt85tdu9ZMmsxnsm78LzHz?cluster=devnet)); the other four resolved NO.
- **Payouts:** the keeper, which held YES from market making, claimed **$266.78** on $68.78 ([claim](https://solscan.io/tx/3bBTE7k8YbUmtUR2amL5Ki1N9gmpc19LnVv7eAvB2ynx3Ne18M2jinJzpQSqC38zsMyDKTLwYQVELz1MVXwM8xb8?cluster=devnet)) and **$305.61** on $65.16 ([claim](https://solscan.io/tx/2Qe65TjMLcYzZzQVtsoxAAWPU94AgfjkvhBp9pgjeW9e9ybbKXrM8y34GFTYhFa5cAr3bhookXQjNimc89A3uNCy?cluster=devnet)). Those are our own wallet, so they prove the claim path but not an outside payout.
- **Outside payout:** an outside trader bought 286.99 YES on $68.78 for $54.87 and claimed **$286.99** from his own wallet on Dec 4, with no help from the keeper ([claim](https://solscan.io/tx/5pFAgFxD4iT5aopay29EsjWqPD6KQ44K3T6MtPNmTtfQ4Zr93qDwtYtNabN15UaAL9pb9LpktrtUpCX84K8S9qck?cluster=devnet)). Net **+$232.12**.
- **Dec 4, close on touch:** SOL touched **$64.98** at 14:39 UTC. The keeper withdrew its liquidity ([withdraw](https://solscan.io/tx/628P5ShCo7SQ48nvkzFfg6xQH5t1QX1GgqvVV6yq1H3ETmYh496W79bYcAsU8F7PUxRkueHDDZRhZpdkoo7qZwhZ?cluster=devnet)), which closes the pool to new buys, redeemed its matched pairs ([redeem](https://solscan.io/tx/J5VCd6bCRVCG1Rmi1rD2zEE3dfoPNL2vnYSuyhPgLY93hBVpkMnXXEbd8P3TVBc4qbvgBCJxZCXU3BS9ScRmGZk?cluster=devnet)), and the market resolved YES at 16:00.
- **Dec 6, held then resolved by hand:** the Coinbase cross-check showed a $62.00 high at 12:42 UTC, inside the 0.1% tolerance of **SOL ≥ $62.06**, but no Pyth sample reached it (Pyth's high was $61.9986 across 1,428 samples). The keeper held the market instead of settling it. We reviewed it the next day and resolved it **NO** by Pyth, as the rule says, with the reason written into its evidence record ([resolve](https://solscan.io/tx/3fM3YsngHGiUWcdJ6rDCUZrs8xEH4FAZSAoHLFzTryqQ8H1onCgzuahc1UHLNQdjtK3ExrvzYZrbULM86WhAQSRk?cluster=devnet)). One of the stress testers held YES on it, so the manual call went against an outside wallet.

Every decision, with its Pyth print, samples checked and transactions, is on [/evidence](https://tripwire.baronal.xyz/evidence).

## Early users

Six outside wallets have traded so far, all on devnet with test money: four bought cover for themselves, and two ran the Dec 6 stress test. What they did shaped the build:

- **Cover that paid.** One trader bought 286.99 YES on SOL ≤ $68.78 for $54.87. SOL touched it at 05:30 UTC on Dec 3, and he claimed $286.99 himself. He also bought cover on SOL ≥ $79.64, which expired worthless, so his record has a real loss in it too.
- **Overpriced cover.** Another bought deep cover on SOL ≤ $58.14 twice. The second buy paid about 29¢ per $1 on a barrier the model put near 0%, because the keeper had run out of budget and the pool had drifted. That led to the keeper's auto top-up, the low-budget warning and the ladder's "overpriced" tag.
- **Cover sold too early.** A third bought 186.23 YES on SOL ≤ $64.98 and sold it 40 minutes later for about what he paid. SOL touched that barrier at 14:39 the same day and it resolved YES. Cover only pays if it's still held at expiry.
- **Pools pushed on purpose.** On Dec 6 two testers bought large size into thin pools to see what happens. One walked YES on SOL ≤ $51.27 from 8¢ to 64¢; another paid 95¢ for SOL ≥ $62.06 with SOL near $58.9, against a model price near 47%. The app flagged the pools as overpriced but didn't stop the buys. It also showed the keeper spending its rebalance budget in the wrong order: it went to pools a cent or two off the model before the ones 80¢ off. It now rebalances the worst-priced pools first.
- **Asked for a barrier the ladder didn't have.** On Dec 7 a new wallet requested cover at SOL ≤ $57 through the app, then bought $11.14 of YES on SOL ≤ $59 while it waited. The 16:10 UTC ladder listed a $57 market for it the same day. His $59 cover expired NO, so far this is a request and a small loss, not a payout.
- **What testers said.** Most said they understood the concept and that it works. Opening and closing a long or short was easy. Testers who don't trade perps found the app harder to find their way around, since it assumes you know what a liquidation price is. One tester liked that his payout landed straight in his balance when he claimed. Another suggested moving the navigation bar to the bottom of the screen on mobile.
- **"How does this make money?"** A tester asked it directly and argued that a 1% creator fee can't outweigh what the pools lose to smart traders. That question rewrote [How Tripwire makes money](#how-tripwire-makes-money) around the underwriting side, with the real numbers.

## Traction

Live numbers, indexed from the chain: **[tripwire.baronal.xyz/stats](https://tripwire.baronal.xyz/stats)**.

As of Dec 7: **40 markets resolved** (32 NO, 8 YES; one of them held and resolved by hand). **4 outside buyers** paid **$140.26** for cover in 6 buys and got back **$326.99**. Stress tests are counted separately: the Dec 6 test (2 wallets, 11 buys, $834.07) and a Dec 7 wallet that bought $703.86 far above the model and sold it the same minute. Our own wallets (keeper, gas sponsor, test and demo wallets) are listed in [`apps/keeper/src/index-trades.ts`](apps/keeper/src/index-trades.ts) and excluded from every number.

## Mainnet-ready

Going to mainnet needs no new code. pm-AMM's program ID is the same on mainnet, and Tripwire switches with one setting (`NEXT_PUBLIC_CLUSTER=mainnet` selects the mainnet RPC and real USDC mint). Every flow judges can try on devnet (ticket, Phoenix import, cover, close on touch, resolution with evidence, claim) runs unchanged. On mainnet the play wallet is refused by design, so only connected wallets trade.

What launch needs is capital and a premium policy, not more code: about 4,300 USDC of seed per daily ladder, pricing above the model (see [How Tripwire makes money](#how-tripwire-makes-money)), and an answer from PREDICT on early resolution so a touch can pay before 16:00 UTC.

## Features

| | |
|---|---|
| **Cover ticket** | Position in → liquidation price → recommended barrier → premium → both outcomes → one-tap buy. Exact quotes from pm-AMM's own math, 2% fee and slippage included. |
| **Live chart** | Pyth SOL/USD since the ladder opened, with every barrier, its odds and your liquidation price drawn on it. Tap a barrier to load it. |
| **Cover ladder** | Daily barriers at ±5%, ±10% and ±15% from the opening price. Crash barriers cover longs, pump barriers cover shorts. Shared markets, so liquidity pools in six places instead of one market per user. |
| **Fair-price check** | A barrier-touch model price beside the pool price, labelled *cheap*, *fair* or *expensive*, so you can see when cover is overpriced. |
| **Phoenix import** | Reads a wallet's live [Phoenix](https://phoenix.trade) perps positions (read-only) and fills the ticket with **Phoenix's own liquidation price**. |
| **Pool capacity guard** | Works out the largest payout a pool can price sensibly and offers it as *Max*. Never quotes a premium that would mostly pay for slippage. |
| **Touch lock** | The app stops selling cover the minute a Pyth sample touches a barrier, without waiting for the keeper. |
| **Two wallets** | A zero-install play wallet (PREDICT's burner kit) or your own wallet via wallet-standard. |
| **Positions and claims** | Cover held, payout, premium paid, status, and a claim button once a market pays out. |
| **Public stats** | Traders, cover bought, volume, fees and payouts, indexed from the chain. Tripwire's own wallets are excluded and the page says how many trades it left out. |
| **Resolution evidence** | For every market: the rule, the window, the touching print or the window's extreme, samples checked, and the create and resolve transactions. |
| **Live share card** | Each day's crash and pump odds as the link-preview image, plus "Share odds" and "Share my cover" posts. |

## How a market works

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Open: keeper creates ladder<br/>16:10 UTC, priced at the model
    Open --> Touched: Pyth sample at/beyond barrier<br/>(app stops selling cover;<br/>keeper withdraws the pool's liquidity)
    Open --> ResolvedNO: window ends untouched<br/>and Coinbase cross-check agrees
    Open --> Held: data gap or<br/>cross-check disagrees
    Touched --> ResolvedYES: after 16:00 UTC expiry
    Held --> ResolvedYES: reviewed
    Held --> ResolvedNO: reviewed
    ResolvedYES --> [*]: holders claim $1 per YES
    ResolvedNO --> [*]: keeper reclaims LP seed
```

1. **Create.** Every day at 16:10 UTC the keeper reads the latest Pyth price and 24 hours of realized volatility, then opens six pm-AMM markets expiring 16:00 UTC the next day. Each pool **opens at the model's fair price**, not 50%, and the nearest barriers get the deepest seed (1,000 / 750 / 400 mUSDC).
2. **Watch.** The sampler reads Pyth's on-chain SOL/USD price every minute. The keeper checks every 10 minutes, and the sampler starts it at once when a sample crosses a live barrier. It marks touched markets and **closes them**: it withdraws its liquidity, so the pool can't sell YES that has already won to anyone. The app checks every sample and locks buying immediately.
3. **Settle.** Two minutes after expiry the keeper resolves each market from the samples, cross-checked against Coinbase 1-minute candles. A cross-check can **hold** a market for review but can never settle one. The full decision is published on [/evidence](https://tripwire.baronal.xyz/evidence).
4. **Pay.** YES holders claim $1 per share. The keeper reclaims the remaining LP seed, which funds the next day's ladder.

Full rule: [docs/RESOLUTION.md](docs/RESOLUTION.md).

## Pricing

The *model* price of each barrier is the probability that SOL's running minimum (or maximum) reaches it before expiry. It assumes log-normal price moves with volatility σ from the last 24 hours of Pyth samples (reflection principle, closed form). A Broadie–Glasserman continuity correction accounts for the market settling on one-minute samples, not a continuous price. Implemented and tested in [`packages/core/src/barrier.ts`](packages/core/src/barrier.ts).

The *market* price is whatever pm-AMM's pool says, and that is what you pay. Tripwire shows both. Pool prices only move when someone trades, so without help they drift: one buy can leave a rung at 31% against a 0% model, and a move in SOL can leave another at 1% against 25%. **The keeper is the market maker.** Every 10 minutes it trades any live, untouched pool that leaves the fair band (3¢ and 15%) back toward the model, capped at 150 mUSDC per pool and 300 per run, through the same public swap anyone can use. Its trades show as *keeper* in the app and are excluded from traction numbers. Planner: [`packages/core/src/rebalance.ts`](packages/core/src/rebalance.ts); task: [`apps/keeper/src/rebalance.ts`](apps/keeper/src/rebalance.ts).

## Architecture

```mermaid
flowchart LR
    subgraph User
      T([Trader])
    end
    subgraph Web["apps/web · Next.js on Vercel"]
      UI[Cover · Stats · Evidence]
      GAS["/api/gas<br/>devnet fee top-up"]
      IMP["/api/import/phoenix"]
      OG["/opengraph-image<br/>live odds card"]
    end
    subgraph Chain["Solana"]
      PM[(pm-AMM program<br/>devnet)]
      PY[(Pyth price accounts<br/>mainnet, read-only)]
    end
    subgraph Jobs
      S[apps/sampler<br/>Cloudflare Worker<br/>every minute]
      K[apps/keeper<br/>GitHub Actions<br/>every 10 min + daily]
    end
    DB[(Supabase<br/>markets · price_samples<br/>trades · trade_stats)]
    PX[Phoenix perps API]
    CB[Coinbase candles<br/>cross-check]

    T --> UI
    UI -- buy / claim --> PM
    UI -- reads --> DB
    UI --> IMP --> PX
    UI --> GAS
    S -- reads --> PY
    S -- writes samples --> DB
    K -- create · resolve · reclaim --> PM
    K -- samples in, evidence and trades out --> DB
    K -- cross-check --> CB
    OG -- reads --> DB
    OG -- reads --> PM
```

| Part | What it does |
|---|---|
| [`packages/core`](packages/core) | Pure TypeScript, no network, 55 tests: liquidation price, barrier-touch pricing, ladder construction, cover planning, market making, and the resolution rule including window boundaries and messy data. |
| [`apps/web`](apps/web) | Next.js on Vercel. Play wallet (PREDICT's burner kit) and wallet-standard wallets; exact pm-AMM quotes; Phoenix import; gas top-up; live share card. |
| [`apps/sampler`](apps/sampler) | Cloudflare Worker cron. Reads Pyth Push Oracle accounts on mainnet (checks they're owned by the Pyth Receiver, reads two shards, keeps the newest verified update) and stores one sample per asset per minute. |
| [`apps/keeper`](apps/keeper) | Node scripts on GitHub Actions. The only place that signs: ladder creation, touch marking, resolution with evidence, LP seed reclaim, trade indexing. Refuses to run unless the RPC's genesis hash is devnet's. |
| [`supabase/`](supabase) | Schema and migrations. Public read-only access for the app; writes only from the sampler and keeper. |

More, including the design decisions: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Why Solana

- **The price is already on-chain.** Pyth publishes SOL/USD to Solana accounts that anyone can read and verify. Settlement needs no API key and no off-chain oracle Tripwire controls.
- **The perps are on Solana.** Phoenix, Jupiter and Drift positions live on the same chain as the cover, so Tripwire can read a trader's real position and real liquidation price.
- **Cheap enough to insure small positions.** A $0.52 premium only makes sense when the transaction costs a fraction of a cent.
- **pm-AMM** gives binary markets with a pool built for prediction-market prices, and it's the same program on devnet and mainnet.

## How Tripwire makes money

On mainnet Tripwire plays two roles, and they earn very differently. (On devnet every trade uses test money, so nothing here is revenue yet.)

- **Market creator: 1% of volume.** pm-AMM charges 2% on the USDC side of every swap, half to PREDICT's DAO and half to the market's creator. Tripwire's keeper creates every market, so it earns 1% of all cover bought or sold, in USDC, whoever wins.
- **Underwriter: the premium.** The keeper is also the only liquidity provider, and the LP gets none of that fee. Its only income is the gap between what cover sells for and what it pays out. Priced exactly at the model, that gap is zero on average, and negative against traders who know more than the model.

So the fee is a floor, not the business. An early tester said it plainly (see [Early users](#early-users)): 1% can't cover what the pools lose to smart traders. He's right. Through Dec 5, outside traders paid **$129.13** for cover and got back **$326.99** (one payout and one sale), net **+$197.86**, while Tripwire's creator share of their fees was **$1.70**. Seven trades prove nothing statistically, but they show the shape: one paid claim is worth about a hundred trades' worth of fees.

On Dec 6 two testers deliberately pushed pools far past the model to stress the app: 11 buys, **$834.07**, paying up to 64¢ on a barrier the model priced near 6% and 95¢ on one it priced near 47%. That added **$8.34** to Tripwire's creator share and hands the keeper the other side of those trades. It's on [/stats](https://tripwire.baronal.xyz/stats) like any outside trade, but it's a stress test, not demand, so it's kept out of the numbers above.

The plan for making the underwriting side pay:

- **Charge a premium over the model.** Insurers load their premiums, and option sellers earn the gap between implied and realized volatility. Tripwire prices from realized volatility with no load, which gives that edge away. In a pool, a higher YES price means a cheaper NO, and anyone can buy NO. But NO buyers pay the 2% fee too, so the keeper can hold YES above the model by about that fee before NO becomes a free trade: around 1.5¢ on a 20¢ cover, and far more on distant barriers, where NO costs nearly $1.
- **Close the free options.** Three gaps let a fast trader buy cover worth more than its price. A touched pool before the keeper closes it: the sampler now starts the close on the minute it sees the touch (shipped Dec 5). A pool priced up to 10 minutes ago while SOL runs at the barrier: reprice on price moves, not on a clock. Rungs left unrebalanced when the keeper runs out of budget (Dec 3): the auto top-up covers part of this. One fix we're deliberately not making is pulling liquidity as SOL nears a barrier. It would protect the pools, but it takes cover away exactly when a trader is closest to liquidation, which defeats the product. The markup has to carry that risk instead.
- **Bound the loss.** The keeper can lose at most what it seeds plus its rebalancing budget: 1,000 / 750 / 400 mUSDC per rung, about 4,300 mUSDC for the standard six-rung ladder. That's the capital at risk per day, and it's known in advance.
- **Outside capital, not ours.** On mainnet the daily seed (about 4,300 USDC) shouldn't come from Tripwire's wallet. Depositors put USDC into a cover vault, the keeper seeds each ladder from it, and depositors earn the premiums, like an options-selling vault. Tripwire takes a management or performance fee. Depositors are selling crash insurance and getting paid for it.
- **Sell to hedgers, not to bettors.** Phoenix import already proves a trader holds a position. Capping cover at what that position would lose turns Tripwire into insurance for hedgers instead of a cheap bet for anyone who thinks they know where SOL is going, and hedgers can be priced more generously.
- **The venue as underwriter.** A perps venue earns liquidation fees in exactly the moments cover pays out, so it is naturally hedged where Tripwire isn't. The long-term business is a "cover your liquidation" option at the venue's checkout, with the venue or its insurance fund taking the other side and Tripwire earning the creator fee plus a share. That solves distribution and capital together.

Whether loaded premiums beat informed flow at scale is the open question. Devnet can't answer it; real traders and real money will.

## Known limits

Stated plainly, because they matter:

- **Pays at expiry, not at the touch.** pm-AMM markets resolve only after they end, so a morning touch pays at 16:00 UTC.
- **A touched pool stays open briefly.** pm-AMM can't halt trading or resolve before expiry, so a touched pool would stay tradable on-chain until 16:00 UTC, and anyone calling the program directly could buy YES that has already won. The keeper closes it on its next pass by withdrawing all its liquidity (it is the only LP), after which the program rejects every buy with `InsufficientLiquidity`; this was verified against live devnet pools by simulation. Withdrawing gives the keeper its exact share of the reserves, so closing costs nothing. Since Dec 5 the 1-minute sampler starts the keeper as soon as a sample crosses a live barrier, so the gap is how long GitHub Actions takes to start the run, usually a minute or two (not yet measured on a live touch). Before that it was up to 10 minutes; the Dec 4 close above ran on the old schedule. A trading halt or early resolution in pm-AMM would close it fully.
- **Trusted resolver.** On pm-AMM the market creator resolves. Tripwire's keeper does, and every decision is published with its evidence.
- **One-minute samples.** A wick that lives between two samples can be missed. The Coinbase cross-check catches that case and holds the market instead of settling it.
- **Pool depth caps cover size.** Seeds are 400 to 1,000 mUSDC per barrier. On live pools that prices $200 of cover at about 27¢ per $1 on a 22¢ pool (-5%) and 3–4¢ on a 1¢ pool (-10%); much past $500, slippage dominates. The capacity guard says so instead of quoting it.
- **Liquidation price is estimated** (isolated margin, 1% maintenance) unless you import a Phoenix position, which uses Phoenix's own number.
- **SOL only**, one daily expiry. ETH and BTC were cut to keep liquidity concentrated.
- **The keeper is the only market maker.** It pulls pools back toward the model every 10 minutes, within caps, and tops itself up from the devnet faucet. When the model is wrong it loses money, and on Dec 3 it ran out of trading budget for about seven hours: pools drifted far from the model and one outside buyer paid around 29¢ per $1 on a barrier the model put near 0%. The auto top-up and a low-budget warning came out of that. The ladder now tags any rung that's overpriced or too thin for your size.
- **Web security trade-offs.** CSP, X-Frame-Options, Referrer-Policy, nosniff and Permissions-Policy are set. The CSP still allows inline scripts, because Next.js inlines its bootstrap scripts and a nonce-based policy would make every page server-rendered. It also allows any https/wss host for connections, because the RPC URL is configurable and web3.js confirms transactions over a websocket to it. `Access-Control-Allow-Origin: *` comes from Vercel's static hosting and exposes nothing: the site has no cookies or logins. The play wallet's key lives in browser storage, which is acceptable only because it holds devnet test money.

## Run it locally

```bash
pnpm install
pnpm test            # 26 core tests
pnpm typecheck

# web app (reads the live devnet markets; works with no env vars)
cd apps/web && pnpm dev

# keeper tasks (devnet; need Supabase service key and a keypair, see .env.example)
cd apps/keeper && pnpm resolve        # mark and close touches, resolve, reclaim seed
cd apps/keeper && pnpm create-ladder  # today's ladder
cd apps/keeper && pnpm index-trades   # trades into Supabase for /stats
```

Deployments: `apps/web` on Vercel from `main`; `apps/sampler` via the *Deploy sampler* workflow; the keeper on the *Keeper* workflow (every 10 minutes, plus daily ladder runs at 16:10 UTC and fill runs at 17:15–20:15 UTC).

## Built before vs during the hackathon

The hackathon opened on 1 Dec 2026. Some of this repo was written before then, and only work built during the hackathon is meant to be judged, so here is the line.

**Before 1 Dec** (everything on the [`pre-hackathon`](../../tree/pre-hackathon) branch, commit `00121b3`):

- `packages/core`: barrier-touch pricing, ladder, cover planning and resolution rules, with tests
- `apps/sampler`: the Pyth reader on Cloudflare Workers, including two fixes found in pre-launch testing (Receiver owner check, shard fallback)
- `apps/keeper`: ladder creation, resolution and LP seed reclaim
- `supabase/`: the schema, the CI and deploy workflows, and the docs

It was committed in one batch when the hackathon opened, so the commit dates don't show when it was written.

**During the hackathon** (every commit after `00121b3`):

- The whole web app: cover ticket, live chart, ladder, long and short cover, positions and claims, play wallet and wallet-standard wallets, gas top-up
- Phoenix position import and the pool capacity guard
- The live markets on devnet, their daily ladders and resolutions
- Trade indexer, `/stats` and `/evidence`
- Live share card and share links
- Keeper changes: upside ladder, demand-weighted seeds, per-rung duplicate protection, faucet top-up, fill runs, resolve-before-create ordering

## Credits

- [PREDICT](https://predict-pm-amm.dev): the pm-AMM program, SDK, burner-wallet kit and exact-quote helpers (adapted in `apps/web/src/lib/pm`)
- [Pyth](https://pyth.network): on-chain SOL/USD
- [Phoenix](https://phoenix.trade): public perps API used for position import
- Layout inspired by Kalshi's short-duration crypto markets, Polymarket's market page and Nexus Mutual's buy-cover flow

Built by [@0xBaqi](https://x.com/0xBaqi) under Baronal Labs.

## License

MIT
