// Toyz Race — the online API: player profiles, Time Trial leaderboards, multiplayer match history, cloud save, oil
// drops and the garage (docs/DATABASE.md, section 5).
//
// Plain node:http, no framework. server/standalone.js and the Vite dev / preview server mount it under /api when
// DATABASE_URL is set. Everything is JSON; a request that acts for a player carries `Authorization: Bearer <token>`.
//
//   GET    /api/status                      { ok, rulesets }
//   POST   /api/players        { name }     create a profile        -> { id, name, token }
//   POST   /api/login          { name, password }   sign in on this device  -> { id, name, token }
//   GET    /api/me                          the caller's profile    -> { id, name, createdAt, hasPassword }
//   PATCH  /api/me             { name }     rename                  -> { id, name }
//   DELETE /api/me                          delete the profile and its laps
//   PUT    /api/me/password    { password } set or change the password; signs every other device out -> { token }
//   DELETE /api/me/session                  sign this device out (only a profile with a password)
//   GET    /api/leaderboards/:trackId?class=Rookie|Amateur|Pro      -> { entries, me, total, ... }
//   POST   /api/laps           { trackId, ruleset, carId, lapMs, ghost, appVersion }  -> { kept, lapMs, rank, total }
//   GET    /api/laps/:id/ghost              the recording of one lap on a board
//   GET    /api/me/matches?before=          the caller's multiplayer races, 20 at a time
//   GET    /api/matches/:id                 the full standings of one race
//   GET    /api/me/save, PUT /api/me/save   cloud save: { progress }
//   GET    /api/me/garage                   oil drops, and per car what is bought and fitted
//   POST   /api/me/garage/buy  { carId, slot, id }   spend drops on a part, a power or a car's paint shop
//   PUT    /api/me/garage/:carId { build }  fit parts the player owns
//   POST   /api/me/claims      { claims }   drops for single-player races, reported by the game (capped a day)
//   GET    /api/me/friends                  friends and open requests, and players from the last races
//   POST   /api/me/friends     { name } | { id }   ask to be friends (or take their request)
//   DELETE /api/me/friends/:id              remove a friend, turn down or take back a request
//   ... and achievements, the collection book, rivals, ghost challenges, crews and weekend cups: server/extras.js
//
// Functions for the relay (server/relay.js), which writes multiplayer races: authenticate(token), recordMatch(result)
// and friendIds(playerId) (for online status, invites and parties).
//
// An error answers { error: 'code', message: 'Text for the player' } with a fitting status.

import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { connect, migrate } from './db.js';
import { checkName, nameKey, parseBlocklist } from './names.js';
import { checkPassword, hashPassword, verifyPassword } from './passwords.js';
import { checkLap } from './lapcheck.js';
import { createExtras, paintOf } from './extras.js';
import { TRACK_RULES } from '../src/tracks/rules.js';
import { CAR_BY_ID } from '../src/cars/defs.js';
import { buildFor, buyCheck, cleanOwned, notOwned, getPart, PARTS, SLOTS, POWER_IDS } from '../src/cars/tuning.js';
import { DROPS, matchDrops, cleanClaim, singleDrops } from '../src/online/rewards.js';
import {
  XP, STREAK_DROPS, STREAK_DAYS, levelOf, matchXp, ownedCosmetics, unlocksBetween, cleanLook, masteryOf, dailyChallenges,
  CHALLENGE_BY_ID, raceStats, cleanStats, STAT_KEYS, dayKey, seasonOf, seasonTier, seasonReward, SEASON_TIERS, SEASON_TIER_XP, eventOf,
  eventPoints, EVENT_BEST, EVENT_PER_DAY, RANK, tierOf, softReset, rankDeltas, COSMETIC_BY_ID,
} from '../src/online/career.js';

/** Rows on a board. */
export const BOARD_SIZE = 10;
const CLASSES = ['Rookie', 'Amateur', 'Pro'];
/** A lap with its recording: four minutes at 15 samples a second is about 230 KB of JSON. */
const MAX_LAP_BYTES = 400 * 1024;
/** A cloud save: the progress object is a few KB; this leaves room for years of play. */
const MAX_SAVE_BYTES = 64 * 1024;
const MATCH_PAGE = 20;
const DAY = (d = new Date()) => d.toISOString().slice(0, 10);

// Rate limits, kept in memory (one process serves the game, see docs/DATABASE.md section 7).
const DEFAULT_LIMITS = {
  ipPerMinute: 240, // every request, per address
  // Every player needs a name before multiplayer, and a room of friends or a classroom shares one address.
  profilesPerHour: 30, // profiles created, per address
  nameTriesPer10Min: 120, // names tried (create or rename), per address
  renamesPerHour: 5, // per profile
  loginsPer10Min: 30, // sign-ins tried, per address (a classroom shares one)
  loginFailsPerHour: 10, // wrong passwords, per name: what stops guessing from many addresses
  passwordsPerHour: 5, // passwords set or changed, per profile
  lapsPerMinute: 20, // per profile; one lap takes 13 seconds or more to drive
  ghostsPerMinute: 60, // per address
  buysPerMinute: 30, // garage purchases and changes, per profile
  savesPerMinute: 12, // cloud saves, per profile
  claimsPerMinute: 10, // single-player reward reports, per profile
  friendAddsPerHour: 40, // friend requests sent, per profile
  looksPerMinute: 30, // cosmetics changed, per profile
};
/** devices signed in to one profile at most; the one unused the longest goes */
export const TOKENS_MAX = 20;
/** friends and open requests one profile can have */
export const FRIENDS_MAX = 100;
/** players from the last races offered as friends */
const RECENT_MATCHES = 10;

class HttpError extends Error {
  /**
   * @param {number} status
   * @param {string} code
   * @param {string} message
   * @param {Record<string, any>} [extra] more fields for the answer
   * @param {Record<string, string>} [headers]
   */
  constructor(status, code, message, extra, headers) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
    this.headers = headers;
  }
}

/** Counts events per key in fixed windows. hit() returns 0 when the event is allowed, else the seconds to wait. */
function createLimiter() {
  /** @type {Map<string, { n: number, reset: number }>} */
  const seen = new Map();
  let sweepAt = 0;
  const entry = (key, windowMs, now) => {
    if (now > sweepAt) {
      for (const [k, v] of seen) if (v.reset <= now) seen.delete(k);
      sweepAt = now + 60000;
    }
    let e = seen.get(key);
    if (!e || e.reset <= now) {
      e = { n: 0, reset: now + windowMs };
      seen.set(key, e);
    }
    return e;
  };
  return {
    /** Count one event. */
    hit(key, max, windowMs, now = Date.now()) {
      const e = entry(key, windowMs, now);
      e.n++;
      return e.n <= max ? 0 : Math.max(1, Math.ceil((e.reset - now) / 1000));
    },
    /** Would another event be allowed? Counts nothing. */
    full(key, max, windowMs, now = Date.now()) {
      const e = entry(key, windowMs, now);
      return e.n < max ? 0 : Math.max(1, Math.ceil((e.reset - now) / 1000));
    },
  };
}

const isPrivateAddress = (a) => /^(::1$|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|f[cd][0-9a-f]{2}:|fe80:)/i.test(a);

/**
 * The address a request came from. Behind a reverse proxy (Coolify puts one in front of every app) the socket's
 * address is the proxy, and the real one is in X-Forwarded-For: each proxy adds the address it saw at the end, so the
 * entry `hops` from the end is the one written by the outermost proxy that is ours. The header is only believed
 * when the request really came from a private address, so a direct visitor cannot make one up.
 */
function clientAddress(req, hops) {
  const peer = String((req.socket && req.socket.remoteAddress) || '').replace(/^::ffff:/i, '');
  if (hops > 0 && isPrivateAddress(peer)) {
    const list = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (list.length) return list[Math.max(0, list.length - hops)].replace(/^::ffff:/i, '');
  }
  return peer || 'unknown';
}

function readJson(req, maxBytes) {
  return new Promise((resolve, reject) => {
    if (!/^application\/json\b/i.test(String(req.headers['content-type'] || ''))) {
      req.resume();
      reject(new HttpError(415, 'bad_request', 'The request has to be JSON.'));
      return;
    }
    const tooLarge = () => new HttpError(413, 'too_large', 'The request is too large.');
    /** @type {Buffer[]} */
    const chunks = [];
    let size = 0;
    let over = Number(req.headers['content-length']) > maxBytes;
    req.on('data', (c) => {
      size += c.length;
      if (size > maxBytes) over = true;
      if (!over) chunks.push(c);
      else if (size > maxBytes * 8) req.destroy(); // far past the limit: stop listening
      else chunks.length = 0; // let the rest drain so the answer can still be sent
    });
    req.on('end', () => {
      if (over) return reject(tooLarge());
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new HttpError(400, 'bad_request', 'The request is not valid JSON.'));
      }
    });
    req.on('error', () => reject(over ? tooLarge() : new HttpError(400, 'bad_request', 'The request was cut off.')));
  });
}

function send(req, res, status, body, headers) {
  if (res.headersSent) return;
  res.statusCode = status;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  for (const [k, v] of Object.entries(headers || {})) res.setHeader(k, v);
  if (body === undefined) {
    res.end();
    return;
  }
  let out = Buffer.from(JSON.stringify(body), 'utf8');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  // a ghost recording is 16 KB or more of digits: worth compressing
  if (out.length > 2048 && /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''))) {
    try {
      out = zlib.gzipSync(out);
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
    } catch {
      /* send it as it is */
    }
  }
  res.setHeader('Content-Length', out.length);
  res.end(req.method === 'HEAD' ? undefined : out);
}

const sha256 = (text) => crypto.createHash('sha256').update(text).digest();
const isUniqueViolation = (e) => !!e && e.code === '23505';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// the database is away: connection refused / reset / timed out, or PostgreSQL shutting down or starting up
const isDbDown = (e) => !!e && (/^(ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|CONNECT_TIMEOUT|CONNECTION_)/.test(String(e.code)) || /^(57P0|08)/.test(String(e.code)));

/** Path under the API, or null when the request is for something else. */
function apiRoute(req, base) {
  const url = String(req.originalUrl || req.url || '');
  const q = url.indexOf('?');
  const pathname = (q < 0 ? url : url.slice(0, q)).replace(/\/+$/, '');
  if (pathname !== base && !pathname.startsWith(base + '/')) return null;
  return { route: pathname.slice(base.length) || '/', query: new URLSearchParams(q < 0 ? '' : url.slice(q + 1)) };
}

/**
 * Answer for /api when no database is configured: a JSON 404, not the game's index.html.
 * Returns false when the request is not for the API.
 */
export function apiDisabled(req, res, { path: base = '/api' } = {}) {
  if (!apiRoute(req, base)) return false;
  req.resume();
  send(req, res, 404, { error: 'online_disabled', message: 'Leaderboards are not set up on this server.' });
  return true;
}

/**
 * @param {object} opts
 * @param {string} [opts.databaseUrl] postgres://… (or pass `sql`)
 * @param {import('postgres').Sql} [opts.sql] an open postgres.js connection (tests)
 * @param {string} [opts.path] default '/api'
 * @param {Partial<typeof DEFAULT_LIMITS>} [opts.limits]
 * @param {string} [opts.blocklist] more names to refuse, comma-separated (default: NAME_BLOCKLIST)
 * @param {number} [opts.proxyHops] reverse proxies in front of this server (default: API_PROXY_HOPS, else 1)
 * @param {{ info: Function, warn: Function, error: Function }} [opts.log]
 * @param {() => any} [opts.cupNow] the weekend cup of this moment (tests; default: src/online/extras.js cupOf)
 */
export function createApi(opts = {}) {
  const base = opts.path || '/api';
  const log = opts.log || console;
  const L = { ...DEFAULT_LIMITS, ...opts.limits };
  const sql = opts.sql || connect(opts.databaseUrl);
  const extraBlocked = parseBlocklist(opts.blocklist ?? process.env.NAME_BLOCKLIST);
  const envHops = Number(process.env.API_PROXY_HOPS);
  const hops = opts.proxyHops ?? (Number.isInteger(envHops) && envHops >= 0 ? envHops : 1);
  const limiter = createLimiter();
  const rulesets = Object.fromEntries(Object.entries(TRACK_RULES).map(([id, r]) => [id, r.ruleset]));

  let ready = false;
  let closed = false;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let retryTimer = null;

  /**
   * Connect and bring the schema up to date. Tries for `wait` ms (the database may still be starting), then gives
   * the caller its answer and keeps trying in the background: the game itself works without the database, so the
   * server should come up either way. Resolves true once the API is ready.
   */
  async function start({ wait = 20000, every = 2000 } = {}) {
    const until = Date.now() + wait;
    for (;;) {
      if (closed) return false;
      try {
        const applied = await migrate(sql);
        if (applied.length) log.info(`  database: applied ${applied.join(', ')}`);
        ready = true;
        return true;
      } catch (err) {
        if (Date.now() + every > until) {
          log.error(`  database: not ready (${(err && err.message) || err}). The API answers 503 until it is; trying again every 10 s.`);
          const again = () => {
            retryTimer = null;
            if (closed || ready) return;
            migrate(sql).then((applied) => {
              ready = true;
              log.info(`  database: ready${applied.length ? ` (applied ${applied.join(', ')})` : ''}`);
            }, () => {
              retryTimer = setTimeout(again, 10000);
              retryTimer.unref();
            });
          };
          retryTimer = setTimeout(again, 10000);
          retryTimer.unref();
          return false;
        }
        await new Promise((r) => setTimeout(r, every));
      }
    }
  }

  async function close() {
    closed = true;
    if (retryTimer) clearTimeout(retryTimer);
    if (!opts.sql) await sql.end({ timeout: 5 });
  }

  // ---------------------------------------------------------------- helpers
  /**
   * The profile a request acts for: the one whose device token it carries. `required`: answer 401 without a valid
   * token, 403 for a banned profile. The row also has `has_password`, and `token_hash` of the token that was sent.
   */
  async function whoIs(req, required) {
    const m = /^Bearer ([A-Za-z0-9_-]{20,128})$/.exec(String(req.headers.authorization || ''));
    const rows = m ? await sql`
      select p.id, p.name, p.banned, p.created_at, p.pass_hash is not null as has_password, t.token_hash
      from player_tokens t join players p on p.id = t.player_id where t.token_hash = ${sha256(m[1])}` : [];
    const player = rows[0] || null;
    if (!required) return player && !player.banned ? player : null;
    if (!player) throw new HttpError(401, 'unauthorized', m ? 'This device is not signed in to a profile any more.' : 'A profile is needed for this.');
    if (player.banned) throw new HttpError(403, 'banned', 'This profile has been blocked.');
    // "last seen", for the profile and for this device, at most once an hour; nobody waits for it
    sql`update players set last_seen_at = now() where id = ${player.id} and last_seen_at < now() - interval '1 hour'`.catch(() => {});
    sql`update player_tokens set last_used_at = now() where token_hash = ${player.token_hash} and last_used_at < now() - interval '1 hour'`.catch(() => {});
    return player;
  }

  /**
   * Sign one more device in to a profile, inside `tx`: makes its token and stores the hash. A profile keeps
   * TOKENS_MAX devices; past that the ones unused the longest are signed out. Returns the token, which is given to
   * the device once and never stored here.
   */
  async function issueToken(tx, playerId) {
    const token = crypto.randomBytes(32).toString('base64url');
    await tx`insert into player_tokens (token_hash, player_id) values (${sha256(token)}, ${playerId})`;
    await tx`
      delete from player_tokens where token_hash in (
        select token_hash from player_tokens where player_id = ${playerId}
        order by last_used_at desc, created_at desc offset ${TOKENS_MAX})`;
    return token;
  }

  /**
   * Pay `amount` drops to a player inside transaction `tx`, once per (reason, ref). With `cap`, no more than that is
   * paid from `reason` in one day (UTC). Returns what was paid (0 when it was paid before or the cap is reached).
   */
  async function grant(tx, playerId, amount, reason, ref, cap) {
    if (!(amount > 0)) return 0;
    await tx`select 1 from players where id = ${playerId} for update`; // one change of a balance at a time
    if (cap) {
      const [{ n }] = await tx`
        select coalesce(sum(amount), 0)::int as n from drop_events
        where player_id = ${playerId} and reason = ${reason} and created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'`;
      amount = Math.min(amount, cap - n);
      if (amount <= 0) return 0;
    }
    const ins = await tx`
      insert into drop_events (player_id, amount, reason, ref) values (${playerId}, ${amount}, ${reason}, ${ref})
      on conflict (player_id, reason, ref) do nothing returning id`;
    if (!ins.length) return 0;
    await tx`update players set drops = drops + ${amount} where id = ${playerId}`;
    return amount;
  }
  // ---------------------------------------------------------------- the career (src/online/career.js)
  /**
   * Pay XP inside `tx`, once per (reason, ref); with `cap`, at most that much from `reason` in one day (UTC). The same
   * XP goes to the season (paying the tiers it crosses) and, with `carId`, to that car's mastery. Returns what was paid.
   */
  async function giveXp(tx, playerId, amount, reason, ref, { cap = 0, carId = null } = {}) {
    if (!(amount > 0)) return 0;
    await tx`select 1 from players where id = ${playerId} for update`;
    if (cap) {
      const [{ n }] = await tx`
        select coalesce(sum(amount), 0)::int as n from xp_events
        where player_id = ${playerId} and reason = ${reason} and created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'`;
      amount = Math.min(amount, cap - n);
      if (amount <= 0) return 0;
    }
    const ins = await tx`
      insert into xp_events (player_id, amount, reason, ref) values (${playerId}, ${amount}, ${reason}, ${ref})
      on conflict (player_id, reason, ref) do nothing returning id`;
    if (!ins.length) return 0;
    await tx`update players set xp = xp + ${amount} where id = ${playerId}`;
    const season = seasonOf().n;
    const [sp] = await tx`
      insert into season_progress (player_id, season, xp) values (${playerId}, ${season}, ${amount})
      on conflict (player_id, season) do update set xp = season_progress.xp + excluded.xp returning xp`;
    for (let t = seasonTier(sp.xp - amount) + 1; t <= seasonTier(sp.xp); t++) {
      const rw = seasonReward(t);
      if (rw.kind === 'drops') await grant(tx, playerId, rw.drops, 'season', `${season}:${t}`);
      else {
        await tx`
          update players set cosmetics = jsonb_set(cosmetics, '{season}', coalesce(cosmetics->'season', '[]'::jsonb) || to_jsonb(${rw.id}::text))
          where id = ${playerId} and not (coalesce(cosmetics->'season', '[]'::jsonb) @> to_jsonb(${rw.id}::text))`;
      }
    }
    if (carId && Object.hasOwn(CAR_BY_ID, carId)) {
      await tx`
        insert into car_mastery (player_id, car_id, xp) values (${playerId}, ${carId}, ${amount})
        on conflict (player_id, car_id) do update set xp = car_mastery.xp + excluded.xp`;
    }
    return amount;
  }

  /**
   * Add one race's counters to today's challenges inside `tx`. Pays each challenge it completes, and on the day's
   * first completed challenge moves the streak (every 7th day pays a bonus). Returns { completed, streak }.
   */
  async function countChallenges(tx, playerId, stats) {
    const day = dayKey();
    const ids = dailyChallenges(day, playerId);
    // the player's row first, as every change to a player does (grant, giveXp): the relay saving a race and the
    // player's own claim can run at the same moment, and two different lock orders would deadlock
    await tx`select 1 from players where id = ${playerId} for update`;
    await tx`insert into challenge_days (player_id, day) values (${playerId}, ${day}) on conflict do nothing`;
    const [row] = await tx`select progress, done from challenge_days where player_id = ${playerId} and day = ${day} for update`;
    const progress = { ...(row.progress || {}) };
    const done = Array.isArray(row.done) ? row.done.slice() : [];
    const before = done.length;
    for (const k of STAT_KEYS) if (stats[k] > 0) progress[k] = (progress[k] | 0) + stats[k];
    const completed = [];
    for (const id of ids) {
      const c = CHALLENGE_BY_ID[id];
      if (done.includes(id) || (progress[c.stat] | 0) < c.goal) continue;
      done.push(id);
      completed.push({ id, text: c.text, xp: c.xp, drops: c.drops });
      await giveXp(tx, playerId, c.xp, 'challenge', `${day}:${id}`);
      await grant(tx, playerId, c.drops, 'challenge', `${day}:${id}`);
    }
    await tx`update challenge_days set progress = ${sql.json(progress)}, done = ${sql.json(done)} where player_id = ${playerId} and day = ${day}`;
    let streak = null;
    if (before === 0 && done.length > 0) {
      const [p] = await tx`
        update players set
          streak = case when streak_day = ${day}::date then streak when streak_day = ${day}::date - 1 then streak + 1 else 1 end,
          streak_day = ${day}::date
        where id = ${playerId} returning streak`;
      streak = { days: p.streak, bonus: false };
      if (p.streak > 0 && p.streak % STREAK_DAYS === 0) {
        streak.bonus = true;
        await giveXp(tx, playerId, XP.streak, 'streak', day);
        await grant(tx, playerId, STREAK_DROPS, 'streak', day);
      }
    }
    return { completed, streak };
  }

  /** a player's ranked row this season (a new season starts from last season's rating, soft reset) */
  async function rankedOf(q, playerId, season = seasonOf().n) {
    const [r] = await q`select rating, games, peak from ranked where player_id = ${playerId} and season = ${season}`;
    if (r) return { rating: r.rating, games: r.games, peak: r.peak };
    const [prev] = await q`select rating from ranked where player_id = ${playerId} and season < ${season} order by season desc limit 1`;
    const rating = prev ? softReset(prev.rating) : RANK.start;
    return { rating, games: 0, peak: rating };
  }

  /** what changed in a player's career inside `tx` since `xpBefore` (for the results screen) */
  async function careerNews(tx, playerId, xpBefore) {
    const [p] = await tx`select xp from players where id = ${playerId}`;
    const a = levelOf(xpBefore), b = levelOf(p ? Number(p.xp) : xpBefore);
    return {
      xp: b.total - a.total, total: b.total, level: b.level, into: b.into, need: b.need, levelBefore: a.level,
      unlocks: unlocksBetween(a.level, b.level).map((c) => ({ id: c.id, kind: c.kind, name: c.name })),
    };
  }
  const xpOf = async (q, playerId) => Number(((await q`select xp from players where id = ${playerId}`)[0] || { xp: 0 }).xp);

  /** the career screen: level, look, mastery, today's challenges, the streak, the season, ranked and the event */
  async function careerOf(q, playerId) {
    const [p] = await q`select xp, cosmetics, streak, streak_day from players where id = ${playerId}`;
    const lv = levelOf(Number(p.xp));
    const cos = p.cosmetics && typeof p.cosmetics === 'object' ? p.cosmetics : {};
    const owned = ownedCosmetics(lv.level, cos.season);
    const day = dayKey();
    const [cd] = await q`select progress, done from challenge_days where player_id = ${playerId} and day = ${day}`;
    const progress = (cd && cd.progress) || {};
    const done = (cd && cd.done) || [];
    const challenges = dailyChallenges(day, playerId).map((id) => {
      const c = CHALLENGE_BY_ID[id];
      return { id, text: c.text, goal: c.goal, progress: Math.min(c.goal, progress[c.stat] | 0), done: done.includes(id), xp: c.xp, drops: c.drops };
    });
    const last = p.streak_day ? dayKey(p.streak_day) : null;
    const yesterday = dayKey(new Date(Date.now() - 86400000));
    const streak = last === day || last === yesterday ? p.streak : 0;
    const mastery = {};
    for (const r of await q`select car_id, xp from car_mastery where player_id = ${playerId}`) if (Object.hasOwn(CAR_BY_ID, r.car_id)) mastery[r.car_id] = masteryOf(r.xp);
    const s = seasonOf();
    const [sp] = await q`select xp from season_progress where player_id = ${playerId} and season = ${s.n}`;
    const sxp = sp ? sp.xp : 0;
    const tier = seasonTier(sxp);
    const rk = await rankedOf(q, playerId, s.n);
    const t = tierOf(rk.rating, rk.games);
    const ev = eventOf();
    const [mine] = await q`
      select coalesce(sum(points), 0)::int as points, count(*)::int as races from (
        select points from event_results where week = ${ev.week} and player_id = ${playerId} order by points desc limit ${EVENT_BEST}) x`;
    return {
      level: lv,
      look: cleanLook(cos.look, owned),
      owned,
      mastery,
      today: { day, challenges, streak, streakDone: last === day },
      season: {
        n: s.n, start: new Date(s.start).toISOString(), end: new Date(s.end).toISOString(), xp: sxp, tier, tiers: SEASON_TIERS,
        tierXp: SEASON_TIER_XP, next: tier < SEASON_TIERS ? seasonReward(tier + 1) : null,
      },
      ranked: { season: s.n, rating: rk.rating, games: rk.games, peak: rk.peak, tier: t ? t.id : null, placementsLeft: Math.max(0, RANK.placements - rk.games) },
      event: { week: ev.week, trackId: ev.trackId, twist: ev.twist, end: new Date(ev.end).toISOString(), points: mine.points, races: mine.races },
    };
  }
  const balanceOf = async (q, playerId) => ((await q`select drops from players where id = ${playerId}`)[0] || { drops: 0 }).drops;

  /** The garage of a player: { carId: { owned, build } } for every car with something bought or fitted. */
  async function garageOf(q, playerId) {
    const rows = await q`select car_id, owned, build from garage where player_id = ${playerId}`;
    const cars = {};
    for (const r of rows) if (Object.hasOwn(CAR_BY_ID, r.car_id)) cars[r.car_id] = { owned: cleanOwned(r.owned), build: buildFor(r.car_id, r.build) };
    return cars;
  }

  function slowDown(seconds, message) {
    return new HttpError(429, 'slow_down', message || 'Too many requests. Try again in a moment.', { retryAfter: seconds }, { 'Retry-After': String(seconds) });
  }

  /** Hash or check a password. When too many are being worked out already, the caller is asked to wait. */
  async function checked(job) {
    try {
      return await job();
    } catch (e) {
      if (e && e.code === 'BUSY') throw slowDown(3, 'The server is busy. Try again in a moment.');
      throw e;
    }
  }

  /** A name from a request body, checked; counts the try against the address. */
  function nameFrom(body, ip) {
    const wait = limiter.hit('name:' + ip, L.nameTriesPer10Min, 600000);
    if (wait) throw slowDown(wait);
    const n = checkName(body && body.name, { extraBlocked });
    if (n.ok === false) throw new HttpError(400, 'bad_name', n.message, { reason: n.reason });
    return n;
  }

  /**
   * A track's board: every player's best lap in any car (or in one car class), fastest first. Returns the first
   * `top` rows, plus the row of `playerId` wherever it is. Laps with the same time rank in the order they were set.
   */
  function boardRows(trackId, ruleset, cls, playerId, top) {
    return sql`
      with best as (
        select distinct on (r.player_id) r.id, r.player_id, p.name, r.car_id, r.lap_ms, r.set_at
        from lap_records r join players p on p.id = r.player_id
        where r.track_id = ${trackId} and r.ruleset = ${ruleset} and not r.hidden and not p.banned
          and (${cls}::text is null or r.car_class = ${cls})
        order by r.player_id, r.lap_ms, r.set_at
      ), ranked as (
        select best.*, row_number() over (order by lap_ms, set_at, id) as pos, count(*) over () as total from best
      )
      select id, player_id, name, car_id, lap_ms, set_at, pos, total from ranked
      where pos <= ${top} or player_id = ${playerId}::uuid
      order by pos`;
  }

  // achievements, the collection book, rivals, ghost challenges, crews and cups (server/extras.js)
  const extras = createExtras({ sql, whoIs, grant, giveXp, limiter, L, HttpError, readJson, slowDown, extraBlocked, boardRows, BOARD_SIZE, cupNow: opts.cupNow });

  // ---------------------------------------------------------------- routes
  /** @type {{ method: string, re: RegExp, always?: boolean, run: (ctx: { req: any, m: RegExpExecArray, query: URLSearchParams, ip: string }) => Promise<[number, any?]> }[]} */
  const routes = [
    {
      method: 'GET', re: /^\/status$/, always: true,
      run: async () => [200, { ok: ready, rulesets, boardSize: BOARD_SIZE }],
    },
    {
      method: 'POST', re: /^\/players$/,
      async run({ req, ip }) {
        const key = 'new:' + ip;
        const full = limiter.full(key, L.profilesPerHour, 3600000);
        if (full) throw slowDown(full, 'Too many new profiles from this network. Try again later.');
        const n = nameFrom(await readJson(req, 4096), ip);
        try {
          const row = await sql.begin(async (tx) => {
            const [r] = await tx`insert into players (name, name_key) values (${n.name}, ${n.key}) returning id, name, created_at`;
            r.token = await issueToken(tx, r.id);
            r.drops = await grant(tx, r.id, DROPS.welcome, 'welcome', '');
            return r;
          });
          limiter.hit(key, L.profilesPerHour, 3600000); // only a profile that was made counts
          return [201, { id: row.id, name: row.name, createdAt: row.created_at, token: row.token, drops: row.drops, hasPassword: false }];
        } catch (e) {
          if (!isUniqueViolation(e)) throw e;
          // the game offers "is this you?" when the name's owner can sign in with a password
          const [owner] = await sql`select pass_hash is not null as has_password from players where name_key = ${n.key}`;
          throw new HttpError(409, 'name_taken', 'That name is taken. Pick another one.', { hasPassword: !!(owner && owner.has_password) });
        }
      },
    },
    {
      // Sign in on this device with the name and the password. The device gets a token of its own.
      method: 'POST', re: /^\/login$/,
      async run({ req, ip }) {
        const wait = limiter.hit('login:' + ip, L.loginsPer10Min, 600000);
        if (wait) throw slowDown(wait, 'Too many tries from this network. Wait a few minutes.');
        const body = await readJson(req, 4096);
        const key = nameKey(body && body.name);
        const password = body && typeof body.password === 'string' ? body.password : '';
        // one answer for a wrong password, a name nobody has and a profile without a password
        const wrong = () => new HttpError(401, 'wrong_password', 'That name and password do not match.');
        if (!key || !password || password.length > 512) throw wrong();
        const fails = 'loginfail:' + key;
        const full = limiter.full(fails, L.loginFailsPerHour, 3600000);
        if (full) throw slowDown(full, 'Too many wrong passwords for this name. Try again later.');
        const [p] = await sql`select id, name, banned, created_at, pass_hash, drops from players where name_key = ${key}`;
        if (!p || !p.pass_hash || !(await checked(() => verifyPassword(password, p.pass_hash)))) {
          limiter.hit(fails, L.loginFailsPerHour, 3600000); // only a wrong one counts
          throw wrong();
        }
        if (p.banned) throw new HttpError(403, 'banned', 'This profile has been blocked.');
        const token = await sql.begin((tx) => issueToken(tx, p.id));
        return [200, { id: p.id, name: p.name, createdAt: p.created_at, token, drops: p.drops, hasPassword: true }];
      },
    },
    {
      method: 'GET', re: /^\/me$/,
      async run({ req }) {
        const p = await whoIs(req, true);
        return [200, { id: p.id, name: p.name, createdAt: p.created_at, drops: await balanceOf(sql, p.id), hasPassword: p.has_password }];
      },
    },
    {
      method: 'PATCH', re: /^\/me$/,
      async run({ req, ip }) {
        const p = await whoIs(req, true);
        const key = 'rename:' + p.id;
        const full = limiter.full(key, L.renamesPerHour, 3600000);
        if (full) throw slowDown(full, 'You changed your name a few times already. Try again later.');
        const n = nameFrom(await readJson(req, 4096), ip);
        try {
          const [row] = await sql`update players set name = ${n.name}, name_key = ${n.key} where id = ${p.id} returning id, name`;
          if (n.name !== p.name) limiter.hit(key, L.renamesPerHour, 3600000);
          return [200, { id: row.id, name: row.name }];
        } catch (e) {
          if (isUniqueViolation(e)) throw new HttpError(409, 'name_taken', 'That name is taken. Pick another one.');
          throw e;
        }
      },
    },
    {
      method: 'DELETE', re: /^\/me$/,
      async run({ req }) {
        const p = await whoIs(req, true);
        await sql`delete from players where id = ${p.id}`; // the laps go with it (on delete cascade)
        return [204];
      },
    },
    {
      // Set the password, or change it. The token is enough: a player who forgot the password sets a new one on a
      // device that is still signed in. Every other device is signed out, and so is any device link handed out
      // before; this device gets a new token.
      method: 'PUT', re: /^\/me\/password$/,
      async run({ req }) {
        const p = await whoIs(req, true);
        const key = 'pass:' + p.id;
        const full = limiter.full(key, L.passwordsPerHour, 3600000);
        if (full) throw slowDown(full, 'You changed your password a few times already. Try again later.');
        const body = await readJson(req, 4096);
        const c = checkPassword(body && body.password, { name: p.name });
        if (c.ok === false) throw new HttpError(400, 'bad_password', c.message, { reason: c.reason });
        const hash = await checked(() => hashPassword(c.password));
        const token = await sql.begin(async (tx) => {
          await tx`update players set pass_hash = ${hash} where id = ${p.id}`;
          await tx`delete from player_tokens where player_id = ${p.id}`;
          return issueToken(tx, p.id);
        });
        limiter.hit(key, L.passwordsPerHour, 3600000); // only a password that was saved counts
        return [200, { token, hasPassword: true }];
      },
    },
    {
      // Sign this device out. Refused for a profile without a password: nothing could open it again.
      method: 'DELETE', re: /^\/me\/session$/,
      async run({ req }) {
        const p = await whoIs(req, true);
        if (!p.has_password) throw new HttpError(409, 'no_password', 'Add a password first, so you can sign in again.');
        await sql`delete from player_tokens where token_hash = ${p.token_hash}`;
        return [204];
      },
    },
    {
      method: 'GET', re: /^\/leaderboards\/([a-z0-9_-]{1,32})$/,
      async run({ req, m, query }) {
        const trackId = m[1];
        if (!Object.hasOwn(TRACK_RULES, trackId)) throw new HttpError(404, 'unknown_track', 'Unknown track.');
        const want = query.get('class');
        const cls = !want || want === 'all' ? null : want;
        if (cls && !CLASSES.includes(cls)) throw new HttpError(400, 'bad_request', 'Unknown car class.');
        const me = await whoIs(req, false);
        const ruleset = TRACK_RULES[trackId].ruleset;
        const rows = await boardRows(trackId, ruleset, cls, me ? me.id : null, BOARD_SIZE);
        const entry = (r) => ({ rank: Number(r.pos), lapId: Number(r.id), name: r.name, carId: r.car_id, lapMs: r.lap_ms, setAt: r.set_at, you: !!me && r.player_id === me.id });
        const mine = me ? rows.find((r) => r.player_id === me.id) : null;
        return [200, {
          trackId, ruleset, class: cls,
          total: rows.length ? Number(rows[0].total) : 0,
          entries: rows.filter((r) => Number(r.pos) <= BOARD_SIZE).map(entry),
          me: mine ? entry(mine) : null,
        }];
      },
    },
    {
      method: 'POST', re: /^\/laps$/,
      async run({ req }) {
        const p = await whoIs(req, true);
        const wait = limiter.hit('lap:' + p.id, L.lapsPerMinute, 60000);
        if (wait) throw slowDown(wait);
        const body = await readJson(req, MAX_LAP_BYTES);
        const c = checkLap(body);
        if (c.ok === false) throw new HttpError(c.status, c.error, c.message, { reason: c.reason, current: c.current });
        const { lap } = c;
        const version = typeof body.appVersion === 'string' ? body.appVersion.slice(0, 40) : null;
        const [before] = await boardRows(lap.trackId, lap.ruleset, null, p.id, 0);
        // kept only when it is faster than the lap this player already has for this car
        const kept = await sql`
          insert into lap_records (player_id, track_id, ruleset, car_id, car_class, lap_ms, ghost, app_version)
          values (${p.id}, ${lap.trackId}, ${lap.ruleset}, ${lap.carId}, ${lap.carClass}, ${lap.lapMs}, ${sql.json(lap.ghost)}, ${version})
          on conflict (player_id, track_id, ruleset, car_id) do update
            set lap_ms = excluded.lap_ms, ghost = excluded.ghost, car_class = excluded.car_class,
                app_version = excluded.app_version, set_at = now()
            where excluded.lap_ms < lap_records.lap_ms
          returning id`;
        const [row] = await sql`
          select id, lap_ms from lap_records
          where player_id = ${p.id} and track_id = ${lap.trackId} and ruleset = ${lap.ruleset} and car_id = ${lap.carId}`;
        const [mine] = await boardRows(lap.trackId, lap.ruleset, null, p.id, 0);
        // progress on the board pays drops: a better lap (once a track a day), the top 10 and first place (once each)
        const drops = { earned: 0, why: /** @type {string[]} */ ([]), balance: 0 };
        if (mine && kept.length && (!before || mine.lap_ms < before.lap_ms)) {
          const rank = Number(mine.pos), was = before ? Number(before.pos) : Infinity;
          const tr = `${lap.trackId}:${lap.ruleset}`;
          await sql.begin(async (tx) => {
            const pay = async (n, reason, ref) => { const got = await grant(tx, p.id, n, reason, ref); if (got) { drops.earned += got; drops.why.push(reason); } };
            await pay(DROPS.pb, 'pb', `${lap.trackId}:${DAY()}`);
            if (rank <= BOARD_SIZE && was > BOARD_SIZE) await pay(DROPS.top10, 'top10', tr);
            if (rank === 1 && was !== 1) await pay(DROPS.record, 'record', tr);
          });
        }
        drops.balance = await balanceOf(sql, p.id);
        // a lap driven against a friend's "beat my lap" link
        const challenge = await extras.challengeLap(p, body.challenge, lap, mine);
        return [200, {
          challenge,
          kept: kept.length > 0,
          lapId: Number(row.id),
          lapMs: row.lap_ms, // this player's best lap in this car
          bestMs: mine ? mine.lap_ms : null, // ... and in any car: the one on the board
          rank: mine ? Number(mine.pos) : null,
          total: mine ? Number(mine.total) : null,
          drops,
        }];
      },
    },
    {
      method: 'GET', re: /^\/laps\/(\d{1,15})\/ghost$/,
      async run({ m, ip }) {
        const wait = limiter.hit('ghost:' + ip, L.ghostsPerMinute, 60000);
        if (wait) throw slowDown(wait);
        const [r] = await sql`
          select r.id, r.track_id, r.ruleset, r.car_id, r.lap_ms, r.ghost, p.name
          from lap_records r join players p on p.id = r.player_id
          where r.id = ${m[1]}::bigint and not r.hidden and not p.banned and r.ghost is not null`;
        if (!r) throw new HttpError(404, 'not_found', 'That lap is no longer on the board.');
        return [200, { lapId: Number(r.id), trackId: r.track_id, ruleset: r.ruleset, carId: r.car_id, name: r.name, lapMs: r.lap_ms, ghost: r.ghost }];
      },
    },
    // ---------------------------------------------------------------- match history (phase 2)
    {
      method: 'GET', re: /^\/me\/matches$/,
      async run({ req, query }) {
        const p = await whoIs(req, true);
        const before = /^\d{1,15}$/.test(query.get('before') || '') ? query.get('before') : null;
        const rows = await sql`
          select m.id, m.track_id, m.laps, m.ended_at, e.position, e.car_id, e.finished, e.estimated, e.finish_ms, e.best_lap_ms,
                 (select count(*) from match_entries x where x.match_id = m.id)::int as cars,
                 (select count(*) from match_entries x where x.match_id = m.id and not x.is_bot)::int as humans,
                 (select min(x.best_lap_ms) from match_entries x where x.match_id = m.id) as fastest_lap_ms,
                 (select d.amount from drop_events d where d.player_id = e.player_id and d.reason = 'match' and d.ref = m.id::text) as drops
          from match_entries e join matches m on m.id = e.match_id
          where e.player_id = ${p.id} and (${before}::bigint is null or m.id < ${before}::bigint)
          order by m.id desc
          limit ${MATCH_PAGE + 1}`;
        const list = rows.slice(0, MATCH_PAGE).map((r) => ({
          id: Number(r.id), trackId: r.track_id, laps: r.laps, endedAt: r.ended_at, position: r.position, cars: r.cars, humans: r.humans,
          carId: r.car_id, finished: r.finished, estimated: r.estimated, finishMs: r.finish_ms, bestLapMs: r.best_lap_ms,
          fastestLapMs: r.fastest_lap_ms, drops: r.drops || 0,
        }));
        return [200, { matches: list, more: rows.length > MATCH_PAGE }];
      },
    },
    {
      method: 'GET', re: /^\/matches\/(\d{1,15})$/,
      async run({ req, m }) {
        const me = await whoIs(req, false);
        const [match] = await sql`select id, track_id, laps, difficulty, started_at, ended_at from matches where id = ${m[1]}::bigint`;
        if (!match) throw new HttpError(404, 'not_found', 'That race is not in the history.');
        const rows = await sql`select * from match_entries where match_id = ${match.id} order by position`;
        return [200, {
          id: Number(match.id), trackId: match.track_id, laps: match.laps, difficulty: match.difficulty,
          startedAt: match.started_at, endedAt: match.ended_at,
          entries: rows.map((r) => ({
            position: r.position, name: r.name, isBot: r.is_bot, carId: r.car_id, finished: r.finished, estimated: r.estimated,
            finishMs: r.finish_ms, bestLapMs: r.best_lap_ms, lapsDone: r.laps_done, you: !!me && r.player_id === me.id,
          })),
        }];
      },
    },
    // ---------------------------------------------------------------- friends
    {
      method: 'GET', re: /^\/me\/friends$/,
      async run({ req }) {
        const p = await whoIs(req, true);
        const friends = await sql`
          select f.friend_id as id, x.name, f.state from friend_links f join players x on x.id = f.friend_id
          where f.player_id = ${p.id} and not x.banned order by f.state = 'received' desc, lower(x.name)`;
        // the humans of the last races, who are not on the list yet
        const recent = await sql`
          select distinct on (e.player_id) e.player_id as id, x.name, m.id as match_id
          from (select match_id from match_entries where player_id = ${p.id} order by match_id desc limit ${RECENT_MATCHES}) mine
          join matches m on m.id = mine.match_id
          join match_entries e on e.match_id = m.id
          join players x on x.id = e.player_id
          where e.player_id <> ${p.id} and not x.banned
            and not exists (select 1 from friend_links f where f.player_id = ${p.id} and f.friend_id = e.player_id)
          order by e.player_id, m.id desc`;
        recent.sort((a, b) => Number(b.match_id) - Number(a.match_id));
        return [200, { friends: friends.map((r) => ({ id: r.id, name: r.name, state: r.state })), recent: recent.slice(0, 20).map((r) => ({ id: r.id, name: r.name })) }];
      },
    },
    {
      method: 'POST', re: /^\/me\/friends$/,
      async run({ req }) {
        const p = await whoIs(req, true);
        const body = await readJson(req, 4096);
        let other = null;
        if (body && typeof body.id === 'string' && UUID_RE.test(body.id)) {
          [other] = await sql`select id, name, banned from players where id = ${body.id}`;
        } else if (body && typeof body.name === 'string' && body.name.trim()) {
          const key = body.name.trim().toLowerCase().replace(/[ ._-]/g, '');
          [other] = await sql`select id, name, banned from players where name_key = ${key}`;
        } else throw new HttpError(400, 'bad_request', 'Enter a driver name.');
        if (!other || other.banned) throw new HttpError(404, 'not_found', 'No driver with that name.');
        if (other.id === p.id) throw new HttpError(400, 'self', 'That is you.');
        const out = await sql.begin(async (tx) => {
          await tx`select 1 from players where id in (${p.id}, ${other.id}) for update`; // one change of a link at a time
          const [mine] = await tx`select state from friend_links where player_id = ${p.id} and friend_id = ${other.id}`;
          if (mine && mine.state === 'friends') return { state: 'friends' };
          if (mine && mine.state === 'sent') return { state: 'sent' };
          if (mine && mine.state === 'received') {
            // they asked first: this takes it
            await tx`update friend_links set state = 'friends' where (player_id = ${p.id} and friend_id = ${other.id}) or (player_id = ${other.id} and friend_id = ${p.id})`;
            return { state: 'friends' };
          }
          const wait = limiter.hit('friend:' + p.id, L.friendAddsPerHour, 3600000);
          if (wait) throw slowDown(wait, 'You sent a lot of friend requests. Try again later.');
          const [{ n }] = await tx`select count(*)::int as n from friend_links where player_id = ${p.id}`;
          const [{ m: theirs }] = await tx`select count(*)::int as m from friend_links where player_id = ${other.id}`;
          if (n >= FRIENDS_MAX || theirs >= FRIENDS_MAX) throw new HttpError(409, 'friends_full', `A friend list holds ${FRIENDS_MAX} drivers at most.`);
          await tx`insert into friend_links (player_id, friend_id, state) values (${p.id}, ${other.id}, 'sent'), (${other.id}, ${p.id}, 'received')`;
          return { state: 'sent' };
        });
        return [200, { id: other.id, name: other.name, state: out.state }];
      },
    },
    {
      method: 'DELETE', re: /^\/me\/friends\/([0-9a-f-]{36})$/,
      async run({ req, m }) {
        const p = await whoIs(req, true);
        await sql`delete from friend_links where (player_id = ${p.id} and friend_id = ${m[1]}) or (player_id = ${m[1]} and friend_id = ${p.id})`;
        return [204];
      },
    },
    // ---------------------------------------------------------------- cloud save (phase 3)
    {
      method: 'GET', re: /^\/me\/save$/,
      async run({ req }) {
        const p = await whoIs(req, true);
        const [r] = await sql`select progress, updated_at from player_saves where player_id = ${p.id}`;
        return [200, { progress: r ? r.progress : null, updatedAt: r ? r.updated_at : null }];
      },
    },
    {
      method: 'PUT', re: /^\/me\/save$/,
      async run({ req }) {
        const p = await whoIs(req, true);
        const wait = limiter.hit('save:' + p.id, L.savesPerMinute, 60000);
        if (wait) throw slowDown(wait);
        const body = await readJson(req, MAX_SAVE_BYTES);
        const prog = body && body.progress;
        if (!prog || typeof prog !== 'object' || Array.isArray(prog)) throw new HttpError(400, 'bad_request', 'A save needs a progress object.');
        const [r] = await sql`
          insert into player_saves (player_id, progress) values (${p.id}, ${sql.json(prog)})
          on conflict (player_id) do update set progress = excluded.progress, updated_at = now()
          returning updated_at`;
        return [200, { updatedAt: r.updated_at }];
      },
    },
    // ---------------------------------------------------------------- oil drops and the garage (phase 4)
    {
      method: 'GET', re: /^\/me\/garage$/,
      async run({ req }) {
        const p = await whoIs(req, true);
        const [v] = await sql`select paint_vouchers from players where id = ${p.id}`;
        return [200, { drops: await balanceOf(sql, p.id), cars: await garageOf(sql, p.id), paintVouchers: v ? v.paint_vouchers : 0 }];
      },
    },
    {
      method: 'POST', re: /^\/me\/garage\/buy$/,
      async run({ req }) {
        const p = await whoIs(req, true);
        const wait = limiter.hit('buy:' + p.id, L.buysPerMinute, 60000);
        if (wait) throw slowDown(wait);
        const body = await readJson(req, 4096);
        const carId = String((body && body.carId) || '');
        const slot = String((body && body.slot) || '');
        const id = String((body && body.id) || '');
        if (!Object.hasOwn(CAR_BY_ID, carId)) throw new HttpError(400, 'bad_request', 'Unknown car.');
        if (slot !== 'paint' && slot !== 'power' && !SLOTS.includes(/** @type {any} */ (slot))) throw new HttpError(400, 'bad_request', 'Unknown part.');
        return sql.begin(async (tx) => {
          const [pl] = await tx`select drops, paint_vouchers from players where id = ${p.id} for update`;
          const [g] = await tx`select owned, build from garage where player_id = ${p.id} and car_id = ${carId}`;
          const owned = cleanOwned(g ? g.owned : null);
          const can = buyCheck(owned, slot, id, carId);
          // a free paint shop from the welcome-back gift
          const voucher = can.ok !== false && slot === 'paint' && pl.paint_vouchers > 0;
          if (voucher) can.price = 0;
          if (can.ok === false) {
            if (can.reason === 'owned') throw new HttpError(409, 'owned', 'You already have that.');
            if (can.reason === 'needs') throw new HttpError(409, 'needs_part', `Buy ${getPart(slot, can.needs).name} first.`, { needs: can.needs });
            throw new HttpError(400, 'bad_request', 'Unknown part.');
          }
          if (pl.drops < can.price) throw new HttpError(409, 'not_enough', `That costs ${can.price} oil drops. You have ${pl.drops}.`, { price: can.price, drops: pl.drops });
          const next = slot === 'paint' ? { ...owned, paint: true }
            : slot === 'power' ? { ...owned, power: POWER_IDS.slice(1).filter((x) => x === id || owned.power.includes(x)) }
            : { ...owned, [slot]: PARTS[slot].slice(1).map((x) => x.id).filter((x) => x === id || owned[slot].includes(x)) };
          await tx`insert into drop_events (player_id, amount, reason, ref) values (${p.id}, ${-can.price}, 'buy', ${`${carId}:${slot}:${slot === 'paint' ? 'shop' : id}`})`;
          const [left] = await tx`
            update players set drops = drops - ${can.price}, paint_vouchers = paint_vouchers - ${voucher ? 1 : 0} where id = ${p.id}
            returning drops, paint_vouchers`;
          await tx`
            insert into garage (player_id, car_id, owned) values (${p.id}, ${carId}, ${tx.json(next)})
            on conflict (player_id, car_id) do update set owned = excluded.owned, updated_at = now()`;
          return [200, { drops: left.drops, price: can.price, carId, paintVouchers: left.paint_vouchers, car: { owned: cleanOwned(next), build: buildFor(carId, g ? g.build : null) } }];
        });
      },
    },
    {
      method: 'PUT', re: /^\/me\/garage\/([a-z0-9_-]{1,32})$/,
      async run({ req, m }) {
        const p = await whoIs(req, true);
        const carId = m[1];
        if (!Object.hasOwn(CAR_BY_ID, carId)) throw new HttpError(404, 'not_found', 'Unknown car.');
        const wait = limiter.hit('buy:' + p.id, L.buysPerMinute, 60000);
        if (wait) throw slowDown(wait);
        const body = await readJson(req, 4096);
        const build = buildFor(carId, body && body.build);
        const [g] = await sql`select owned from garage where player_id = ${p.id} and car_id = ${carId}`;
        const owned = cleanOwned(g ? g.owned : null);
        const missing = notOwned(owned, build, carId);
        if (missing) throw new HttpError(409, 'not_owned', 'Buy that part first.', { missing });
        await sql`
          insert into garage (player_id, car_id, build) values (${p.id}, ${carId}, ${sql.json(build)})
          on conflict (player_id, car_id) do update set build = excluded.build, updated_at = now()`;
        return [200, { carId, car: { owned, build } }];
      },
    },
    {
      method: 'POST', re: /^\/me\/claims$/,
      async run({ req }) {
        const p = await whoIs(req, true);
        const wait = limiter.hit('claim:' + p.id, L.claimsPerMinute, 60000);
        if (wait) throw slowDown(wait);
        const body = await readJson(req, 16384);
        const list = (Array.isArray(body && body.claims) ? body.claims : []).slice(0, 20).map(cleanClaim).filter(Boolean);
        let earned = 0;
        /** @type {string[]} */
        const done = [];
        const ev = eventOf();
        /** @type {any} */
        let news = null;
        const challenges = [];
        let streak = null;
        /** @type {any[]} */
        const achievements = [];
        /** @type {any[]} */
        const collected = [];
        let welcomeBack = null, crewPts = 0;
        await sql.begin(async (tx) => {
          await tx`select 1 from players where id = ${p.id} for update`; // see countChallenges: the row comes first
          const xpBefore = await xpOf(tx, p.id);
          for (const c of list) {
            // a claim settled before changes nothing (the game sends a claim again until it hears back)
            const [seen] = await tx`select 1 as x from drop_events where player_id = ${p.id} and reason = 'claim' and ref = ${c.id}`;
            if (seen) { done.push(c.id); continue; }
            await tx`insert into drop_events (player_id, amount, reason, ref) values (${p.id}, 0, 'claim', ${c.id})`;
            earned += await grant(tx, p.id, singleDrops(c), 'single', c.id, DROPS.cap.single);
            const mp = c.mode === 'mp';
            const carId = c.carId && Object.hasOwn(CAR_BY_ID, c.carId) ? c.carId : null;
            if (!mp) {
              let xp = 0;
              if (c.finished) xp += ['race', 'championship', 'elimination', 'battle'].includes(c.mode) ? XP.single[Math.min(XP.single.length, c.total > 1 ? c.position : XP.single.length) - 1] : XP.session;
              if (c.medal) xp += XP.medal;
              // back after days away: this race pays double, and a free paint shop comes with it
              if (c.finished && xp > 0 && (await extras.welcome(tx, p.id)).due) {
                welcomeBack = { bonusXp: await giveXp(tx, p.id, xp, 'welcome', c.id), paint: true };
              }
              await giveXp(tx, p.id, xp, 'single', c.id, { cap: XP.cap.single, carId });
            }
            // the weekly event: a finished 3-lap race on its track, at most EVENT_PER_DAY a day
            let isEvent = false;
            if (c.event && c.mode === 'race' && c.finished && c.trackId === ev.trackId) {
              const [{ n }] = await tx`
                select count(*)::int as n from event_results
                where player_id = ${p.id} and created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'`;
              if (n < EVENT_PER_DAY) {
                const ins = await tx`
                  insert into event_results (player_id, week, points, ref) values (${p.id}, ${ev.week}, ${eventPoints(c.position, c.finished)}, ${c.id})
                  on conflict do nothing returning id`;
                isEvent = ins.length > 0;
              }
            }
            // multiplayer places are counted from the relay's result (recordMatch): an 'mp' claim adds only its counters
            const stats = raceStats({ finished: !mp && c.finished, position: c.position, total: c.total, event: isEvent, stats: cleanStats(c.stats) });
            const r = await countChallenges(tx, p.id, stats);
            challenges.push(...r.completed);
            if (r.streak) streak = r.streak;
            // lifetime counters, the collection book, crew points and achievements (an online race's place was counted
            // from the relay's result: its own report adds the rest)
            const x = await extras.afterRace(tx, p.id, {
              finished: c.finished, position: c.position, total: c.total, mp: false, placeCounted: mp, conditions: c.conditions, mirror: c.mirror,
              battle: c.mode === 'battle', event: isEvent, stats: cleanStats(c.stats), carId, paintId: c.finished ? paintOf(carId, c.paint) : null, trackId: c.trackId,
            });
            achievements.push(...x.achievements);
            if (x.collection) collected.push(x.collection);
            if (x.crew) crewPts += x.crew.points;
            done.push(c.id); // a claim past the day's cap is settled too: it pays nothing
          }
          news = await careerNews(tx, p.id, xpBefore);
        });
        return [200, {
          earned, drops: await balanceOf(sql, p.id), settled: done,
          career: { ...news, challenges, streak, achievements, collection: collected, welcomeBack, crewPoints: crewPts },
        }];
      },
    },
    {
      method: 'GET', re: /^\/me\/career$/,
      async run({ req }) {
        const p = await whoIs(req, true);
        return [200, await careerOf(sql, p.id)];
      },
    },
    {
      method: 'PUT', re: /^\/me\/look$/,
      async run({ req }) {
        const p = await whoIs(req, true);
        const wait = limiter.hit('look:' + p.id, L.looksPerMinute, 60000);
        if (wait) throw slowDown(wait);
        const body = await readJson(req, 2048);
        const [row] = await sql`select xp, cosmetics from players where id = ${p.id}`;
        const cos = row.cosmetics && typeof row.cosmetics === 'object' ? row.cosmetics : {};
        const owned = ownedCosmetics(levelOf(Number(row.xp)).level, cos.season);
        const raw = body && body.look && typeof body.look === 'object' ? body.look : {};
        for (const [kind, id] of Object.entries(raw)) {
          if (id == null || typeof id !== 'string') continue;
          const c = COSMETIC_BY_ID[id];
          if (!c || c.kind !== kind) throw new HttpError(400, 'bad_request', 'That is not a ' + kind + '.');
          if (!owned.includes(id)) throw new HttpError(409, 'locked', c.name + ' is not unlocked yet.', { id });
        }
        const look = cleanLook({ ...cleanLook(cos.look, owned), ...raw }, owned);
        await sql`update players set cosmetics = jsonb_set(cosmetics, '{look}', ${sql.json(look)}) where id = ${p.id}`;
        return [200, { look }];
      },
    },
    {
      method: 'GET', re: /^\/events\/current$/,
      async run({ req }) {
        const p = await whoIs(req, false);
        const ev = eventOf();
        const rows = await sql`
          with best as (
            select player_id, points, row_number() over (partition by player_id order by points desc, id) as rn
            from event_results where week = ${ev.week}),
          total as (select player_id, sum(points)::int as points, count(*)::int as races from best where rn <= ${EVENT_BEST} group by player_id)
          select t.player_id, pl.name, t.points, t.races, rank() over (order by t.points desc)::int as rank
          from total t join players pl on pl.id = t.player_id where not pl.banned
          order by t.points desc, pl.name limit 50`;
        const entries = rows.slice(0, BOARD_SIZE).map((r) => ({ rank: r.rank, name: r.name, points: r.points, races: r.races, you: !!p && r.player_id === p.id }));
        const own = p ? rows.find((r) => r.player_id === p.id) : null;
        return [200, {
          week: ev.week, trackId: ev.trackId, twist: ev.twist, start: new Date(ev.start).toISOString(), end: new Date(ev.end).toISOString(),
          entries, me: own && !entries.some((e) => e.you) ? { rank: own.rank, name: own.name, points: own.points, races: own.races, you: true } : null,
        }];
      },
    },
    ...extras.routes,
    {
      method: 'GET', re: /^\/ranked\/top$/,
      async run({ req }) {
        const p = await whoIs(req, false);
        const season = seasonOf().n;
        const rows = await sql`
          select r.player_id, pl.name, r.rating, r.games, rank() over (order by r.rating desc)::int as rank
          from ranked r join players pl on pl.id = r.player_id
          where r.season = ${season} and r.games >= ${RANK.placements} and not pl.banned
          order by r.rating desc limit ${BOARD_SIZE}`;
        const entries = rows.map((r) => ({ rank: r.rank, name: r.name, rating: r.rating, tier: (tierOf(r.rating, r.games) || { id: null }).id, you: !!p && r.player_id === p.id }));
        return [200, { season, entries }];
      },
    },
  ];

  // ---------------------------------------------------------------- for the relay
  /** The ids of a player's friends (both sides agreed), for the relay's online status, invites and parties. */
  async function friendIds(playerId) {
    if (!ready || typeof playerId !== 'string' || !UUID_RE.test(playerId)) return [];
    const rows = await sql`select friend_id from friend_links where player_id = ${playerId} and state = 'friends'`;
    return rows.map((r) => r.friend_id);
  }

  /** A player's ranked rating this season, for matching in Ranked (the start rating without a profile row). */
  async function ratingOf(playerId) {
    if (!ready || typeof playerId !== 'string' || !UUID_RE.test(playerId)) return RANK.start;
    return (await rankedOf(sql, playerId)).rating;
  }

  /** The profile behind a token, for a player joining a multiplayer room: { id, name }, or null. */
  async function authenticate(token) {
    if (!ready || typeof token !== 'string' || !/^[A-Za-z0-9_-]{20,128}$/.test(token)) return null;
    const [r] = await sql`
      select p.id, p.name from player_tokens t join players p on p.id = t.player_id
      where t.token_hash = ${sha256(token)} and not p.banned`;
    return r ? { id: r.id, name: r.name, tag: await extras.tagOf(r.id) } : null;
  }

  /**
   * Save one multiplayer race and pay its drops. Called by the relay when a host reports the result of a race it
   * locked. `entries` are the cars in finishing order; `playerId` is set only for a human the relay saw join with a
   * valid token. Returns { matchId, rewards: [{ playerId, drops, balance }] }, or null when it could not be saved.
   * `ranked`: a Ranked room's race (ratings move when two or more people raced).
   * @param {{ roomCode: string, startedAt: Date, trackId: string, laps: number, difficulty: number, hostId?: string | null, ranked?: boolean, mode?: string,
   *   entries: { playerId?: string | null, name: string, isBot: boolean, carId: string, finished: boolean, estimated?: boolean,
   *   finishMs?: number | null, bestLapMs?: number | null, lapsDone?: number }[] }} r
   */
  async function recordMatch(r) {
    if (!ready || !r || !Array.isArray(r.entries) || !r.entries.length) return null;
    const int = (v, lo, hi) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : null);
    const trackId = String(r.trackId || '').slice(0, 32);
    const laps = int(r.laps, 1, 99) || 1;
    const started = r.startedAt instanceof Date && !isNaN(r.startedAt.getTime()) ? r.startedAt : new Date();
    const seen = new Set();
    const entries = r.entries.slice(0, 12).map((e, i) => {
      const pid = typeof e.playerId === 'string' && !seen.has(e.playerId) ? e.playerId : null;
      if (pid) seen.add(pid);
      return {
        position: i + 1, playerId: pid, name: String(e.name || 'Racer').slice(0, 24), isBot: !!e.isBot,
        carId: String(e.carId || '').slice(0, 32), finished: !!e.finished, estimated: !!e.estimated,
        finishMs: int(e.finishMs, 0, 2147483647), bestLapMs: int(e.bestLapMs, 0, 2147483647), lapsDone: int(e.lapsDone, 0, 999) || 0,
      };
    });
    const humans = entries.filter((e) => !e.isBot).length;
    // drops only for a real race: other people in it, and long enough to have been driven
    const battle = r.mode === 'battle';
    // (a battle has no laps: it pays once it lasted as long as two laps would)
    const pays = humans >= DROPS.matchHumans && Date.now() - started.getTime() >= (battle ? 2 : laps) * DROPS.matchMsPerLap;
    return sql.begin(async (tx) => {
      // every player of the race locked up front, in one order (see countChallenges)
      const ids = [...seen].sort();
      if (ids.length) await tx`select 1 from players where id = any(${ids}::uuid[]) order by id for update`;
      const [m] = await tx`
        insert into matches (room_code, track_id, laps, difficulty, host_id, started_at, mode)
        values (${String(r.roomCode || '').slice(0, 8)}, ${trackId}, ${laps}, ${int(r.difficulty, 0, 9) || 0}, ${r.hostId || null}, ${started}, ${battle ? 'battle' : 'race'})
        returning id`;
      for (const e of entries) {
        await tx`
          insert into match_entries (match_id, position, player_id, name, is_bot, car_id, finished, estimated, finish_ms, best_lap_ms, laps_done)
          values (${m.id}, ${e.position}, ${e.playerId}, ${e.name}, ${e.isBot}, ${e.carId}, ${e.finished}, ${e.estimated}, ${e.finishMs}, ${e.bestLapMs}, ${e.lapsDone})`;
      }
      // ranked: ratings move only in a real race between people
      const season = seasonOf().n;
      const ranked = !!r.ranked && !battle && pays && humans >= RANK.humans;
      // head to head between the people of a real race
      const rivals = pays && !battle ? await extras.rivalsAfter(tx, entries.filter((e) => !e.isBot && (e.finished || e.lapsDone > 0))) : new Map();
      const rankBefore = new Map();
      let deltas = new Map();
      if (ranked) {
        for (const e of entries) if (e.playerId) rankBefore.set(e.playerId, await rankedOf(tx, e.playerId, season));
        deltas = rankDeltas(entries.map((e) => {
          const rk = e.playerId ? rankBefore.get(e.playerId) : null;
          return { id: e.playerId, rating: rk ? rk.rating : RANK.bot, games: rk ? rk.games : 0, finished: e.finished && !e.estimated };
        }));
      }
      const rewards = [];
      for (const e of entries) {
        if (!e.playerId) continue;
        const done = e.finished && !e.estimated;
        const xpBefore = await xpOf(tx, e.playerId);
        // a time estimated when the race ended (the car never crossed the line) pays like a car that did not finish
        const drops = pays ? await grant(tx, e.playerId, matchDrops({ position: e.position, finished: done }), 'match', String(m.id), DROPS.cap.match) : 0;
        const mxp = pays ? matchXp({ position: e.position, finished: done }) : 0;
        let welcomeBack = null;
        if (pays && done && (await extras.welcome(tx, e.playerId)).due) welcomeBack = { bonusXp: await giveXp(tx, e.playerId, mxp, 'welcome', 'm' + m.id), paint: true };
        if (pays) await giveXp(tx, e.playerId, mxp, 'match', String(m.id), { carId: Object.hasOwn(CAR_BY_ID, e.carId) ? e.carId : null });
        const ch = pays && !battle ? await countChallenges(tx, e.playerId, raceStats({ finished: done, position: e.position, total: entries.length, mp: true })) : { completed: [], streak: null };
        const x = pays
          ? await extras.afterRace(tx, e.playerId, { finished: done, position: e.position, total: entries.length, mp: true, battle, stats: null, carId: null, paintId: null, trackId })
          : { achievements: [], collection: null, crew: null };
        let rank = null;
        if (ranked) {
          const before = rankBefore.get(e.playerId);
          const delta = deltas.get(e.playerId) || 0;
          const rating = Math.max(0, before.rating + delta);
          await tx`
            insert into ranked (player_id, season, rating, games, peak) values (${e.playerId}, ${season}, ${rating}, 1, ${Math.max(rating, before.peak)})
            on conflict (player_id, season) do update set rating = excluded.rating, games = ranked.games + 1,
              peak = greatest(ranked.peak, excluded.rating), updated_at = now()`;
          const games = before.games + 1;
          const t = tierOf(rating, games), tb = tierOf(before.rating, before.games);
          rank = { rating, delta, games, tier: t ? t.id : null, tierBefore: tb ? tb.id : null, placementsLeft: Math.max(0, RANK.placements - games) };
        }
        const news = await careerNews(tx, e.playerId, xpBefore);
        rewards.push({
          playerId: e.playerId, drops, balance: await balanceOf(tx, e.playerId), rank,
          career: {
            ...news, challenges: ch.completed, streak: ch.streak, achievements: x.achievements, collection: [], welcomeBack,
            crewPoints: x.crew ? x.crew.points : 0, rivals: rivals.get(e.playerId) || [],
          },
        });
      }
      return { matchId: Number(m.id), rewards };
    });
  }

  async function run(req, res, route, query) {
    try {
      const ip = clientAddress(req, hops);
      const wait = limiter.hit('ip:' + ip, L.ipPerMinute, 60000);
      if (wait) throw slowDown(wait);
      const method = req.method === 'HEAD' ? 'GET' : req.method;
      /** @type {string[]} */
      const allowed = [];
      for (const r of routes) {
        const m = r.re.exec(route);
        if (!m) continue;
        if (r.method !== method) {
          allowed.push(r.method);
          continue;
        }
        if (!ready && !r.always) throw new HttpError(503, 'unavailable', 'The leaderboard server is starting. Try again in a moment.', null, { 'Retry-After': '10' });
        const [status, body] = await r.run({ req, m, query, ip });
        send(req, res, status, body);
        return;
      }
      if (allowed.length) throw new HttpError(405, 'bad_request', 'Method not allowed.', null, { Allow: allowed.join(', ') });
      throw new HttpError(404, 'not_found', 'Not found.');
    } catch (err) {
      req.resume(); // an unread body must not hold the connection
      if (err instanceof HttpError) {
        send(req, res, err.status, { error: err.code, message: err.message, ...err.extra }, err.headers);
      } else if (isDbDown(err)) {
        log.warn(`  api: database unavailable (${err.code})`);
        send(req, res, 503, { error: 'unavailable', message: 'The leaderboard server is not available right now.' }, { 'Retry-After': '10' });
      } else {
        log.error('  api:', err);
        send(req, res, 500, { error: 'server_error', message: 'Something went wrong on the server.' });
      }
    }
  }

  /** Raw http handler step: answers the request and returns true when it is for the API. */
  function handle(req, res) {
    const at = apiRoute(req, base);
    if (!at) return false;
    run(req, res, at.route, at.query);
    return true;
  }

  return {
    handle,
    /** connect-style middleware (Vite dev / preview server) */
    middleware: (req, res, next) => { if (!handle(req, res)) next(); },
    start,
    close,
    authenticate,
    recordMatch,
    recordCup: (r) => (ready ? extras.recordCup(r) : Promise.resolve([])),
    rivalOf: (a, b) => (ready ? extras.rivalOf(a, b) : Promise.resolve(false)),
    friendIds,
    ratingOf,
    get ready() { return ready; },
    sql,
  };
}
