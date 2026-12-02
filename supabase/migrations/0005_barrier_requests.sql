-- Barriers users ask for. The keeper lists the most-requested ones in the next
-- daily ladder and records what it did (listed, merged into an existing rung,
-- or skipped), so requests are visible demand, not a black box.
create table if not exists barrier_requests (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  asset text not null default 'SOL' check (asset = 'SOL'),
  direction text not null check (direction in ('down', 'up')),
  barrier numeric not null check (barrier > 0 and barrier < 100000),
  spot numeric not null check (spot > 0),
  wallet text check (wallet is null or length(wallet) between 32 and 44),
  status text not null default 'pending' check (status in ('pending', 'listed', 'merged', 'skipped')),
  market_pda text,
  note text,
  -- A request must point the right way from spot and stay within 30% of it.
  check ((direction = 'down' and barrier < spot) or (direction = 'up' and barrier > spot)),
  check (abs(barrier / spot - 1) <= 0.30)
);
create index if not exists barrier_requests_pending on barrier_requests (status, created_at);
alter table barrier_requests enable row level security;
create policy "public read barrier requests" on barrier_requests for select using (true);
-- Anyone may add a pending request; only the keeper (service role) changes status.
create policy "public add barrier requests" on barrier_requests for insert
  with check (status = 'pending' and market_pda is null and note is null);
