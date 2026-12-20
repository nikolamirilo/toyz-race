-- The career: XP and level, cosmetics, car mastery, daily challenges, seasons, the weekly event and ranked
-- (docs/DATABASE.md, section 3.7; the rules are in src/online/career.js).

alter table players add column xp bigint not null default 0;
-- { look: { trail, flame, horn, frame, gold }, season: [cosmetic ids won in seasons] }
alter table players add column cosmetics jsonb not null default '{}';
alter table players add column streak int not null default 0;
alter table players add column streak_day date;

-- Every XP payment, once per (reason, ref), like drop_events.
create table xp_events (
  id         bigint generated always as identity primary key,
  player_id  uuid not null references players (id) on delete cascade,
  amount     int not null,
  reason     text not null,
  ref        text not null,
  created_at timestamptz not null default now(),
  unique (player_id, reason, ref)
);
create index xp_events_day on xp_events (player_id, reason, created_at);

-- XP driven in each car.
create table car_mastery (
  player_id uuid not null references players (id) on delete cascade,
  car_id    text not null,
  xp        int not null default 0,
  primary key (player_id, car_id)
);

-- One row per player and day: counters for the day's three challenges, and the ones done.
create table challenge_days (
  player_id uuid not null references players (id) on delete cascade,
  day       date not null,
  progress  jsonb not null default '{}',
  done      jsonb not null default '[]',
  primary key (player_id, day)
);

-- XP earned in each season (its tiers follow from it).
create table season_progress (
  player_id uuid not null references players (id) on delete cascade,
  season    int not null,
  xp        int not null default 0,
  primary key (player_id, season)
);

-- Ranked rating per season.
create table ranked (
  player_id  uuid not null references players (id) on delete cascade,
  season     int not null,
  rating     int not null,
  games      int not null default 0,
  peak       int not null,
  updated_at timestamptz not null default now(),
  primary key (player_id, season)
);
create index ranked_board on ranked (season, rating desc);

-- The weekly event: each counted result, and the board adds up a player's best five.
create table event_results (
  id         bigint generated always as identity primary key,
  player_id  uuid not null references players (id) on delete cascade,
  week       int not null,
  points     int not null,
  ref        text not null,
  created_at timestamptz not null default now(),
  unique (player_id, week, ref)
);
create index event_results_week on event_results (week, player_id);
