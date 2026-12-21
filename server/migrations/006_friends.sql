-- Friends (docs/DATABASE.md, section 3.6).

-- One row per side of a link: a request is ('sent' for the asker, 'received' for the other); once taken, both rows
-- say 'friends'. Removing a friend, turning down or taking back a request deletes both rows.
create table friend_links (
  player_id  uuid not null references players (id) on delete cascade,
  friend_id  uuid not null references players (id) on delete cascade,
  state      text not null check (state in ('sent', 'received', 'friends')),
  created_at timestamptz not null default now(),
  primary key (player_id, friend_id),
  check (player_id <> friend_id)
);
create index friend_links_friend on friend_links (friend_id);
