// Toyz Race — the online API: player profiles, Time Trial leaderboards, multiplayer match history, cloud save, oil
// drops and the garage (docs/DATABASE.md, section 5).
//
// Plain node:http, no framework. server/standalone.js and the Vite dev / preview server mount it under /api when
// DATABASE_URL is set. Everything is JSON; a request that acts for a player carries `Authorization: Bearer <token>`.
//
//   GET    /api/status                      { ok, rulesets }
//   POST   /api/players        { name }     create a profile        -> { id, name, token }
//   GET    /api/me                          the caller's profile    -> { id, name, createdAt }
//   PATCH  /api/me             { name }     rename                  -> { id, name }
//   DELETE /api/me                          delete the profile and its laps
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
//
// Functions for the relay (server/relay.js), which writes multiplayer races: authenticate(token), recordMatch(result)
// and friendIds(playerId) (for online status, invites and parties).
//
// An error answers { error: 'code', message: 'Text for the player' } with a fitting status.

import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { connect, migrate } from './db.js';
import { checkName, parseBlocklist } from './names.js';
import { checkLap } from './lapcheck.js';
import { TRACK_RULES } from '../src/tracks/rules.js';
import { CAR_BY_ID } from '../src/cars/defs.js';
import { buildFor, buyCheck, cleanOwned, notOwned, getPart, PARTS, SLOTS, POWER_IDS } from '../src/cars/tuning.js';
import { DROPS, matchDrops, cleanClaim, singleDrops } from '../src/online/rewards.js';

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
  lapsPerMinute: 20, // per profile; one lap takes 13 seconds or more to drive
  ghostsPerMinute: 60, // per address
  buysPerMinute: 30, // garage purchases and changes, per profile
  savesPerMinute: 12, // cloud saves, per profile
  claimsPerMinute: 10, // single-player reward reports, per profile
  friendAddsPerHour: 40, // friend requests sent, per profile
};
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
  /** The profile a request acts for. `required`: answer 401 without a valid token, 403 for a banned profile. */
  async function whoIs(req, required) {
    const m = /^Bearer ([A-Za-z0-9_-]{20,128})$/.exec(String(req.headers.authorization || ''));
    const rows = m ? await sql`select id, name, banned, created_at from players where token_hash = ${sha256(m[1])}` : [];
    const player = rows[0] || null;
    if (!required) return player && !player.banned ? player : null;
    if (!player) throw new HttpError(401, 'unauthorized', m ? 'This profile no longer exists.' : 'A profile is needed for this.');
    if (player.banned) throw new HttpError(403, 'banned', 'This profile has been blocked.');
    // "last seen", at most once an hour; nobody waits for it
    sql`update players set last_seen_at = now() where id = ${player.id} and last_seen_at < now() - interval '1 hour'`.catch(() => {});
    return player;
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
        const token = crypto.randomBytes(32).toString('base64url');
        try {
          const row = await sql.begin(async (tx) => {
            const [r] = await tx`
              insert into players (name, name_key, token_hash) values (${n.name}, ${n.key}, ${sha256(token)})
              returning id, name, created_at`;
            r.drops = await grant(tx, r.id, DROPS.welcome, 'welcome', '');
            return r;
          });
          limiter.hit(key, L.profilesPerHour, 3600000); // only a profile that was made counts
          return [201, { id: row.id, name: row.name, createdAt: row.created_at, token, drops: row.drops }];
        } catch (e) {
          if (isUniqueViolation(e)) throw new HttpError(409, 'name_taken', 'That name is taken. Pick another one.');
          throw e;
        }
      },
    },
    {
      method: 'GET', re: /^\/me$/,
      async run({ req }) {
        const p = await whoIs(req, true);
        return [200, { id: p.id, name: p.name, createdAt: p.created_at, drops: await balanceOf(sql, p.id) }];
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
        return [200, {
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
        return [200, { drops: await balanceOf(sql, p.id), cars: await garageOf(sql, p.id) }];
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
          const [pl] = await tx`select drops from players where id = ${p.id} for update`;
          const [g] = await tx`select owned, build from garage where player_id = ${p.id} and car_id = ${carId}`;
          const owned = cleanOwned(g ? g.owned : null);
          const can = buyCheck(owned, slot, id, carId);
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
          const [left] = await tx`update players set drops = drops - ${can.price} where id = ${p.id} returning drops`;
          await tx`
            insert into garage (player_id, car_id, owned) values (${p.id}, ${carId}, ${tx.json(next)})
            on conflict (player_id, car_id) do update set owned = excluded.owned, updated_at = now()`;
          return [200, { drops: left.drops, price: can.price, carId, car: { owned: cleanOwned(next), build: buildFor(carId, g ? g.build : null) } }];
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
        await sql.begin(async (tx) => {
          for (const c of list) {
            earned += await grant(tx, p.id, singleDrops(c), 'single', c.id, DROPS.cap.single);
            done.push(c.id); // a claim past the day's cap is settled too: it pays nothing
          }
        });
        return [200, { earned, drops: await balanceOf(sql, p.id), settled: done }];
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

  /** The profile behind a token, for a player joining a multiplayer room: { id, name }, or null. */
  async function authenticate(token) {
    if (!ready || typeof token !== 'string' || !/^[A-Za-z0-9_-]{20,128}$/.test(token)) return null;
    const [r] = await sql`select id, name from players where token_hash = ${sha256(token)} and not banned`;
    return r ? { id: r.id, name: r.name } : null;
  }

  /**
   * Save one multiplayer race and pay its drops. Called by the relay when a host reports the result of a race it
   * locked. `entries` are the cars in finishing order; `playerId` is set only for a human the relay saw join with a
   * valid token. Returns { matchId, rewards: [{ playerId, drops, balance }] }, or null when it could not be saved.
   * @param {{ roomCode: string, startedAt: Date, trackId: string, laps: number, difficulty: number, hostId?: string | null,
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
    const pays = humans >= DROPS.matchHumans && Date.now() - started.getTime() >= laps * DROPS.matchMsPerLap;
    return sql.begin(async (tx) => {
      const [m] = await tx`
        insert into matches (room_code, track_id, laps, difficulty, host_id, started_at)
        values (${String(r.roomCode || '').slice(0, 8)}, ${trackId}, ${laps}, ${int(r.difficulty, 0, 9) || 0}, ${r.hostId || null}, ${started})
        returning id`;
      for (const e of entries) {
        await tx`
          insert into match_entries (match_id, position, player_id, name, is_bot, car_id, finished, estimated, finish_ms, best_lap_ms, laps_done)
          values (${m.id}, ${e.position}, ${e.playerId}, ${e.name}, ${e.isBot}, ${e.carId}, ${e.finished}, ${e.estimated}, ${e.finishMs}, ${e.bestLapMs}, ${e.lapsDone})`;
      }
      const rewards = [];
      for (const e of entries) {
        if (!e.playerId) continue;
        // a time estimated when the race ended (the car never crossed the line) pays like a car that did not finish
        const drops = pays ? await grant(tx, e.playerId, matchDrops({ position: e.position, finished: e.finished && !e.estimated }), 'match', String(m.id), DROPS.cap.match) : 0;
        rewards.push({ playerId: e.playerId, drops, balance: await balanceOf(tx, e.playerId) });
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
    friendIds,
    get ready() { return ready; },
    sql,
  };
}
