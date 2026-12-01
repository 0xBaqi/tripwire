-- Tripwire schema. Public read, writes only via service role (sampler, keeper).

create table if not exists price_samples (
  asset        text        not null check (asset in ('SOL','ETH','BTC')),
  ts           bigint      not null,            -- Pyth publish time, unix seconds
  price        double precision not null,
  conf         double precision not null,
  posted_slot  bigint      not null,
  account      text        not null,            -- Pyth price feed account read
  sampled_at   timestamptz not null default now(),
  primary key (asset, ts)
);

create table if not exists markets (
  market_pda       text primary key,
  name             text not null,
  asset            text not null check (asset in ('SOL','ETH','BTC')),
  barrier          double precision not null,
  direction        text not null check (direction in ('down','up')),
  open_ts          bigint not null,
  end_ts           bigint not null,
  reference_price  double precision not null,
  sigma            double precision not null,   -- vol used to seed the opening price
  initial_price_bps int not null,
  create_sig       text not null,
  status           text not null default 'open' check (status in ('open','touched','held','resolved_yes','resolved_no')),
  touch_price      double precision,
  touch_ts         bigint,
  evidence         jsonb,                       -- full resolution record
  resolve_sig      text,
  resolved_at      timestamptz,
  created_at       timestamptz not null default now()
);

create index if not exists markets_end_ts on markets (end_ts);
create index if not exists markets_status on markets (status);

alter table price_samples enable row level security;
alter table markets       enable row level security;
create policy "public read samples" on price_samples for select using (true);
create policy "public read markets" on markets       for select using (true);
