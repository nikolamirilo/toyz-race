// Toyz Race — the server side of achievements, the collection book, rivals, the welcome-back gift, ghost
// challenges, crews and weekend cups (docs/DATABASE.md, section 3.8). The rules are in src/online/extras.js.
//
// server/api.js builds this with its own helpers and mounts `routes` beside its own:
//
//   GET    /api/me/extras                   achievements, collection, rivals, welcome back, crew, cup, news
//   POST   /api/me/news/seen                the ghost-challenge news was shown
//   GET    /api/me/rivals?ids=a,b           the caller's record against these players (a lobby)
//   POST   /api/me/challenges  { trackId }  a "beat my lap" link for the caller's best lap on a board -> { code, ... }
//   GET    /api/challenges/:code            the lap behind a link (public)
//   GET    /api/crews?q=                    crews by name or tag; without q the week's best
//   POST   /api/crews          { name, tag, open }   start a crew
//   GET    /api/crews/:id                   a crew with its members and the week's points
//   POST   /api/crews/:id/join              join an open crew, or take an invite
//   PATCH  /api/me/crew        { open }     the owner opens or closes the crew
//   DELETE /api/me/crew                     leave (the owner hands over; the last member closes the crew)
//   POST   /api/me/crew/invites { name } | { id }    ask a driver into the caller's crew
//   DELETE /api/me/crew/invites/:crewId     turn an invite down
//   DELETE /api/me/crew/members/:id         the owner removes a member
//   GET    /api/cups/current                this weekend's cup and its best finishers
//
// and calls afterRace / welcome / rivalsAfter / challengeLap / recordCup from its own race handlers.

import crypto from 'node:crypto';
import { checkName } from './names.js';
import { TRACK_RULES, baseTrackId, isMirrorBoard, rulesetOf } from '../src/tracks/rules.js';
import { CAR_BY_ID } from '../src/cars/defs.js';
import { levelOf, masteryOf, weekOf, dayKey } from '../src/online/career.js';
import {
  ACHIEVEMENT_BY_ID, reached, LIFE_KEYS, lifeDelta, TRACK_IDS, COLLECTION_TOTAL, COLLECTION_STEPS, collectionPct, inCollection,
  WELCOME_MS, RIVALS_SHOWN, CREW, cleanTag, cleanCrewName, crewPoints, cupOf, cupTrophy, CUP_XP, CUP_DROPS,
} from '../src/online/extras.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from(crypto.randomBytes(8), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');

/**
 * @param {{ sql: any, whoIs: Function, grant: Function, giveXp: Function, limiter: any, L: Record<string, number>, HttpError: any,
 *   readJson: Function, slowDown: Function, extraBlocked: string[], boardRows: Function, BOARD_SIZE: number,
 *   cupNow?: () => ReturnType<typeof cupOf> }} ctx
 */
export function createExtras(ctx) {
  const { sql, whoIs, grant, giveXp, limiter, L, HttpError, readJson, slowDown, extraBlocked, boardRows, BOARD_SIZE } = ctx;
  const cupNow = ctx.cupNow || (() => cupOf());

  // ---------------------------------------------------------------- achievements
  /** everything an achievement can ask about a player */
  async function factsOf(q, playerId) {
    const [r] = await q`
      select p.xp, p.streak,
        (select stats from player_stats where player_id = p.id) as stats,
        (select count(*)::int from friend_links where player_id = p.id and state = 'friends') as friends,
        (select count(distinct car_id)::int from collection where player_id = p.id) as cars,
        (select count(*)::int from collection where player_id = p.id) as paints,
        (select coalesce(max(xp), 0)::int from car_mastery where player_id = p.id) as mastery_xp,
        (select coalesce(max(games), 0)::int from ranked where player_id = p.id) as ranked,
        (select coalesce(max(wins), 0)::int from rivals where player_id = p.id) as rival_wins,
        (select count(*)::int from crew_members where player_id = p.id) as crew,
        (select count(*)::int from cup_results where player_id = p.id) as cups,
        (select count(*)::int from cup_results where player_id = p.id and place <= 3) as cup_podiums,
        (select count(*)::int from ghost_challenge_wins where player_id = p.id) as ghost_wins
      from players p where p.id = ${playerId}`;
    if (!r) return {};
    const s = r.stats && typeof r.stats === 'object' ? r.stats : {};
    const facts = {};
    for (const k of LIFE_KEYS) facts[k] = Number(s[k]) || 0;
    facts.tracks = Array.isArray(s.tracks) ? s.tracks.filter((t) => TRACK_IDS.includes(t)).length : 0;
    facts.level = levelOf(Number(r.xp)).level;
    facts.streak = Math.max(r.streak | 0, Number(s.streakBest) || 0);
    facts.friends = r.friends;
    facts.cars = r.cars;
    facts.paints = r.paints;
    facts.mastery = r.mastery_xp > 0 ? masteryOf(r.mastery_xp).level : 0;
    facts.ranked = r.ranked;
    facts.rivalWins = r.rival_wins;
    facts.crew = r.crew;
    facts.cups = r.cups;
    facts.cupPodiums = r.cup_podiums;
    facts.ghostWins = r.ghost_wins;
    return facts;
  }

  /** Give the achievements a player has reached and does not have yet, inside `tx`. Returns the new ones. */
  async function checkAchievements(tx, playerId) {
    const facts = await factsOf(tx, playerId);
    const ids = reached(facts);
    if (!ids.length) return [];
    const have = new Set((await tx`select id from achievements where player_id = ${playerId}`).map((r) => r.id));
    const fresh = [];
    for (const id of ids) {
      if (have.has(id)) continue;
      const ins = await tx`insert into achievements (player_id, id) values (${playerId}, ${id}) on conflict do nothing returning id`;
      if (!ins.length) continue;
      const a = ACHIEVEMENT_BY_ID[id];
      const drops = await grant(tx, playerId, a.drops, 'achievement', id);
      fresh.push({ id, name: a.name, text: a.text, drops, shape: a.shape, tier: a.tier });
    }
    return fresh;
  }

  // ---------------------------------------------------------------- one race
  /**
   * A finished race starts here: returns { due } — true when the player was away WELCOME_MS or longer, which makes
   * this the welcome-back race (the caller doubles its XP; a free paint shop is added here). Stamps the race.
   * The player's row is locked by the caller.
   */
  async function welcome(tx, playerId) {
    const [p] = await tx`select last_race_at from players where id = ${playerId}`;
    const last = p && p.last_race_at ? new Date(p.last_race_at).getTime() : 0;
    const due = last > 0 && Date.now() - last >= WELCOME_MS;
    if (due) await tx`update players set last_race_at = now(), paint_vouchers = paint_vouchers + 1 where id = ${playerId}`;
    else await tx`update players set last_race_at = now() where id = ${playerId}`;
    return { due };
  }

  /**
   * Count one race inside `tx` (the player's row is locked by the caller): lifetime counters, the collection book,
   * crew points and achievements.
   * `r`: { finished, position, total, mp, conditions, mirror, battle, event, stats, carId, paintId, trackId, placeCounted }
   * Returns { achievements, collection, crew }.
   */
  async function afterRace(tx, playerId, r) {
    const d = lifeDelta(r);
    // `placeCounted`: an online race's own report. Its place, crew points and track were counted from the relay's
    // result; this adds what only the game knows: the counters, night / rain / mirror, the car and the paint.
    if (r.placeCounted) for (const k of ['races', 'wins', 'podiums', 'mp', 'mpWins', 'battles', 'battleWins', 'event']) d[k] = 0;
    await tx`insert into player_stats (player_id) values (${playerId}) on conflict do nothing`;
    const [row] = await tx`select stats from player_stats where player_id = ${playerId} for update`;
    const stats = row.stats && typeof row.stats === 'object' ? { ...row.stats } : {};
    for (const k of LIFE_KEYS) if (d[k] > 0) stats[k] = (Number(stats[k]) || 0) + d[k];
    const track = baseTrackId(String(r.trackId || ''));
    if (r.finished && !r.battle && TRACK_IDS.includes(track)) {
      const list = Array.isArray(stats.tracks) ? stats.tracks : [];
      if (!list.includes(track)) stats.tracks = [...list, track];
    }
    const [pl] = await tx`select streak from players where id = ${playerId}`;
    if (pl && pl.streak > (Number(stats.streakBest) || 0)) stats.streakBest = pl.streak;
    await tx`update player_stats set stats = ${sql.json(stats)}, updated_at = now() where player_id = ${playerId}`;

    // the collection book: a finished race in a car and paint job not driven before
    let collection = null;
    const fin = !!r.finished;
    if (fin && typeof r.carId === 'string' && typeof r.paintId === 'string' && inCollection(r.carId, r.paintId)) {
      const ins = await tx`
        insert into collection (player_id, car_id, paint_id) values (${playerId}, ${r.carId}, ${r.paintId})
        on conflict do nothing returning car_id`;
      if (ins.length) {
        const [{ n }] = await tx`select count(*)::int as n from collection where player_id = ${playerId}`;
        const before = collectionPct(n - 1), now = collectionPct(n);
        const steps = [];
        for (const s of COLLECTION_STEPS) {
          if (!(before < s.pct && now >= s.pct)) continue;
          const drops = await grant(tx, playerId, s.drops, 'collection', String(s.pct));
          const xp = await giveXp(tx, playerId, s.xp, 'collection', String(s.pct));
          steps.push({ pct: s.pct, drops, xp });
        }
        collection = { carId: r.carId, paintId: r.paintId, have: n, total: COLLECTION_TOTAL, pct: now, steps };
      }
    }

    // crew points for the week
    let crew = null;
    const pts = r.battle || r.placeCounted ? 0 : crewPoints({ mp: !!r.mp, position: r.position, finished: fin });
    if (pts > 0) {
      const [cm] = await tx`select crew_id from crew_members where player_id = ${playerId}`;
      if (cm) {
        const week = weekOf().n;
        const day = dayKey();
        let add = pts;
        if (!r.mp) {
          const [cs] = await tx`select single_day, single_today from crew_scores where crew_id = ${cm.crew_id} and week = ${week} and player_id = ${playerId}`;
          const today = cs && cs.single_day && dayKey(cs.single_day) === day ? cs.single_today : 0;
          add = Math.max(0, Math.min(pts, CREW.singlePerDay - today));
          if (add > 0) {
            await tx`
              insert into crew_scores (crew_id, week, player_id, points, single_day, single_today) values (${cm.crew_id}, ${week}, ${playerId}, ${add}, ${day}::date, ${add})
              on conflict (crew_id, week, player_id) do update set points = crew_scores.points + excluded.points,
                single_today = case when crew_scores.single_day = excluded.single_day then crew_scores.single_today + excluded.single_today else excluded.single_today end,
                single_day = excluded.single_day`;
          }
        } else {
          await tx`
            insert into crew_scores (crew_id, week, player_id, points) values (${cm.crew_id}, ${week}, ${playerId}, ${add})
            on conflict (crew_id, week, player_id) do update set points = crew_scores.points + excluded.points`;
        }
        if (add > 0) crew = { points: add };
      }
    }
    return { achievements: await checkAchievements(tx, playerId), collection, crew };
  }

  // ---------------------------------------------------------------- rivals
  /**
   * An online race between people ended: `entries` in finishing order, each { playerId } (null for bots and players
   * without a profile). Every pair gets its head-to-head moved, inside `tx`. Returns playerId -> [{ id, name, wins, losses }].
   */
  async function rivalsAfter(tx, entries) {
    const ids = entries.map((e) => e.playerId).filter(Boolean);
    /** @type {Map<string, any[]>} */
    const out = new Map();
    if (ids.length < 2) return out;
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        // ids[i] finished ahead of ids[j]
        await tx`
          insert into rivals (player_id, rival_id, wins, losses) values (${ids[i]}, ${ids[j]}, 1, 0), (${ids[j]}, ${ids[i]}, 0, 1)
          on conflict (player_id, rival_id) do update set wins = rivals.wins + excluded.wins, losses = rivals.losses + excluded.losses, last_at = now()`;
      }
    }
    const rows = await tx`
      select r.player_id, r.rival_id, x.name, r.wins, r.losses from rivals r join players x on x.id = r.rival_id
      where r.player_id = any(${ids}::uuid[]) and r.rival_id = any(${ids}::uuid[])`;
    for (const r of rows) {
      if (!out.has(r.player_id)) out.set(r.player_id, []);
      out.get(r.player_id).push({ id: r.rival_id, name: r.name, wins: r.wins, losses: r.losses });
    }
    return out;
  }
  /** have these two raced each other? (the relay: a rematch invite) */
  async function rivalOf(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || !UUID_RE.test(a) || !UUID_RE.test(b)) return false;
    const [r] = await sql`select 1 as ok from rivals where player_id = ${a} and rival_id = ${b}`;
    return !!r;
  }
  const rivalRow = (r) => ({ id: r.rival_id, name: r.name, wins: r.wins, losses: r.losses, lastAt: r.last_at });

  // ---------------------------------------------------------------- ghost challenges
  const challengeOut = async (c) => {
    const [mine] = await boardRows(c.track_id, c.ruleset, null, c.player_id, 0);
    return {
      code: c.code, trackId: c.track_id, track: baseTrackId(c.track_id), mirror: isMirrorBoard(c.track_id), ruleset: c.ruleset,
      current: rulesetOf(c.track_id) === c.ruleset, name: c.name, playerId: c.player_id,
      lapId: mine ? Number(mine.id) : null, lapMs: mine ? mine.lap_ms : null, carId: mine ? mine.car_id : null,
    };
  };
  /**
   * A lap was posted with a challenge code: `mine` is the poster's row on that board after it. Records a win when
   * their best lap is faster than the challenge owner's. Returns { code, name, ownerMs, beaten, first } or null.
   */
  async function challengeLap(player, code, lap, mine) {
    if (typeof code !== 'string' || !/^[A-Z0-9]{8}$/.test(code) || !mine) return null;
    const [c] = await sql`
      select g.code, g.player_id, g.track_id, g.ruleset, x.name from ghost_challenges g join players x on x.id = g.player_id
      where g.code = ${code} and not x.banned`;
    if (!c || c.player_id === player.id || c.track_id !== lap.trackId || c.ruleset !== lap.ruleset) return null;
    const [owner] = await boardRows(c.track_id, c.ruleset, null, c.player_id, 0);
    if (!owner) return null;
    const beaten = mine.lap_ms < owner.lap_ms;
    let first = false;
    if (beaten) {
      const ins = await sql`
        insert into ghost_challenge_wins (code, player_id, lap_ms) values (${code}, ${player.id}, ${mine.lap_ms})
        on conflict (code, player_id) do update set lap_ms = excluded.lap_ms, seen = false, created_at = now()
          where excluded.lap_ms < ghost_challenge_wins.lap_ms
        returning (xmax = 0) as inserted`;
      first = ins.length > 0 && ins[0].inserted === true;
    }
    return { code, name: c.name, ownerMs: owner.lap_ms, beaten, first };
  }

  // ---------------------------------------------------------------- crews
  const crewRow = (c) => ({ id: c.id, name: c.name, tag: c.tag, open: c.open, members: c.members | 0, points: c.points | 0, rank: c.rank == null ? null : Number(c.rank) });
  /** crews with their member count and this week's points; `where` narrows them */
  function crewList(q, week, where, limit) {
    return q`
      with scores as (select crew_id, sum(points)::int as points from crew_scores where week = ${week} group by crew_id),
      ranked as (
        select c.id, c.name, c.tag, c.open, c.owner_id, c.created_at, coalesce(s.points, 0) as points,
          (select count(*)::int from crew_members m where m.crew_id = c.id) as members,
          rank() over (order by coalesce(s.points, 0) desc) as rank
        from crews c left join scores s on s.crew_id = c.id)
      select * from ranked ${where} order by points desc, created_at limit ${limit}`;
  }
  async function crewOf(q, playerId) {
    const [m] = await q`select crew_id from crew_members where player_id = ${playerId}`;
    if (!m) return null;
    return crewDetail(q, m.crew_id, playerId);
  }
  async function crewDetail(q, crewId, viewerId) {
    const week = weekOf().n;
    const [c] = await crewList(q, week, q`where id = ${crewId}`, 1);
    if (!c) return null;
    const members = await q`
      select m.player_id as id, x.name, m.joined_at, coalesce(s.points, 0)::int as points
      from crew_members m join players x on x.id = m.player_id
      left join crew_scores s on s.crew_id = m.crew_id and s.player_id = m.player_id and s.week = ${week}
      where m.crew_id = ${crewId} order by coalesce(s.points, 0) desc, m.joined_at`;
    return {
      ...crewRow(c), week, max: CREW.max, ownerId: c.owner_id, mine: members.some((m) => m.id === viewerId), owner: c.owner_id === viewerId,
      list: members.map((m) => ({ id: m.id, name: m.name, points: m.points, owner: m.id === c.owner_id, you: m.id === viewerId })),
    };
  }
  /** a player's crew tag, for name plates (the relay) */
  async function tagOf(playerId) {
    if (typeof playerId !== 'string' || !UUID_RE.test(playerId)) return null;
    const [r] = await sql`select c.tag from crew_members m join crews c on c.id = m.crew_id where m.player_id = ${playerId}`;
    return r ? r.tag : null;
  }
  function crewNames(body, ip) {
    const wait = limiter.hit('name:' + ip, L.nameTriesPer10Min, 600000);
    if (wait) throw slowDown(wait);
    const name = cleanCrewName(body && body.name);
    const tag = cleanTag(body && body.tag);
    if ([...name].length < CREW.nameMin) throw new HttpError(400, 'bad_name', `A crew name needs ${CREW.nameMin} to ${CREW.nameMax} characters.`);
    if (!/^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u.test(name)) throw new HttpError(400, 'bad_name', 'Use letters, digits and spaces in a crew name.');
    if (tag.length < CREW.tagMin) throw new HttpError(400, 'bad_tag', `A tag needs ${CREW.tagMin} to ${CREW.tagMax} letters or digits.`);
    // the same word list as driver names, on each word of the name and on the tag
    for (const word of [...name.split(/[ ._-]+/), name.replace(/[ ._-]/g, ''), tag]) {
      if (word.length < 2) continue;
      const n = checkName(word.slice(0, 12), { extraBlocked });
      if (n.ok === false && (n.reason === 'blocked' || n.reason === 'reserved')) throw new HttpError(400, 'bad_name', 'That name is not allowed. Pick another one.');
    }
    return { name, tag };
  }
  /** take `playerId` out of their crew inside `tx`: the owner hands over to the longest member; an empty crew closes */
  async function leaveCrew(tx, playerId) {
    const [m] = await tx`select crew_id from crew_members where player_id = ${playerId}`;
    if (!m) return false;
    const [c] = await tx`select id, owner_id from crews where id = ${m.crew_id} for update`;
    await tx`delete from crew_members where crew_id = ${m.crew_id} and player_id = ${playerId}`;
    const [next] = await tx`select player_id from crew_members where crew_id = ${m.crew_id} order by joined_at limit 1`;
    if (!next) await tx`delete from crews where id = ${m.crew_id}`;
    else if (c && c.owner_id === playerId) await tx`update crews set owner_id = ${next.player_id} where id = ${m.crew_id}`;
    return true;
  }

  // ---------------------------------------------------------------- weekend cups
  /**
   * A cup's four races are over (the relay): `standings` in final order, each { playerId, name, points }. Saves each
   * player's best finish of the weekend and pays the cup. Returns [{ playerId, place, points, trophy, best, xp, drops,
   * achievements }].
   */
  async function recordCup(r) {
    if (!r || !Array.isArray(r.standings) || !r.standings.length) return [];
    const weekend = Math.max(1, r.weekend | 0);
    const out = [];
    await sql.begin(async (tx) => {
      const ids = r.standings.map((s) => s.playerId).filter((id) => typeof id === 'string' && UUID_RE.test(id)).sort();
      if (ids.length) await tx`select 1 from players where id = any(${ids}::uuid[]) order by id for update`;
      for (let i = 0; i < r.standings.length && i < 12; i++) {
        const s = r.standings[i];
        if (typeof s.playerId !== 'string' || !ids.includes(s.playerId)) continue;
        const place = i + 1;
        const points = Math.max(0, Math.min(999, s.points | 0));
        const [prev] = await tx`select place from cup_results where weekend = ${weekend} and player_id = ${s.playerId}`;
        await tx`
          insert into cup_results (weekend, player_id, place, points) values (${weekend}, ${s.playerId}, ${place}, ${points})
          on conflict (weekend, player_id) do update set place = excluded.place, points = excluded.points, created_at = now()
            where excluded.place < cup_results.place`;
        // a weekend's cup pays once: a better finish later pays the difference
        const k = Math.min(place, CUP_XP.length) - 1;
        const like = weekend + ':%';
        const [{ x: xpPaid }] = await tx`select coalesce(sum(amount), 0)::int as x from xp_events where player_id = ${s.playerId} and reason = 'cup' and ref like ${like}`;
        const [{ x: dropsPaid }] = await tx`select coalesce(sum(amount), 0)::int as x from drop_events where player_id = ${s.playerId} and reason = 'cup' and ref like ${like}`;
        const xp = await giveXp(tx, s.playerId, CUP_XP[k] - xpPaid, 'cup', `${weekend}:${k}`);
        const drops = await grant(tx, s.playerId, CUP_DROPS[k] - dropsPaid, 'cup', `${weekend}:${k}`);
        const best = prev ? Math.min(prev.place, place) : place;
        out.push({
          playerId: s.playerId, place, points, trophy: cupTrophy(place), best, bestTrophy: cupTrophy(best), xp, drops,
          achievements: await checkAchievements(tx, s.playerId),
        });
      }
    });
    return out;
  }
  async function cupInfo(q, playerId) {
    const c = cupNow();
    const [best] = playerId ? await q`select place, points from cup_results where weekend = ${c.weekend} and player_id = ${playerId}` : [];
    const trophies = playerId
      ? await q`select weekend, place from cup_results where player_id = ${playerId} and place <= 3 order by weekend desc limit 60`
      : [];
    return {
      weekend: c.weekend, name: c.name, tracks: c.tracks, open: c.open, start: new Date(c.start).toISOString(), end: new Date(c.end).toISOString(),
      best: best ? { place: best.place, points: best.points, trophy: cupTrophy(best.place) } : null,
      trophies: trophies.map((t) => ({ weekend: t.weekend, place: t.place, trophy: cupTrophy(t.place), name: cupOf(cupWeekStart(t.weekend)).name })),
    };
  }
  /** a moment inside the week of cup `weekend` */
  const cupWeekStart = (weekend) => cupOf(0).start - (cupOf(0).weekend - weekend) * 7 * 86400000;

  // ---------------------------------------------------------------- the lot, for the game
  async function extrasOf(tx, playerId) {
    const fresh = await checkAchievements(tx, playerId); // catches what no race reports: friends, the level, a crew
    const facts = await factsOf(tx, playerId);
    const earned = Object.fromEntries((await tx`select id, earned_at from achievements where player_id = ${playerId}`).map((r) => [r.id, r.earned_at]));
    const have = await tx`select car_id, paint_id from collection where player_id = ${playerId}`;
    const paid = new Set((await tx`select ref from drop_events where player_id = ${playerId} and reason = 'collection'`).map((r) => r.ref));
    const rivals = await tx`
      select r.rival_id, x.name, r.wins, r.losses, r.last_at from rivals r join players x on x.id = r.rival_id
      where r.player_id = ${playerId} and not x.banned order by r.wins + r.losses desc, r.last_at desc limit ${RIVALS_SHOWN}`;
    const [p] = await tx`select last_race_at, paint_vouchers from players where id = ${playerId}`;
    const last = p && p.last_race_at ? new Date(p.last_race_at).getTime() : 0;
    const ghost = await tx`
      select w.code, x.name, w.lap_ms, g.track_id from ghost_challenge_wins w
      join ghost_challenges g on g.code = w.code join players x on x.id = w.player_id
      where g.player_id = ${playerId} and not w.seen and not x.banned order by w.created_at desc limit 10`;
    const invites = await tx`
      select c.id, c.name, c.tag, x.name as by from crew_invites i join crews c on c.id = i.crew_id left join players x on x.id = i.by_id
      where i.player_id = ${playerId} order by i.created_at desc limit 10`;
    return {
      achievements: { earned, facts, fresh },
      collection: {
        have: have.map((r) => [r.car_id, r.paint_id]), total: COLLECTION_TOTAL, pct: collectionPct(have.length),
        steps: COLLECTION_STEPS.map((s) => ({ ...s, done: paid.has(String(s.pct)) })),
      },
      rivals: rivals.map(rivalRow),
      welcome: { due: last > 0 && Date.now() - last >= WELCOME_MS },
      paintVouchers: p ? p.paint_vouchers : 0,
      crew: await crewOf(tx, playerId),
      crewInvites: invites.map((r) => ({ id: r.id, name: r.name, tag: r.tag, by: r.by || null })),
      cup: await cupInfo(tx, playerId),
      news: { ghost: ghost.map((r) => ({ code: r.code, name: r.name, lapMs: r.lap_ms, trackId: r.track_id })) },
    };
  }

  /** @type {{ method: string, re: RegExp, run: (c: { req: any, m: RegExpExecArray, query: URLSearchParams, ip: string }) => Promise<[number, any?]> }[]} */
  const routes = [
    {
      method: 'GET', re: /^\/me\/extras$/,
      async run({ req }) {
        const p = await whoIs(req, true);
        return sql.begin(async (tx) => {
          await tx`select 1 from players where id = ${p.id} for update`;
          return [200, await extrasOf(tx, p.id)];
        });
      },
    },
    {
      method: 'POST', re: /^\/me\/news\/seen$/,
      async run({ req }) {
        const p = await whoIs(req, true);
        await sql`update ghost_challenge_wins w set seen = true from ghost_challenges g where g.code = w.code and g.player_id = ${p.id} and not w.seen`;
        return [204];
      },
    },
    {
      method: 'GET', re: /^\/me\/rivals$/,
      async run({ req, query }) {
        const p = await whoIs(req, true);
        const ids = String(query.get('ids') || '').split(',').filter((x) => UUID_RE.test(x)).slice(0, 12);
        const rows = ids.length
          ? await sql`
            select r.rival_id, x.name, r.wins, r.losses, r.last_at from rivals r join players x on x.id = r.rival_id
            where r.player_id = ${p.id} and r.rival_id = any(${ids}::uuid[])`
          : await sql`
            select r.rival_id, x.name, r.wins, r.losses, r.last_at from rivals r join players x on x.id = r.rival_id
            where r.player_id = ${p.id} and not x.banned order by r.wins + r.losses desc, r.last_at desc limit ${RIVALS_SHOWN}`;
        return [200, { rivals: rows.map(rivalRow) }];
      },
    },
    // ---------------------------------------------------------------- ghost challenges
    {
      method: 'POST', re: /^\/me\/challenges$/,
      async run({ req }) {
        const p = await whoIs(req, true);
        const wait = limiter.hit('challenge:' + p.id, 20, 60000);
        if (wait) throw slowDown(wait);
        const body = await readJson(req, 2048);
        const trackId = String((body && body.trackId) || '');
        if (!Object.hasOwn(TRACK_RULES, trackId)) throw new HttpError(400, 'bad_request', 'Unknown track.');
        const ruleset = rulesetOf(trackId);
        const [mine] = await boardRows(trackId, ruleset, null, p.id, 0);
        if (!mine) throw new HttpError(409, 'no_lap', 'Set a lap on this track first.');
        const [c] = await sql`
          insert into ghost_challenges (code, player_id, track_id, ruleset) values (${newCode()}, ${p.id}, ${trackId}, ${ruleset})
          on conflict (player_id, track_id, ruleset) do update set created_at = ghost_challenges.created_at
          returning code, player_id, track_id, ruleset`;
        return [200, await challengeOut({ ...c, name: p.name })];
      },
    },
    {
      method: 'GET', re: /^\/challenges\/([A-Z0-9]{8})$/,
      async run({ m, ip }) {
        const wait = limiter.hit('ghost:' + ip, L.ghostsPerMinute, 60000);
        if (wait) throw slowDown(wait);
        const [c] = await sql`
          select g.code, g.player_id, g.track_id, g.ruleset, x.name from ghost_challenges g join players x on x.id = g.player_id
          where g.code = ${m[1]} and not x.banned`;
        if (!c) throw new HttpError(404, 'not_found', 'That challenge no longer exists.');
        const out = await challengeOut(c);
        if (!out.lapId) throw new HttpError(404, 'not_found', 'That lap is no longer on the board.');
        return [200, out];
      },
    },
    // ---------------------------------------------------------------- crews
    {
      method: 'GET', re: /^\/crews$/,
      async run({ req, query }) {
        const p = await whoIs(req, false);
        const week = weekOf().n;
        const q = String(query.get('q') || '').trim().slice(0, 24);
        const like = '%' + q.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
        const rows = q
          ? await crewList(sql, week, sql`where name ilike ${like} or tag = ${cleanTag(q)}`, 20)
          : await crewList(sql, week, sql``, BOARD_SIZE);
        const mine = p ? await crewOf(sql, p.id) : null;
        return [200, { week, crews: rows.map((c) => ({ ...crewRow(c), you: !!mine && mine.id === c.id })), mine: mine ? { id: mine.id, name: mine.name, tag: mine.tag, points: mine.points, rank: mine.rank, members: mine.members } : null }];
      },
    },
    {
      method: 'POST', re: /^\/crews$/,
      async run({ req, ip }) {
        const p = await whoIs(req, true);
        const wait = limiter.hit('crew:' + p.id, 6, 3600000);
        if (wait) throw slowDown(wait, 'You started a lot of crews. Try again later.');
        const body = await readJson(req, 2048);
        const { name, tag } = crewNames(body, ip);
        const open = !(body && body.open === false);
        return sql.begin(async (tx) => {
          await tx`select 1 from players where id = ${p.id} for update`;
          const [inOne] = await tx`select 1 as x from crew_members where player_id = ${p.id}`;
          if (inOne) throw new HttpError(409, 'in_crew', 'Leave your crew first.');
          const [dup] = await tx`select name, tag from crews where lower(name) = ${name.toLowerCase()} or tag = ${tag}`;
          if (dup) throw new HttpError(409, 'taken', dup.tag === tag ? 'That tag is taken.' : 'That crew name is taken.', { field: dup.tag === tag ? 'tag' : 'name' });
          const [c] = await tx`insert into crews (name, tag, owner_id, open) values (${name}, ${tag}, ${p.id}, ${open}) returning id`;
          await tx`insert into crew_members (crew_id, player_id) values (${c.id}, ${p.id})`;
          await tx`delete from crew_invites where player_id = ${p.id}`;
          const fresh = await checkAchievements(tx, p.id);
          return [200, { crew: await crewDetail(tx, c.id, p.id), achievements: fresh }];
        });
      },
    },
    {
      method: 'GET', re: /^\/crews\/([0-9a-f-]{36})$/,
      async run({ req, m }) {
        const p = await whoIs(req, false);
        const c = await crewDetail(sql, m[1], p ? p.id : null);
        if (!c) throw new HttpError(404, 'not_found', 'That crew no longer exists.');
        return [200, { crew: c }];
      },
    },
    {
      method: 'POST', re: /^\/crews\/([0-9a-f-]{36})\/join$/,
      async run({ req, m }) {
        const p = await whoIs(req, true);
        return sql.begin(async (tx) => {
          await tx`select 1 from players where id = ${p.id} for update`;
          const [c] = await tx`select id, open from crews where id = ${m[1]} for update`;
          if (!c) throw new HttpError(404, 'not_found', 'That crew no longer exists.');
          const [inOne] = await tx`select crew_id from crew_members where player_id = ${p.id}`;
          if (inOne && inOne.crew_id === c.id) return [200, { crew: await crewDetail(tx, c.id, p.id), achievements: [] }];
          if (inOne) throw new HttpError(409, 'in_crew', 'Leave your crew first.');
          const [inv] = await tx`select 1 as x from crew_invites where crew_id = ${c.id} and player_id = ${p.id}`;
          if (!c.open && !inv) throw new HttpError(403, 'closed', 'This crew takes new members by invite only.');
          const [{ n }] = await tx`select count(*)::int as n from crew_members where crew_id = ${c.id}`;
          if (n >= CREW.max) throw new HttpError(409, 'full', `A crew has ${CREW.max} drivers at most.`);
          await tx`insert into crew_members (crew_id, player_id) values (${c.id}, ${p.id})`;
          await tx`delete from crew_invites where player_id = ${p.id}`;
          const fresh = await checkAchievements(tx, p.id);
          return [200, { crew: await crewDetail(tx, c.id, p.id), achievements: fresh }];
        });
      },
    },
    {
      method: 'PATCH', re: /^\/me\/crew$/,
      async run({ req }) {
        const p = await whoIs(req, true);
        const body = await readJson(req, 1024);
        const [c] = await sql`update crews set open = ${!(body && body.open === false)} where owner_id = ${p.id} returning id`;
        if (!c) throw new HttpError(403, 'not_owner', 'Only the crew owner can change that.');
        return [200, { crew: await crewDetail(sql, c.id, p.id) }];
      },
    },
    {
      method: 'DELETE', re: /^\/me\/crew$/,
      async run({ req }) {
        const p = await whoIs(req, true);
        await sql.begin(async (tx) => {
          await tx`select 1 from players where id = ${p.id} for update`;
          await leaveCrew(tx, p.id);
        });
        return [204];
      },
    },
    {
      method: 'POST', re: /^\/me\/crew\/invites$/,
      async run({ req }) {
        const p = await whoIs(req, true);
        const wait = limiter.hit('crewinv:' + p.id, 30, 3600000);
        if (wait) throw slowDown(wait, 'You sent a lot of invites. Try again later.');
        const body = await readJson(req, 2048);
        const [cm] = await sql`select crew_id from crew_members where player_id = ${p.id}`;
        if (!cm) throw new HttpError(409, 'no_crew', 'You are not in a crew.');
        let other = null;
        if (body && typeof body.id === 'string' && UUID_RE.test(body.id)) [other] = await sql`select id, name, banned from players where id = ${body.id}`;
        else if (body && typeof body.name === 'string' && body.name.trim()) {
          [other] = await sql`select id, name, banned from players where name_key = ${body.name.trim().toLowerCase().replace(/[ ._-]/g, '')}`;
        } else throw new HttpError(400, 'bad_request', 'Enter a driver name.');
        if (!other || other.banned) throw new HttpError(404, 'not_found', 'No driver with that name.');
        if (other.id === p.id) throw new HttpError(400, 'self', 'That is you.');
        const [theirs] = await sql`select crew_id from crew_members where player_id = ${other.id}`;
        if (theirs && theirs.crew_id === cm.crew_id) throw new HttpError(409, 'member', `${other.name} is already in your crew.`);
        const [{ n }] = await sql`select count(*)::int as n from crew_invites where crew_id = ${cm.crew_id}`;
        if (n >= CREW.invitesOpen) throw new HttpError(409, 'invites_full', 'Your crew has too many open invites.');
        await sql`insert into crew_invites (crew_id, player_id, by_id) values (${cm.crew_id}, ${other.id}, ${p.id}) on conflict do nothing`;
        return [200, { id: other.id, name: other.name }];
      },
    },
    {
      method: 'DELETE', re: /^\/me\/crew\/invites\/([0-9a-f-]{36})$/,
      async run({ req, m }) {
        const p = await whoIs(req, true);
        await sql`delete from crew_invites where crew_id = ${m[1]} and player_id = ${p.id}`;
        return [204];
      },
    },
    {
      method: 'DELETE', re: /^\/me\/crew\/members\/([0-9a-f-]{36})$/,
      async run({ req, m }) {
        const p = await whoIs(req, true);
        if (m[1] === p.id) throw new HttpError(400, 'self', 'Use Leave crew for yourself.');
        const [c] = await sql`select id from crews where owner_id = ${p.id}`;
        if (!c) throw new HttpError(403, 'not_owner', 'Only the crew owner can remove a member.');
        await sql`delete from crew_members where crew_id = ${c.id} and player_id = ${m[1]}`;
        return [200, { crew: await crewDetail(sql, c.id, p.id) }];
      },
    },
    // ---------------------------------------------------------------- weekend cups
    {
      method: 'GET', re: /^\/cups\/current$/,
      async run({ req }) {
        const p = await whoIs(req, false);
        const info = await cupInfo(sql, p ? p.id : null);
        const rows = await sql`
          select r.player_id, x.name, r.place, r.points from cup_results r join players x on x.id = r.player_id
          where r.weekend = ${info.weekend} and not x.banned order by r.place, r.points desc, r.created_at limit ${BOARD_SIZE}`;
        return [200, { ...info, entries: rows.map((r) => ({ name: r.name, place: r.place, points: r.points, trophy: cupTrophy(r.place), you: !!p && r.player_id === p.id })) }];
      },
    },
  ];

  return { routes, afterRace, welcome, rivalsAfter, rivalOf, challengeLap, recordCup, tagOf, checkAchievements, extrasOf, leaveCrew };
}

/** a paint job id of a car, or null (a claim's `paint`) */
export const paintOf = (carId, paintId) => {
  const car = Object.hasOwn(CAR_BY_ID, carId) ? CAR_BY_ID[carId] : null;
  return car && typeof paintId === 'string' && (car.paints || []).some((p) => p.id === paintId) ? paintId : null;
};
