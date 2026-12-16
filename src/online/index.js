// Toyz Race — online client: the player's profile, lap uploads and leaderboards (docs/DATABASE.md; API in server/api.js).
//
// The game stays offline-first: nothing here is needed to play. A finished Time Trial lap goes into an outbox kept in
// localStorage and is sent when the server can be reached, now or days later. Reads (a board, a ghost) simply fail
// with a message while offline.
//
// Who the player is: a profile made once on this device. The server gives back a secret token; it is the only proof
// of the profile, so it is stored next to the profile's id and name and sent with every request that needs it.
//
// Safe to import in node: nothing touches localStorage, fetch or window until createOnline() is called, and all three
// can be passed in (the tests do).

import { TRACK_RULES, rulesetOf } from '../tracks/rules.js';

export const ONLINE_KEYS = { player: 'toyzrace.player', outbox: 'toyzrace.outbox' };
/** Laps waiting to be sent, at most (the best per track and car; about 20 KB each). */
const OUTBOX_MAX = 12;
/** The server keeps no lap longer than this (server/lapcheck.js). */
const MAX_LAP_MS = 240000;
const BOARD_TTL = 20000;
const RETRY = [4000, 15000, 60000, 300000];

/**
 * @typedef {{ id: string, name: string }} OnlineProfile
 * @typedef {{ ok: true } & Record<string, any> | { ok: false, error: string, reason?: string, message: string }} OnlineResult
 * @typedef {{ kept: boolean, lapMs: number, bestMs: number, rank: number | null, total: number, at: number } | { rejected: true, reason: string, message: string, lapMs: number, at: number }} LapResult
 */

/**
 * @param {object} [opts]
 * @param {string} [opts.base]     API base path or URL (default '/api' on this page's origin)
 * @param {string} [opts.version]  the game's version, stored with each lap
 * @param {Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>} [opts.storage] default: localStorage
 * @param {typeof fetch} [opts.fetch]
 * @param {number} [opts.timeout]  per request, in ms (default 12000)
 * @param {number[]} [opts.retry]  waits between attempts to send the outbox, in ms
 */
export function createOnline(opts = {}) {
  const base = String(opts.base || '/api').replace(/\/+$/, '');
  const timeoutMs = opts.timeout ?? 12000;
  const retry = opts.retry || RETRY;
  const doFetch = opts.fetch || ((...a) => globalThis.fetch(...a));
  const storage = opts.storage || (() => { try { return globalThis.localStorage || null; } catch (e) { return null; } })();

  const read = (key) => {
    try { const v = JSON.parse((storage && storage.getItem(key)) || 'null'); return v && typeof v === 'object' ? v : null; } catch (e) { return null; }
  };
  const write = (key, value) => {
    try {
      if (!storage) return;
      if (value == null) storage.removeItem(key); else storage.setItem(key, JSON.stringify(value));
    } catch (e) { /* full or unavailable: keep in memory */ }
  };

  // ---------------------------------------------------------------- state
  /** @type {{ id: string, name: string, token: string, best: Record<string, number> } | null} */
  let me = null;
  {
    const p = read(ONLINE_KEYS.player);
    if (p && typeof p.id === 'string' && typeof p.name === 'string' && typeof p.token === 'string') {
      me = { id: p.id, name: p.name, token: p.token, best: p.best && typeof p.best === 'object' ? p.best : {} };
    }
  }
  /** @type {Record<string, { trackId: string, ruleset: number, carId: string, lapMs: number, ghost: { s: number[], color?: string, accent?: string }, at: number }>} */
  let outbox = {};
  {
    const o = read(ONLINE_KEYS.outbox);
    if (o) {
      for (const [k, v] of Object.entries(o)) {
        if (v && typeof v.trackId === 'string' && typeof v.carId === 'string' && Number.isInteger(v.lapMs) && v.ghost && Array.isArray(v.ghost.s)) outbox[k] = v;
      }
    }
  }
  /** 'unknown' until the server answered; 'disabled' = this server has no database; 'down' = it has one but cannot reach it. */
  let state = 'unknown';
  /** @type {Record<string, LapResult>} last answer for a lap of this session, by track */
  const results = {};
  const boards = new Map(); // `${trackId}|${class}` -> { at, data }
  const ghosts = new Map(); // lapId -> data (the last few)
  const listeners = new Set();
  let sending = false;
  let attempt = 0;
  let timer = null;

  const emit = () => { for (const cb of [...listeners]) { try { cb(); } catch (e) { console.warn(e); } } };
  const saveMe = () => write(ONLINE_KEYS.player, me);
  const saveOutbox = () => write(ONLINE_KEYS.outbox, Object.keys(outbox).length ? outbox : null);
  const keyOf = (trackId, carId) => trackId + ':' + carId;

  function forget() {
    me = null;
    saveMe();
    boards.clear();
    emit();
  }

  // ---------------------------------------------------------------- requests
  /**
   * One request. Resolves with `{ status, body }` for any answer from the server, or `{ status: 0, body: null }` when
   * it could not be reached.
   * @param {string} method
   * @param {string} path
   * @param {{ body?: any, auth?: boolean }} [o]
   */
  async function call(method, path, { body, auth = false } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (auth && me) headers.Authorization = 'Bearer ' + me.token;
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const t = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
    try {
      const res = await doFetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctl ? ctl.signal : undefined, cache: 'no-store' });
      let json = null;
      try { json = await res.json(); } catch (e) { json = null; }
      // An answer that is not the API's (a proxy's error page, another app on this address) counts as no answer.
      if (res.status !== 204 && (json == null || typeof json !== 'object')) return { status: 0, body: null, retryAfter: 0 };
      const was = state;
      if (res.status === 404 && json && json.error === 'online_disabled') state = 'disabled';
      else if (res.status === 503) state = 'down';
      else state = 'ok';
      if (state !== was) emit(); // the menus ask for a name only when the server can give one
      return { status: res.status, body: json, retryAfter: Number(res.headers.get('retry-after')) || 0 };
    } catch (e) {
      return { status: 0, body: null, retryAfter: 0 };
    } finally {
      if (t) clearTimeout(t);
    }
  }

  /** Turn an answer that is not a success into `{ ok: false, error, message }`. */
  function failure(r) {
    if (r.status === 0) return { ok: /** @type {const} */ (false), error: 'offline', message: 'No connection to the server.' };
    const b = r.body || {};
    if (r.status === 401) { forget(); return { ok: /** @type {const} */ (false), error: 'profile_gone', message: 'This profile no longer exists. Create a new one.' }; }
    const fallback = { 404: 'Not found.', 429: 'Too many tries. Wait a moment.', 503: 'The leaderboards are not available right now.' }[r.status] || 'Something went wrong.';
    return { ok: /** @type {const} */ (false), error: String(b.error || 'error'), reason: b.reason ? String(b.reason) : undefined, message: String(b.message || fallback) };
  }

  // ---------------------------------------------------------------- outbox
  function schedule(ms) {
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; flush(); }, ms);
    if (timer && typeof timer === 'object' && 'unref' in timer) /** @type {any} */ (timer).unref(); // node: do not keep the process alive
  }

  /** Send the laps that are waiting. Returns when the outbox is empty or the server cannot take more for now. */
  async function flush() {
    if (sending || !me || state === 'disabled') return;
    sending = true;
    clearTimeout(timer); timer = null;
    try {
      for (;;) {
        const key = Object.keys(outbox).sort((a, b) => outbox[a].at - outbox[b].at)[0];
        if (!key || !me) break;
        const lap = outbox[key];
        const r = await call('POST', '/laps', { auth: true, body: { trackId: lap.trackId, ruleset: lap.ruleset, carId: lap.carId, lapMs: lap.lapMs, ghost: lap.ghost, appVersion: opts.version } });
        if (r.status === 200) {
          attempt = 0;
          if (outbox[key] === lap) delete outbox[key]; // a faster lap may have arrived while this one was on its way
          saveOutbox();
          if (me) { me.best[key] = r.body.lapMs; saveMe(); }
          results[lap.trackId] = { kept: !!r.body.kept, lapMs: lap.lapMs, bestMs: r.body.bestMs, rank: r.body.rank ?? null, total: r.body.total, at: Date.now() };
          for (const k of [...boards.keys()]) if (k.startsWith(lap.trackId + '|')) boards.delete(k);
          emit();
        } else if (r.status === 401) {
          forget(); // the laps stay: a new profile will post them
          break;
        } else if (r.status === 0 || r.status === 429 || r.status >= 500 || r.status === 404) {
          // not reachable, busy, or no database yet: keep the lap and try later
          if (state !== 'disabled') schedule(r.retryAfter ? r.retryAfter * 1000 + 500 : retry[Math.min(attempt++, retry.length - 1)]);
          break;
        } else {
          // the server will never take this lap (failed a check, old ruleset, banned): drop it
          if (outbox[key] === lap) delete outbox[key];
          saveOutbox();
          const b = r.body || {};
          results[lap.trackId] = { rejected: true, reason: String(b.reason || b.error || 'rejected'), message: String(b.message || 'The lap was not accepted.'), lapMs: lap.lapMs, at: Date.now() };
          emit();
        }
      }
    } finally {
      sending = false;
    }
  }

  const wake = () => { if (Object.keys(outbox).length && me) { attempt = 0; flush(); } };
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('online', wake);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  }

  const online = {
    /** The profile on this device, or null. */
    get profile() { return me ? { id: me.id, name: me.name } : null; },
    /** 'unknown' | 'ok' | 'disabled' (no database on this server) | 'down' (database not reachable) */
    get state() { return state; },
    /** Laps waiting to be sent (all tracks, or one). */
    pending(trackId) { return Object.values(outbox).filter((l) => !trackId || l.trackId === trackId).length; },
    /** The server's answer for the last lap of this session on a track, or null. */
    lapResult(trackId) { return results[trackId] || null; },
    /** Called after the profile, the outbox or a lap result changed. Returns a function that removes the listener. */
    onChange(cb) { listeners.add(cb); return () => listeners.delete(cb); },

    /**
     * Check the stored profile with the server and send what is waiting. Without a profile it only asks whether the
     * server keeps leaderboards at all, which sets `state`. Call once when the game starts.
     */
    async start() {
      if (!me) { await call('GET', '/status'); return; }
      const r = await call('GET', '/me', { auth: true });
      if (r.status === 200 && me) {
        if (r.body.name && r.body.name !== me.name) { me.name = r.body.name; saveMe(); emit(); }
      } else if (r.status === 401) {
        forget();
        return;
      }
      if (r.status === 200 || r.status === 0) flush();
    },

    /** @returns {Promise<OnlineResult>} `{ ok: true, profile }` */
    async createProfile(name) {
      if (me) return { ok: false, error: 'exists', message: 'This device already has a profile.' };
      const r = await call('POST', '/players', { body: { name } });
      if (r.status !== 201) return failure(r);
      me = { id: r.body.id, name: r.body.name, token: r.body.token, best: {} };
      saveMe();
      boards.clear();
      emit();
      flush(); // laps driven before the profile existed
      return { ok: true, profile: online.profile };
    },
    /** @returns {Promise<OnlineResult>} `{ ok: true, profile }` */
    async rename(name) {
      if (!me) return { ok: false, error: 'no_profile', message: 'Choose a name first.' };
      const r = await call('PATCH', '/me', { auth: true, body: { name } });
      if (r.status !== 200) return failure(r);
      if (me) { me.name = r.body.name; saveMe(); }
      boards.clear();
      emit();
      return { ok: true, profile: online.profile };
    },
    /** Delete the profile and its lap times on the server, and forget it here. @returns {Promise<OnlineResult>} */
    async deleteProfile() {
      if (!me) return { ok: true };
      const r = await call('DELETE', '/me', { auth: true });
      if (r.status !== 204 && r.status !== 401) return failure(r);
      outbox = {};
      saveOutbox();
      for (const k of Object.keys(results)) delete results[k];
      forget();
      return { ok: true };
    },

    /**
     * A Time Trial lap was finished: queue it for the leaderboard. Laps slower than what the server already has for
     * this track and car are not sent. Returns true when the lap was queued.
     * @param {{ trackId: string, carId: string, lapTime: number, s: number[], color?: string, accent?: string }} lap
     */
    submitLap(lap) {
      const lapMs = Math.round(lap.lapTime * 1000);
      if (!Object.hasOwn(TRACK_RULES, lap.trackId) || !Array.isArray(lap.s) || lap.s.length < 72) return false;
      if (!(lapMs > 0) || lapMs > MAX_LAP_MS || state === 'disabled') return false;
      const key = keyOf(lap.trackId, lap.carId);
      const known = me ? me.best[key] : null;
      if (known && known <= lapMs) return false;
      const waiting = outbox[key];
      if (waiting && waiting.ruleset === rulesetOf(lap.trackId) && waiting.lapMs <= lapMs) return false;
      outbox[key] = { trackId: lap.trackId, ruleset: rulesetOf(lap.trackId), carId: lap.carId, lapMs, ghost: { s: lap.s, color: lap.color, accent: lap.accent }, at: Date.now() };
      // too many waiting (a long time without a profile or a connection): the oldest go
      const keys = Object.keys(outbox).sort((a, b) => outbox[a].at - outbox[b].at);
      while (keys.length > OUTBOX_MAX) delete outbox[keys.shift()];
      saveOutbox();
      emit();
      attempt = 0;
      flush();
      return true;
    },
    /** Try now to send what is waiting (resolves when done or given up for the moment). */
    flush,

    /**
     * A track's board: `{ ok: true, board: { trackId, ruleset, class, total, entries: [{ rank, lapId, name, carId,
     * lapMs, setAt, you }], me } }`. `cls`: 'Rookie' | 'Amateur' | 'Pro', or nothing for every car.
     * @returns {Promise<OnlineResult>}
     */
    async leaderboard(trackId, cls, { fresh = false } = {}) {
      const key = trackId + '|' + (cls || '');
      const hit = boards.get(key);
      if (hit && !fresh && Date.now() - hit.at < BOARD_TTL) return { ok: true, board: hit.data };
      const r = await call('GET', `/leaderboards/${encodeURIComponent(trackId)}${cls ? '?class=' + encodeURIComponent(cls) : ''}`, { auth: true });
      if (r.status !== 200) return failure(r);
      boards.set(key, { at: Date.now(), data: r.body });
      return { ok: true, board: r.body };
    },
    /**
     * The recording of a lap on a board, ready for the ghost car: `{ ok: true, ghost: { lapId, trackId, name, carId,
     * lap (seconds), s, color, accent } }`.
     * @returns {Promise<OnlineResult>}
     */
    async ghost(lapId) {
      const id = String(lapId);
      let data = ghosts.get(id);
      if (!data) {
        const r = await call('GET', `/laps/${encodeURIComponent(id)}/ghost`);
        if (r.status !== 200) return failure(r);
        const b = r.body;
        if (!b.ghost || !Array.isArray(b.ghost.s) || b.ghost.s.length < 72 || b.ghost.s.length % 9 !== 0) return { ok: false, error: 'bad_ghost', message: 'This lap has no recording.' };
        if (b.ruleset !== rulesetOf(b.trackId)) return { ok: false, error: 'ruleset', message: 'This lap is from another version of the track. Update the game.' };
        data = { lapId: b.lapId, trackId: b.trackId, name: b.name, carId: b.carId, lap: b.lapMs / 1000, s: b.ghost.s, color: b.ghost.color || undefined, accent: b.ghost.accent || undefined };
        ghosts.set(id, data);
        if (ghosts.size > 6) ghosts.delete(ghosts.keys().next().value);
      }
      return { ok: true, ghost: data };
    },
  };
  return online;
}
