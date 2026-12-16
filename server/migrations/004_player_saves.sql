-- Cloud save: the game's toyzrace.progress object, merged on the client (docs/DATABASE.md, section 3.4).
create table player_saves (
  player_id  uuid primary key references players (id) on delete cascade,
  progress   jsonb not null,
  updated_at timestamptz not null default now()
);
