-- Multiplayer match history (docs/DATABASE.md, section 3.3). The relay writes a match when the host reports the
-- result of a race; the browser cannot add one.
create table matches (
  id         bigint generated always as identity primary key,
  room_code  text not null,
  track_id   text not null,
  laps       int  not null,
  difficulty int  not null,
  host_id    uuid references players (id) on delete set null,
  started_at timestamptz not null,
  ended_at   timestamptz not null default now()
);

-- Every car of that race, bots included, so the history can show the full standings.
create table match_entries (
  match_id    bigint not null references matches (id) on delete cascade,
  position    int  not null,                   -- finishing position, from 1
  player_id   uuid references players (id) on delete set null,  -- null: a bot, or a human without a profile
  name        text not null,                   -- as shown in that race
  is_bot      boolean not null,
  car_id      text not null,
  finished    boolean not null,
  estimated   boolean not null default false,  -- the race ended before this car crossed the line
  finish_ms   int,
  best_lap_ms int,
  laps_done   int  not null,
  primary key (match_id, position)
);
create index match_entries_player on match_entries (player_id, match_id desc) where player_id is not null;
