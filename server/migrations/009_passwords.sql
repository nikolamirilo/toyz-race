-- Sign-in with the driver name and a password (docs/DATABASE.md, section 3.1).
--
-- Until now one secret token stood for a profile: made with it, kept on the device, and shared between devices by the
-- device link. From here on every device has a token of its own (player_tokens), so one device can be signed out
-- without the others, and a profile may carry a password. With one, the player signs in on any device with the name
-- and the password, and gets a new token there.

-- A profile's password, hashed with scrypt: 'scrypt$<log2 N>$<r>$<p>$<salt>$<key>', salt and key in base64url
-- (server/passwords.js). Null: no password; the profile is only reached by its tokens.
alter table players add column pass_hash text;

-- One row per device signed in to a profile. Only the SHA-256 of a token is stored, never the token.
create table player_tokens (
  token_hash   bytea primary key,
  player_id    uuid not null references players (id) on delete cascade,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz not null default now()
);
create index player_tokens_player on player_tokens (player_id, last_used_at);

-- Every profile that exists keeps the token its devices hold.
insert into player_tokens (token_hash, player_id, created_at, last_used_at)
  select token_hash, id, created_at, last_seen_at from players;
alter table players drop column token_hash;
