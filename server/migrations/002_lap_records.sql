-- A player's best Time Trial lap per track, car and ruleset (docs/DATABASE.md, section 3.2).
create table lap_records (
  id          bigint generated always as identity primary key,
  player_id   uuid not null references players (id) on delete cascade,
  track_id    text not null,
  ruleset     int  not null,                   -- raised in src/tracks/rules.js when a track or the physics change lap times
  car_id      text not null,
  car_class   text not null check (car_class in ('Rookie', 'Amateur', 'Pro')),
  lap_ms      int  not null check (lap_ms > 0),
  ghost       jsonb,                           -- { s, color, accent }: the lap as src/core/ghost.js records it
  hidden      boolean not null default false,  -- moderation: off the boards, but kept
  app_version text,
  set_at      timestamptz not null default now(),
  unique (player_id, track_id, ruleset, car_id)
);
create index lap_records_board on lap_records (track_id, ruleset, lap_ms) where not hidden;
