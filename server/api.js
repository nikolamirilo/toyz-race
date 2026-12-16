// Toyz Race — the online API: player profiles and Time Trial leaderboards (docs/DATABASE.md, section 5).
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
//
// An error answers { error: 'code', message: 'Text for the player' } with a fitting status.

import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { connect, migrate } from './db.js';
import { checkName, parseBlocklist } from './names.js';
import { checkLap } from './lapcheck.js';
import { TRACK_RULES } from '../src/tracks/rules.js';

/** Rows on a board. */
export const BOARD_SIZE = 10;
const CLASSES = ['Rookie', 'Amateur', 'Pro'];
/** A lap with its recording: four minutes at 15 samples a second is about 230 KB of JSON. */
const MAX_LAP_BYTES = 400 * 1024;

// Rate limits, kept in memory (one process serves the game, see docs/DATABASE.md section 7).
const DEFAULT_LIMITS = {
  ipPerMinute: 240, // every request, per address
  // Every player needs a name before multiplayer, and a room of friends or a classroom shares one address.
  profilesPerHour: 30, // profiles created, per address
  nameTriesPer10Min: 120, // names tried (create or rename), per address
  renamesPerHour: 5, // per profile
  lapsPerMinute: 20, // per profile; one lap takes 13 seconds or more to drive
  ghostsPerMinute: 60, // per address
};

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
          const [row] = await sql`
            insert into players (name, name_key, token_hash) values (${n.name}, ${n.key}, ${sha256(token)})
            returning id, name, created_at`;
          limiter.hit(key, L.profilesPerHour, 3600000); // only a profile that was made counts
          return [201, { id: row.id, name: row.name, createdAt: row.created_at, token }];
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
        return [200, { id: p.id, name: p.name, createdAt: p.created_at }];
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
        return [200, {
          kept: kept.length > 0,
          lapId: Number(row.id),
          lapMs: row.lap_ms, // this player's best lap in this car
          bestMs: mine ? mine.lap_ms : null, // ... and in any car: the one on the board
          rank: mine ? Number(mine.pos) : null,
          total: mine ? Number(mine.total) : null,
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
  ];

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
    get ready() { return ready; },
    sql,
  };
}
