-- Oil drops and the garage (docs/DATABASE.md, section 3.5).

-- The balance. Only the server changes it, and every change is a row in drop_events.
alter table players add column drops int not null default 0 check (drops >= 0);

-- Every drop earned (+) or spent (-). `ref` says what it was for; (player, reason, ref) is unique, so the same reward
-- cannot be paid twice and the same part cannot be bought twice.
--   welcome  ''                       the start balance of a profile
--   match    match id                 a multiplayer race (written by the relay)
--   pb       track:yyyy-mm-dd         a better lap on a track's board, once a track a day
--   top10    track:ruleset            first time in a track's top 10
--   record   track:ruleset            first time first on a track
--   single   claim id                 a single-player race, reported by the game
--   buy      car:slot:part            a part, a power or a paint shop, bought for one car
--   admin    free text                given or taken by hand (docs/DATABASE.md, Moderation)
create table drop_events (
  id         bigint generated always as identity primary key,
  player_id  uuid not null references players (id) on delete cascade,
  amount     int  not null,
  reason     text not null,
  ref        text not null,
  created_at timestamptz not null default now(),
  unique (player_id, reason, ref)
);
create index drop_events_day on drop_events (player_id, reason, created_at);

-- What a player bought for each car, and what is fitted (src/cars/tuning.js: cleanOwned, cleanBuild).
create table garage (
  player_id  uuid not null references players (id) on delete cascade,
  car_id     text not null,
  owned      jsonb not null default '{}',
  build      jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (player_id, car_id)
);

-- Profiles made before drops existed get the same start balance as a new one.
insert into drop_events (player_id, amount, reason, ref) select id, 150, 'welcome', '' from players;
update players set drops = 150;
