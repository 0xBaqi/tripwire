-- Every pm-AMM trade and claim on Tripwire markets, indexed from the chain
-- by the keeper. `internal` marks Tripwire's own wallets (keeper, gas
-- sponsor, test wallets) so public stats never count our own activity.

create table if not exists trades (
  signature   text primary key,
  market_pda  text not null references markets (market_pda),
  kind        text not null check (kind in ('buy','sell','claim')),
  side        text check (side in ('yes','no')),
  trader      text not null,
  usdc        double precision not null,   -- USDC paid (buy) or received (sell, claim)
  shares      double precision not null,   -- YES/NO tokens bought, sold or redeemed
  fee         double precision not null default 0, -- 2% swap fee, DAO + creator halves
  ts          bigint not null,             -- block time, unix seconds
  slot        bigint not null,
  internal    boolean not null default false,
  indexed_at  timestamptz not null default now()
);

create index if not exists trades_market on trades (market_pda);
create index if not exists trades_ts on trades (ts);

alter table trades enable row level security;
create policy "public read trades" on trades for select using (true);

-- Public stats exclude internal wallets.
create or replace view trade_stats with (security_invoker = true) as
select
  count(distinct trader)                                   as traders,
  count(*) filter (where kind = 'buy')                     as cover_buys,
  count(*) filter (where kind in ('buy','sell'))           as trades,
  coalesce(sum(usdc) filter (where kind in ('buy','sell')), 0) as volume_usdc,
  coalesce(sum(fee), 0)                                    as fees_usdc,
  coalesce(sum(usdc) filter (where kind = 'claim'), 0)     as paid_out_usdc,
  max(ts)                                                  as last_trade_ts
from trades
where not internal;
