-- Achievements, the collection book, rivals, the welcome-back gift, ghost challenges, crews and weekend cups
-- (docs/DATABASE.md, section 3.8; the rules are in src/online/extras.js).

-- when the player last drove a race (a gap of three days makes the next one a welcome-back race)
alter table players add column last_race_at timestamptz;
-- free paint shops still to be used (the welcome-back gift)
alter table players add column paint_vouchers int not null default 0;

alter table matches add column mode text not null default 'race';

-- Lifetime counters: { races, wins, podiums, mp, mpWins, tricks, hits, ults, items, drifts, event, night, rain, mirror,
-- battles, battleWins, tracks: [ids], cupPodiums, ghostWins }.
create table player_stats (
  player_id  uuid primary key references players (id) on delete cascade,
  stats      jsonb not null default '{}',
  updated_at timestamptz not null default now()
);

create table achievements (
  player_id uuid not null references players (id) on delete cascade,
  id        text not null,
  earned_at timestamptz not null default now(),
  primary key (player_id, id)
);

-- One row for every car and paint job the player finished a race in.
create table collection (
  player_id  uuid not null references players (id) on delete cascade,
  car_id     text not null,
  paint_id   text not null,
  created_at timestamptz not null default now(),
  primary key (player_id, car_id, paint_id)
);

-- Head to head between two players in online races: a row for each side.
create table rivals (
  player_id uuid not null references players (id) on delete cascade,
  rival_id  uuid not null references players (id) on delete cascade,
  wins      int not null default 0,
  losses    int not null default 0,
  last_at   timestamptz not null default now(),
  primary key (player_id, rival_id)
);
create index rivals_recent on rivals (player_id, last_at desc);

-- "Beat my lap": a link to a player's best lap on one board. The lap itself stays in lap_records.
create table ghost_challenges (
  code       text primary key,
  player_id  uuid not null references players (id) on delete cascade,
  track_id   text not null, -- a board id (mirror boards end in -m)
  ruleset    int not null,
  created_at timestamptz not null default now(),
  unique (player_id, track_id, ruleset)
);
-- Who beat a challenge, with their best lap; `seen`: its owner was told.
create table ghost_challenge_wins (
  code       text not null references ghost_challenges (code) on delete cascade,
  player_id  uuid not null references players (id) on delete cascade,
  lap_ms     int not null,
  seen       boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (code, player_id)
);

create table crews (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 3 and 18),
  tag        text not null check (tag ~ '^[A-Z0-9]{2,4}$'),
  owner_id   uuid not null references players (id) on delete cascade,
  open       boolean not null default true, -- anyone can join; otherwise by invite
  created_at timestamptz not null default now()
);
create unique index crews_name on crews (lower(name));
create unique index crews_tag on crews (tag);
-- A player is in one crew at most.
create table crew_members (
  crew_id   uuid not null references crews (id) on delete cascade,
  player_id uuid not null unique references players (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (crew_id, player_id)
);
create table crew_invites (
  crew_id    uuid not null references crews (id) on delete cascade,
  player_id  uuid not null references players (id) on delete cascade,
  by_id      uuid references players (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (crew_id, player_id)
);
-- Points each member earned for the crew in a week; the crew's score is their sum.
create table crew_scores (
  crew_id   uuid not null references crews (id) on delete cascade,
  week      int not null,
  player_id uuid not null references players (id) on delete cascade,
  points    int not null default 0,
  single_day date,           -- the day `single_today` counts
  single_today int not null default 0,
  primary key (crew_id, week, player_id)
);
create index crew_scores_week on crew_scores (week, crew_id);

-- A player's best finish in each weekend's cup. Places 1 to 3 are the trophies.
create table cup_results (
  weekend    int not null,
  player_id  uuid not null references players (id) on delete cascade,
  place      int not null,
  points     int not null,
  created_at timestamptz not null default now(),
  primary key (weekend, player_id)
);
