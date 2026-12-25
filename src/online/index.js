// Toyz Race — online client: the player's profile, lap uploads, leaderboards, oil drops and the garage, the cloud save
// and the match history (docs/DATABASE.md; API in server/api.js).
//
// The game stays offline-first: nothing here is needed to play. A finished Time Trial lap goes into an outbox kept in
// localStorage and is sent when the server can be reached, now or days later. Reads (a board, a ghost) simply fail
// with a message while offline.
//
// Who the player is: a profile made once, with a name nobody else has. The server gives this device a secret token;
// it is the device's proof of the profile, so it is stored next to the profile's id and name and sent with every
// request that needs it. A profile may also have a password: with it the player signs in on another device (or on
// this one after its data was cleared) with the name and the password, and that device gets a token of its own.
//
// Safe to import in node: nothing touches localStorage, fetch or window until createOnline() is called, and all three
// can be passed in (the tests do).

import { TRACK_RULES, rulesetOf } from '../tracks/rules.js';
import { buildFor, cleanOwned, isStock } from '../cars/tuning.js';

export const ONLINE_KEYS = { player: 'toyzrace.player', outbox: 'toyzrace.outbox', garage: 'toyzrace.garage', claims: 'toyzrace.claims' };
/** Single-player results waiting to be reported, at most. */
const CLAIMS_MAX = 40;
/** Laps waiting to be sent, at most (the best per track and car; about 20 KB each). */
const OUTBOX_MAX = 12;
/** The server keeps no lap longer than this (server/lapcheck.js). */
const MAX_LAP_MS = 240000;
const BOARD_TTL = 20000;
const RETRY = [4000, 15000, 60000, 300000];

/**
 * @typedef {{ id: string, name: string }} OnlineProfile
 * @typedef {{ ok: true } & Record<string, any> | { ok: false, error: string, reason?: string, message: string }} OnlineResult
 * @typedef {{ kept: boolean, lapMs: number, bestMs: number, rank: number | null, total: number, drops?: number, at: number } | { rejected: true, reason: string, message: string, lapMs: number, at: number }} LapResult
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
  /**
   * `pw`: the profile has a password (null: not heard from the server yet). `asked`: the game offered one here.
   * @type {{ id: string, name: string, token: string, best: Record<string, number>, drops: number | null, pw: boolean | null, asked?: boolean } | null}
   */
  let me = null;
  {
    const p = read(ONLINE_KEYS.player);
    if (p && typeof p.id === 'string' && typeof p.name === 'string' && typeof p.token === 'string') {
      me = { id: p.id, name: p.name, token: p.token, best: p.best && typeof p.best === 'object' ? p.best : {}, drops: Number.isFinite(p.drops) ? p.drops : null, pw: typeof p.pw === 'boolean' ? p.pw : null };
      if (p.asked === true) me.asked = true;
    }
  }
  /** The garage as last seen from the server, for this profile: { carId: { owned, build } }. */
  /** @type {Record<string, { owned: any, build: any }>} */
  let garage = {};
  {
    const g = read(ONLINE_KEYS.garage);
    if (g && me && g.player === me.id && g.cars && typeof g.cars === 'object') {
      for (const [carId, c] of Object.entries(g.cars)) if (c && typeof c === 'object') garage[carId] = { owned: cleanOwned(c.owned), build: buildFor(carId, c.build) };
    }
  }
  /** Single-player results not yet reported. */
  let claims = (() => { const c = read(ONLINE_KEYS.claims); return Array.isArray(c) ? c.slice(-CLAIMS_MAX) : []; })();
  /** The last drops earned, for the menus to show ({ drops, why, at }), or null. */
  let earned = null;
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
  const saveGarage = () => write(ONLINE_KEYS.garage, me ? { player: me.id, cars: garage } : null);
  const saveClaims = () => write(ONLINE_KEYS.claims, claims.length ? claims : null);
  /** The server told the balance: keep it (it is shown offline too). */
  const setDrops = (n) => { if (me && Number.isFinite(n) && n !== me.drops) { me.drops = n; saveMe(); return true; } return false; };
  const noteEarned = (n, why) => { if (n > 0) earned = { drops: n, why, at: Date.now() }; };
  // the career: what the last race changed (XP, level, challenges, streak, rank) and the last career read
  /** @type {any} */
  let careerNews = null;
  /** @type {any} */
  let career = null;
  // achievements, the collection book, rivals, the crew and the cup, as last read with extras()
  /** @type {any} */
  let extras = null;
  /** the "beat my lap" link the player is racing: laps on its board are posted with its code */
  /** @type {{ code: string, trackId: string } | null} */
  let challenge = null;
  /** the answer for the last lap posted against a challenge: { code, name, ownerMs, beaten, first, at } */
  /** @type {any} */
  let challengeNews = null;
  let paintVouchers = 0;
  const noteCareer = (c, rank, mp = false) => {
    if (!c || typeof c !== 'object') return;
    const prev = careerNews;
    // A multiplayer race is reported twice: the relay pays its XP, and the game's own claim counts the challenges.
    // Whichever comes second adds to the first instead of replacing it.
    if (mp && prev && prev.mp && Date.now() - prev.at < 30000) {
      const byId = (a, b) => [...(a || []), ...(b || [])].filter((x, i, all) => x && all.findIndex((y) => y && y.id === x.id) === i);
      careerNews = {
        ...c, mp: true, at: Date.now(),
        xp: (prev.xp | 0) + (c.xp | 0),
        levelBefore: Math.min(prev.levelBefore || c.levelBefore || 1, c.levelBefore || prev.levelBefore || 1),
        unlocks: byId(prev.unlocks, c.unlocks),
        challenges: byId(prev.challenges, c.challenges),
        streak: c.streak || prev.streak || null,
        rank: rank || prev.rank || null,
        achievements: byId(prev.achievements, c.achievements),
        collection: [...(prev.collection || []), ...(c.collection || [])],
        welcomeBack: c.welcomeBack || prev.welcomeBack || null,
        crewPoints: (prev.crewPoints | 0) + (c.crewPoints | 0),
        rivals: (c.rivals && c.rivals.length ? c.rivals : prev.rivals) || [],
      };
    } else careerNews = { ...c, mp, rank: rank || null, at: Date.now() };
    if (c.welcomeBack && c.welcomeBack.paint) paintVouchers++;
    if (extras) {
      // what the race changed, without another read
      for (const a of c.achievements || []) extras.achievements.earned[a.id] = new Date().toISOString();
      for (const e of c.collection || []) {
        if (!extras.collection.have.some((h) => h[0] === e.carId && h[1] === e.paintId)) extras.collection.have.push([e.carId, e.paintId]);
        extras.collection.pct = e.pct;
        for (const st of e.steps || []) { const x = extras.collection.steps.find((y) => y.pct === st.pct); if (x) x.done = true; }
      }
      if (c.welcomeBack) extras.welcome = { due: false };
      for (const rv of c.rivals || []) {
        const x = extras.rivals.find((y) => y.id === rv.id);
        if (x) Object.assign(x, rv, { lastAt: new Date().toISOString() }); else extras.rivals.unshift({ ...rv, lastAt: new Date().toISOString() });
      }
      if (extras.crew && c.crewPoints > 0) extras.crew.points += c.crewPoints;
    }
    if (career) {
      career.level = { ...career.level, level: c.level, into: c.into, need: c.need, total: c.total };
      if (Array.isArray(c.challenges)) for (const x of c.challenges) { const t = career.today.challenges.find((y) => y.id === x.id); if (t) { t.done = true; t.progress = t.goal; } }
      if (c.streak) { career.today.streak = c.streak.days; career.today.streakDone = true; }
      if (rank) career.ranked = { ...career.ranked, rating: rank.rating, games: rank.games, tier: rank.tier, placementsLeft: rank.placementsLeft };
    }
  };
  const keyOf = (trackId, carId) => trackId + ':' + carId;

  function forget() {
    me = null;
    saveMe();
    garage = {};
    saveGarage();
    boards.clear();
    career = null;
    careerNews = null;
    extras = null;
    paintVouchers = 0;
    emit();
  }

  // ---------------------------------------------------------------- requests
  /** @type {Promise<void> | null} a request that replaces this device's token is on its way (see call) */
  let swapping = null;
  /**
   * One request. Resolves with `{ status, body }` for any answer from the server, or `{ status: 0, body: null }` when
   * it could not be reached.
   * @param {string} method
   * @param {string} path
   * @param {{ body?: any, auth?: boolean, headers?: Record<string, string> | null, swaps?: boolean, again?: boolean }} [o]
   *   swaps: this request replaces the device's token (a new password). again: it is the one repeat (below).
   */
  async function call(method, path, { body, auth = false, headers: extra = null, swaps = false, again = false } = {}) {
    const headers = { ...(extra || {}) };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    // who this request is sent as: the profile can change while it is on its way
    const sent = auth && me ? { id: me.id, token: me.token } : null;
    if (sent) headers.Authorization = 'Bearer ' + sent.token;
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
      // "Not signed in" for a token this device has replaced since: a new password gives the device a new token
      // while the garage, a cloud save or a lap are still on their way with the old one. That is not this device
      // being signed out, and must not make it forget the profile. Ask once more with the token of now.
      if (res.status === 401 && sent) {
        if (swapping && !swaps) await swapping; // the new token may be a moment away
        if (!me || me.token !== sent.token) {
          if (me && me.id === sent.id && !again) return await call(method, path, { body, auth, headers: extra, swaps, again: true });
          return { status: 0, body: null, retryAfter: 0 }; // another profile, or none: as if it never arrived
        }
      }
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
    // the token is not good any more: the profile was deleted, or this device was signed out (a new password does that)
    if (r.status === 401) { forget(); return { ok: /** @type {const} */ (false), error: 'profile_gone', message: 'This device is signed out. Choose your name again.' }; }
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
        const code = challenge && challenge.trackId === lap.trackId ? challenge.code : undefined;
        const r = await call('POST', '/laps', { auth: true, body: { trackId: lap.trackId, ruleset: lap.ruleset, carId: lap.carId, lapMs: lap.lapMs, ghost: lap.ghost, appVersion: opts.version, challenge: code } });
        if (r.status === 200) {
          if (r.body.challenge) {
            challengeNews = { ...r.body.challenge, at: Date.now() };
            if (r.body.challenge.first && extras) extras.achievements.facts.ghostWins = (extras.achievements.facts.ghostWins | 0) + 1;
          }
          attempt = 0;
          if (outbox[key] === lap) delete outbox[key]; // a faster lap may have arrived while this one was on its way
          saveOutbox();
          if (me) { me.best[key] = r.body.lapMs; saveMe(); }
          const d = r.body.drops || {};
          setDrops(d.balance);
          noteEarned(d.earned | 0, 'leaderboard');
          results[lap.trackId] = { kept: !!r.body.kept, lapMs: lap.lapMs, bestMs: r.body.bestMs, rank: r.body.rank ?? null, total: r.body.total, drops: d.earned | 0, at: Date.now() };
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

  /** Report the single-player results that are waiting. */
  let claiming = false;
  async function flushClaims() {
    if (claiming || !me || !claims.length || state === 'disabled') return;
    claiming = true;
    let more = false;
    try {
      const batch = claims.slice(0, 20);
      const r = await call('POST', '/me/claims', { auth: true, body: { claims: batch } });
      if (r.status === 200) {
        const done = new Set(Array.isArray(r.body.settled) ? r.body.settled : []);
        claims = claims.filter((c) => !done.has(c.id));
        saveClaims();
        setDrops(r.body.drops);
        noteEarned(r.body.earned | 0, 'race');
        noteCareer(r.body.career, null, batch.every((x) => x.mode === 'mp'));
        emit();
      } else if (r.status === 401) {
        forget();
      } else if (r.status >= 400 && r.status < 500 && r.status !== 404 && r.status !== 429) {
        claims = claims.filter((c) => !batch.includes(c)); // the server will never take these
        saveClaims();
      }
      more = r.status === 200 && claims.length > 0; // results that arrived while this batch was on its way
    } finally {
      claiming = false;
    }
    if (more) flushClaims();
  }

  /** an answer that carries the caller's crew: keep it */
  const crewChange = (r) => {
    if (r.status !== 200) return failure(r);
    if (extras) {
      extras.crew = r.body.crew && r.body.crew.mine ? r.body.crew : extras.crew;
      for (const a of r.body.achievements || []) extras.achievements.earned[a.id] = new Date().toISOString();
      if (r.body.crew && r.body.crew.mine) extras.crewInvites = [];
    }
    emit();
    return { ok: /** @type {const} */ (true), crew: r.body.crew, achievements: r.body.achievements || [] };
  };

  const wake = () => { if (Object.keys(outbox).length && me) { attempt = 0; flush(); } flushClaims(); };
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('online', wake);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  }

  const online = {
    /** The profile on this device, or null. */
    get profile() { return me ? { id: me.id, name: me.name } : null; },
    /** This device's secret, for the multiplayer relay (which saves races to the match history), or null. */
    get authToken() { return me ? me.token : null; },
    /** Does the profile have a password? null: no profile, or the server has not said yet. */
    get hasPassword() { return me ? me.pw : null; },
    /** The game offered a password for this profile on this device before (it does so once). */
    get passwordOffered() { return !!(me && me.asked); },
    notePasswordOffered() { if (me && !me.asked) { me.asked = true; saveMe(); } },
    /** The oil drop balance as last seen from the server, or null (no profile, or not known yet). */
    get drops() { return me && Number.isFinite(me.drops) ? me.drops : null; },
    /** The last drops earned in this session ({ drops, why: 'leaderboard' | 'race' | 'match', at }), or null. */
    get lastEarned() { return earned; },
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
        let changed = setDrops(r.body.drops);
        if (r.body.name && r.body.name !== me.name) { me.name = r.body.name; saveMe(); changed = true; }
        if (typeof r.body.hasPassword === 'boolean' && r.body.hasPassword !== me.pw) { me.pw = r.body.hasPassword; saveMe(); changed = true; }
        if (changed) emit();
      } else if (r.status === 401) {
        forget();
        return;
      }
      if (r.status === 200 || r.status === 0) flush();
      if (r.status === 200) { flushClaims(); online.loadGarage(); online.career(); online.extras(); }
    },

    /**
     * `{ ok: true, profile }`. A name that is taken answers `{ ok: false, error: 'name_taken', hasPassword }`:
     * with `hasPassword` its owner can sign in (`login`).
     * @returns {Promise<OnlineResult & { hasPassword?: boolean }>}
     */
    async createProfile(name) {
      if (me) return { ok: false, error: 'exists', message: 'This device already has a profile.' };
      const r = await call('POST', '/players', { body: { name } });
      if (r.status === 409 && r.body && r.body.error === 'name_taken') return { ...failure(r), hasPassword: !!r.body.hasPassword };
      if (r.status !== 201) return failure(r);
      me = { id: r.body.id, name: r.body.name, token: r.body.token, best: {}, drops: Number.isFinite(r.body.drops) ? r.body.drops : null, pw: false };
      saveMe();
      garage = {};
      saveGarage();
      boards.clear();
      noteEarned(me.drops || 0, 'welcome');
      emit();
      flush(); // laps driven before the profile existed
      flushClaims();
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
    // ---------------------------------------------------------------- the password
    /**
     * Sign in to a profile that has a password, on a device without a profile. This device gets a token of its own;
     * the profile's drops, garage and career are read like at a start. A wrong name or password: `wrong_password`.
     * @returns {Promise<OnlineResult>} `{ ok: true, profile }`
     */
    async login(name, password) {
      if (me) return { ok: false, error: 'exists', message: 'This device already has a profile.' };
      const r = await call('POST', '/login', { body: { name, password } });
      // a 401 here is a wrong password, not a token that stopped working: nothing to forget
      if (r.status === 401) return { ok: false, error: 'wrong_password', message: String((r.body && r.body.message) || 'That name and password do not match.') };
      if (r.status !== 200) return failure(r);
      me = { id: String(r.body.id), name: String(r.body.name), token: String(r.body.token), best: {}, drops: Number.isFinite(r.body.drops) ? r.body.drops : null, pw: true };
      saveMe();
      garage = {};
      saveGarage();
      boards.clear();
      career = null;
      careerNews = null;
      extras = null;
      emit();
      online.start(); // the garage, the career and the laps kept here: not waited for, the player is in
      return { ok: true, profile: online.profile };
    },
    /**
     * Give the profile a password, or a new one (the old one is not asked for: a device that is signed in may do
     * it). Every other device is signed out and has to sign in with the new password; this one gets a new token.
     * @returns {Promise<OnlineResult>} `{ ok: true, changed }`: `changed` when there was a password before
     */
    async setPassword(password) {
      if (!me) return { ok: false, error: 'no_profile', message: 'Choose a name first.' };
      if (swapping) await swapping;
      if (!me) return { ok: false, error: 'no_profile', message: 'Choose a name first.' };
      const had = me.pw === true;
      const id = me.id;
      // the server takes the old token away the moment it answers: other requests wait for the new one (see call)
      let done = () => {};
      swapping = new Promise((resolve) => { done = () => resolve(); });
      try {
        const r = await call('PUT', '/me/password', { auth: true, body: { password }, swaps: true });
        if (r.status !== 200) return failure(r);
        if (me && me.id === id) { me.token = String(r.body.token); me.pw = true; saveMe(); }
        emit();
        return { ok: true, changed: had };
      } finally {
        swapping = null;
        done();
      }
    },
    /**
     * Sign this device out: the profile stays on the server and is opened again with its password. Only for a profile
     * that has one. Laps still waiting to be sent are dropped, so they cannot end up under another name.
     * @returns {Promise<OnlineResult>}
     */
    async signOut() {
      if (!me) return { ok: true };
      if (me.pw !== true) return { ok: false, error: 'no_password', message: 'Add a password first, so you can sign in again.' };
      const r = await call('DELETE', '/me/session', { auth: true });
      if (r.status !== 204 && r.status !== 401) return failure(r);
      outbox = {};
      saveOutbox();
      for (const k of Object.keys(results)) delete results[k];
      forget();
      return { ok: true };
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

    // ---------------------------------------------------------------- oil drops
    /**
     * A single-player race or session ended: report it for its few drops (src/online/rewards.js). Kept until the
     * server has it. `r`: { mode, position, total, finished, medal, carId?, trackId?, event?, stats? }. Mode 'mp' (a
     * multiplayer race the relay already paid) carries only the counters for the day's challenges (`stats`).
     */
    claim(r) {
      if (state === 'disabled') return false;
      const id = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
      claims.push({
        id, mode: r.mode, position: r.position | 0, total: r.total | 0, finished: !!r.finished, medal: r.medal || null,
        carId: r.carId || null, trackId: r.trackId || null, event: !!r.event, stats: r.stats || null,
        conditions: r.conditions === 'night' || r.conditions === 'rain' ? r.conditions : 'day', mirror: !!r.mirror, paint: r.paint || null,
      });
      if (claims.length > CLAIMS_MAX) claims = claims.slice(-CLAIMS_MAX);
      saveClaims();
      flushClaims();
      return true;
    },
    /** The relay saved a multiplayer race: `{ matchId, drops, balance }` from its 'reward' message. */
    noteReward(r) {
      if (!r || !me) return;
      setDrops(r.balance);
      noteEarned(r.drops | 0, 'match');
      noteCareer(r.career, r.rank, true);
      emit();
    },

    // ---------------------------------------------------------------- the career (src/online/career.js)
    /** What the last reported race changed: { xp, total, level, levelBefore, into, need, unlocks, challenges, streak, rank, at }, or null. */
    get lastCareer() { return careerNews; },
    /** The career as last read with career() (kept up to date by the races since), or null. */
    get careerInfo() { return career; },
    /** The cosmetics the player picked ({ trail, flame, horn, frame, gold }), or null before the career was read. */
    get look() { return career ? career.look : null; },
    /** Read the career: level, look, mastery, today's challenges, the streak, the season, ranked and the event. @returns {Promise<OnlineResult>} */
    async career() {
      if (!me) return { ok: false, error: 'no_profile', message: 'Choose a name first.' };
      const r = await call('GET', '/me/career', { auth: true });
      if (r.status !== 200) return failure(r);
      career = r.body;
      emit();
      return { ok: true, career };
    },
    /** Pick cosmetics (only unlocked ones): `{ ok: true, look }`. @param {Record<string, string | null>} look @returns {Promise<OnlineResult>} */
    async setLook(look) {
      if (!me) return { ok: false, error: 'no_profile', message: 'Choose a name first.' };
      const r = await call('PUT', '/me/look', { auth: true, body: { look } });
      if (r.status !== 200) return failure(r);
      if (career) career = { ...career, look: r.body.look };
      emit();
      return { ok: true, look: r.body.look };
    },
    /** This week's event and its board: `{ ok: true, event: { week, trackId, twist, start, end, entries, me } }`. @returns {Promise<OnlineResult>} */
    async eventBoard() {
      const r = await call('GET', '/events/current', { auth: !!me });
      return r.status === 200 ? { ok: true, event: r.body } : failure(r);
    },
    /** The season's ranked top 10: `{ ok: true, season, entries: [{ rank, name, rating, tier, you }] }`. @returns {Promise<OnlineResult>} */
    async rankedTop() {
      const r = await call('GET', '/ranked/top', { auth: !!me });
      return r.status === 200 ? { ok: true, season: r.body.season, entries: r.body.entries || [] } : failure(r);
    },

    // ---------------------------------------------------------------- achievements, collection, rivals, crews, cups
    /** As last read with extras(): { achievements, collection, rivals, welcome, crew, crewInvites, cup, news }, or null. */
    get extrasInfo() { return extras; },
    /** Read it all (also gives the achievements no race reports: friends, the level, a crew). @returns {Promise<OnlineResult>} */
    async extras() {
      if (!me) return { ok: false, error: 'no_profile', message: 'Choose a name first.' };
      const r = await call('GET', '/me/extras', { auth: true });
      if (r.status !== 200) return failure(r);
      extras = r.body;
      paintVouchers = r.body.paintVouchers | 0;
      if (r.body.achievements && r.body.achievements.fresh && r.body.achievements.fresh.length) {
        const drops = r.body.achievements.fresh.reduce((n, a) => n + (a.drops | 0), 0);
        if (me && Number.isFinite(me.drops)) setDrops(me.drops + drops);
      }
      emit();
      return { ok: true, extras };
    },
    /** The news about beaten ghost challenges was shown. */
    async newsSeen() {
      if (extras && extras.news) extras.news.ghost = [];
      emit();
      if (me) await call('POST', '/me/news/seen', { auth: true });
    },
    /** The caller's record against these profile ids (the players of a lobby): `{ ok: true, rivals }`. @returns {Promise<OnlineResult>} */
    async rivalsFor(ids) {
      if (!me || !ids || !ids.length) return { ok: true, rivals: [] };
      const r = await call('GET', '/me/rivals?ids=' + ids.map(encodeURIComponent).join(','), { auth: true });
      return r.status === 200 ? { ok: true, rivals: r.body.rivals || [] } : failure(r);
    },
    /** A "beat my lap" link for the caller's best lap on a board: `{ ok: true, challenge: { code, trackId, lapMs, ... } }`. @returns {Promise<OnlineResult>} */
    async challengeCreate(trackId) {
      if (!me) return { ok: false, error: 'no_profile', message: 'Choose a name first.' };
      const r = await call('POST', '/me/challenges', { auth: true, body: { trackId } });
      return r.status === 200 ? { ok: true, challenge: r.body } : failure(r);
    },
    /** The lap behind a link: `{ ok: true, challenge: { code, trackId, track, mirror, name, lapId, lapMs, carId, current } }`. @returns {Promise<OnlineResult>} */
    async challengeGet(code) {
      const r = await call('GET', '/challenges/' + encodeURIComponent(String(code).toUpperCase()));
      return r.status === 200 ? { ok: true, challenge: r.body } : failure(r);
    },
    /** Race against a link (laps on its board carry its code), or null to stop. */
    setChallenge(c) { challenge = c && c.code && c.trackId ? { code: String(c.code), trackId: String(c.trackId) } : null; challengeNews = null; },
    get challenge() { return challenge; },
    /** The server's answer for the last lap posted against the challenge, or null. */
    get challengeResult() { return challengeNews; },

    /** Crews by name or tag (the week's best without `q`): `{ ok: true, week, crews, mine }`. @returns {Promise<OnlineResult>} */
    async crewSearch(q) {
      const r = await call('GET', '/crews' + (q ? '?q=' + encodeURIComponent(q) : ''), { auth: !!me });
      return r.status === 200 ? { ok: true, week: r.body.week, crews: r.body.crews || [], mine: r.body.mine || null } : failure(r);
    },
    /** @returns {Promise<OnlineResult>} `{ ok: true, crew }` */
    async crewGet(id) {
      const r = await call('GET', '/crews/' + encodeURIComponent(id), { auth: !!me });
      return r.status === 200 ? { ok: true, crew: r.body.crew } : failure(r);
    },
    /** Start a crew, or join one (`id`). @returns {Promise<OnlineResult>} `{ ok: true, crew }` */
    async crewCreate(name, tag, open = true) { return crewChange(await call('POST', '/crews', { auth: true, body: { name, tag, open } })); },
    async crewJoin(id) { return crewChange(await call('POST', '/crews/' + encodeURIComponent(id) + '/join', { auth: true })); },
    async crewOpen(open) { return crewChange(await call('PATCH', '/me/crew', { auth: true, body: { open } })); },
    async crewKick(id) { return crewChange(await call('DELETE', '/me/crew/members/' + encodeURIComponent(id), { auth: true })); },
    /** @returns {Promise<OnlineResult>} */
    async crewLeave() {
      const r = await call('DELETE', '/me/crew', { auth: true });
      if (r.status !== 204) return failure(r);
      if (extras) extras.crew = null;
      emit();
      return { ok: true };
    },
    /** Ask a driver into the caller's crew, by name. @returns {Promise<OnlineResult>} `{ ok: true, name }` */
    async crewInvite(name) {
      const r = await call('POST', '/me/crew/invites', { auth: true, body: { name } });
      return r.status === 200 ? { ok: true, name: r.body.name } : failure(r);
    },
    /** Turn down a crew's invite. */
    async crewDecline(id) {
      if (extras) extras.crewInvites = (extras.crewInvites || []).filter((x) => x.id !== id);
      emit();
      await call('DELETE', '/me/crew/invites/' + encodeURIComponent(id), { auth: true });
    },
    /** This weekend's cup and its best finishers: `{ ok: true, cup }`. @returns {Promise<OnlineResult>} */
    async cupInfo() {
      const r = await call('GET', '/cups/current', { auth: !!me });
      return r.status === 200 ? { ok: true, cup: r.body } : failure(r);
    },
    /** The relay finished a cup: `you` from its 'cup' message ({ place, trophy, best, xp, drops, achievements }). */
    noteCup(you) {
      if (!you || !me) return;
      if (Number.isFinite(me.drops) && you.drops > 0) setDrops(me.drops + you.drops);
      if (extras) {
        for (const a of you.achievements || []) extras.achievements.earned[a.id] = new Date().toISOString();
        if (extras.cup) extras.cup.best = { place: you.best, points: you.points, trophy: you.bestTrophy };
      }
      emit();
    },

    // ---------------------------------------------------------------- the garage
    /** What is bought and fitted for one car: { owned, build } (stock and nothing bought when there is nothing). */
    carGarage(carId) {
      const c = garage[carId];
      return c ? { owned: cleanOwned(c.owned), build: buildFor(carId, c.build) } : { owned: cleanOwned(null), build: buildFor(carId, null) };
    },
    /** The build to race with in this car, or null for a stock car. */
    buildFor(carId) {
      const c = me ? garage[carId] : null;
      return c && !isStock(c.build) ? buildFor(carId, c.build) : null;
    },
    /** Read the garage and the balance from the server. @returns {Promise<OnlineResult>} */
    async loadGarage() {
      if (!me) return { ok: false, error: 'no_profile', message: 'Choose a name first.' };
      const r = await call('GET', '/me/garage', { auth: true });
      if (r.status !== 200) return failure(r);
      garage = {};
      for (const [carId, c] of Object.entries(r.body.cars || {})) garage[carId] = { owned: cleanOwned(c.owned), build: buildFor(carId, c.build) };
      saveGarage();
      setDrops(r.body.drops);
      paintVouchers = r.body.paintVouchers | 0;
      emit();
      return { ok: true };
    },
    /** free paint shops waiting to be used (the welcome-back gift) */
    get paintVouchers() { return me ? paintVouchers : 0; },
    /**
     * Buy a part ('engine' | 'boost' | 'spoiler' | 'wheels'), another car's power ('power', id: car id) or the paint
     * shop ('paint') for one car. @returns {Promise<OnlineResult>} `{ ok: true, drops }`
     */
    async buy(carId, slot, id) {
      if (!me) return { ok: false, error: 'no_profile', message: 'Choose a name first.' };
      const r = await call('POST', '/me/garage/buy', { auth: true, body: { carId, slot, id } });
      if (r.status !== 200) {
        if (r.body && Number.isFinite(r.body.drops)) { setDrops(r.body.drops); emit(); }
        return failure(r);
      }
      garage[carId] = { owned: cleanOwned(r.body.car.owned), build: buildFor(carId, r.body.car.build) };
      saveGarage();
      setDrops(r.body.drops);
      if (Number.isFinite(r.body.paintVouchers)) paintVouchers = r.body.paintVouchers | 0;
      emit();
      return { ok: true, drops: r.body.drops, price: r.body.price };
    },
    /** Fit owned parts, a power and a paint to one car. @returns {Promise<OnlineResult>} */
    async fit(carId, build) {
      if (!me) return { ok: false, error: 'no_profile', message: 'Choose a name first.' };
      const r = await call('PUT', '/me/garage/' + encodeURIComponent(carId), { auth: true, body: { build } });
      if (r.status !== 200) return failure(r);
      garage[carId] = { owned: cleanOwned(r.body.car.owned), build: buildFor(carId, r.body.car.build) };
      saveGarage();
      emit();
      return { ok: true };
    },

    // ---------------------------------------------------------------- cloud save
    /** The progress saved for this profile, or null. @returns {Promise<OnlineResult>} `{ ok: true, progress }` */
    async pullSave() {
      if (!me) return { ok: false, error: 'no_profile', message: 'Choose a name first.' };
      const r = await call('GET', '/me/save', { auth: true });
      if (r.status !== 200) return failure(r);
      return { ok: true, progress: r.body.progress && typeof r.body.progress === 'object' ? r.body.progress : null };
    },
    /** Store this progress for the profile. @returns {Promise<OnlineResult>} */
    async pushSave(progress) {
      if (!me) return { ok: false, error: 'no_profile', message: 'Choose a name first.' };
      const r = await call('PUT', '/me/save', { auth: true, body: { progress } });
      return r.status === 200 ? { ok: true } : failure(r);
    },

    // ---------------------------------------------------------------- match history
    /**
     * This player's multiplayer races, newest first, 20 at a time: `{ ok: true, matches: [...], more }`. `before`: the
     * id of the last match of the previous page.
     * @returns {Promise<OnlineResult>}
     */
    async matches(before) {
      if (!me) return { ok: false, error: 'no_profile', message: 'Choose a name first.' };
      const r = await call('GET', '/me/matches' + (before ? '?before=' + encodeURIComponent(before) : ''), { auth: true });
      return r.status === 200 ? { ok: true, matches: r.body.matches || [], more: !!r.body.more } : failure(r);
    },
    /** One race with every car in it: `{ ok: true, match }`. @returns {Promise<OnlineResult>} */
    async match(id) {
      const r = await call('GET', '/matches/' + encodeURIComponent(id), { auth: true });
      return r.status === 200 ? { ok: true, match: r.body } : failure(r);
    },

    // ---------------------------------------------------------------- friends
    /**
     * `{ ok: true, friends: [{ id, name, state: 'friends' | 'sent' | 'received' }], recent: [{ id, name }] }`: the
     * friend list with open requests, and players from the last races who are not on it.
     * @returns {Promise<OnlineResult>}
     */
    async friends() {
      if (!me) return { ok: false, error: 'no_profile', message: 'Choose a name first.' };
      const r = await call('GET', '/me/friends', { auth: true });
      return r.status === 200 ? { ok: true, friends: r.body.friends || [], recent: r.body.recent || [] } : failure(r);
    },
    /** Send a request, by name or id (or take theirs, when they sent one). `{ ok: true, friend: { id, name, state } }`. */
    /** @param {{ name?: string, id?: string }} [who] */
    async addFriend({ name, id } = {}) {
      if (!me) return { ok: false, error: 'no_profile', message: 'Choose a name first.' };
      const r = await call('POST', '/me/friends', { auth: true, body: id ? { id } : { name } });
      return r.status === 200 || r.status === 201 ? { ok: true, friend: r.body } : failure(r);
    },
    /** Remove a friend, or turn down / take back a request. */
    async removeFriend(id) {
      if (!me) return { ok: false, error: 'no_profile', message: 'Choose a name first.' };
      const r = await call('DELETE', '/me/friends/' + encodeURIComponent(id), { auth: true });
      return r.status === 204 ? { ok: true } : failure(r);
    },

    // ---------------------------------------------------------------- the profile on another device
    /**
     * A link that opens this profile on another device (or on this one after its data was cleared). The secret is
     * after '#', so it never reaches a server log. Anyone with the link can use the profile, until the profile gets
     * a password or a new one: that signs every other device out and ends the link. A profile with a password does
     * not need the link; the name and the password do the same.
     */
    deviceLink(origin) {
      if (!me) return null;
      const o = origin || (typeof location !== 'undefined' ? location.origin + location.pathname : '');
      return `${o}#profile=${me.token}`;
    },
    /**
     * Check a secret from a device link: `{ ok: true, profile: { id, name } }`. Does not change anything here.
     * @returns {Promise<OnlineResult>}
     */
    async checkLink(token) {
      if (!/^[A-Za-z0-9_-]{20,128}$/.test(String(token || ''))) return { ok: false, error: 'bad_link', message: 'This link is not complete.' };
      const r = await call('GET', '/me', { headers: { Authorization: 'Bearer ' + token } });
      if (r.status === 401) return { ok: false, error: 'profile_gone', message: 'This profile no longer exists.' };
      if (r.status !== 200) return failure(r);
      return { ok: /** @type {const} */ (true), profile: { id: String(r.body.id), name: String(r.body.name) } };
    },
    /** Use the profile of a device link on this device, in place of the one here (if any). @returns {Promise<OnlineResult>} */
    async useLink(token) {
      const c = await online.checkLink(token);
      if (!c.ok) return c;
      me = { id: c.profile.id, name: c.profile.name, token: String(token), best: {}, drops: null, pw: null };
      saveMe();
      garage = {};
      saveGarage();
      boards.clear();
      career = null;
      careerNews = null;
      emit();
      await online.start();
      return { ok: true, profile: online.profile };
    },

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
