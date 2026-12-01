-- One row per keeper dispatch from the sampler Worker (status 204 = started).
-- Worker logs aren't visible outside Cloudflare's dashboard, so failures land here.
create table if not exists keeper_dispatches (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  task text not null,
  status int not null,
  detail text
);
alter table keeper_dispatches enable row level security;
