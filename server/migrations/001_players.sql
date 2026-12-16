-- A player profile. No email and no password: the device holds a secret token (docs/DATABASE.md, section 3.1).
create table players (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(name) between 2 and 12),
  -- The name as it is compared: lower case, without spaces, dots, dashes and underscores (server/names.js).
  -- Unique, so "Ana", "ANA" and "A_na" cannot all exist.
  name_key     text not null unique,
  token_hash   bytea not null unique,          -- SHA-256 of the device token; the token itself is never stored
  banned       boolean not null default false, -- moderation: off every board, cannot post
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
