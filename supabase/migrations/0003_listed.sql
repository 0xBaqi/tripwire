-- Markets hidden from the app's ladder (still resolved and reclaimed by the
-- keeper). Used for the duplicate downside ladder created on 1 Dec, when a
-- rerun rounded barriers from a moved price.
alter table markets add column if not exists listed boolean not null default true;
update markets set listed = false where name in ('TW:SOL<=69.42:2026-12-02T16:00Z','TW:SOL<=65.77:2026-12-02T16:00Z','TW:SOL<=62.11:2026-12-02T16:00Z');
-- Founder's phone play wallet (bought right after the Jupiter mainnet signing error, 1 Dec).
update trades set internal = true where trader = '5gyTFJ79tzSqcRwvigh31jaDSEu1uv3YDie5JPDimLgE';
