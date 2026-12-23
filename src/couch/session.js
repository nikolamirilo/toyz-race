// Split screen, the screen's side (docs/SPLIT-SCREEN.md): one couch room on the relay, one seat per player, one
// phone per seat. This file keeps the seats and the flow (cars → map → race → results) and talks to the phones;
// src/couch/overlay.js draws it on the TV and main.js runs the race. No DOM, no three.js: tested in node.
//
// Nothing here is saved anywhere: names, cars and results live in this object until the session ends.
import { newKey, padUrl, readInput, cleanName, SEAT_COLORS, LOST_MS, MAX_SEATS } from './protocol.js';

export const WEATHERS = ['day', 'rain', 'night', 'random'];
export const WEATHER_NAMES = { day: 'Sunny', rain: 'Rain', night: 'Night', random: 'Random weather' };
const LAPS = [1, 2, 3, 4, 5, 6, 8];
const HUD_EVERY = 0.2; // seconds between HUD updates sent to a phone

/**
 * @param {{ net: any, cars: { id: string, name: string, color: string, accent: string, type?: string }[],
 *   tracks: { id: string, name: string, defaultLaps?: number }[], origin: string,
 *   onChange?: () => void, onStart?: (cfg: { trackId: string, laps: number, conditions: string,
 *     seats: { name: string, carId: string }[] }) => void, onEnd?: (why: string) => void, onHorn?: (seat: number) => void,
 *   onLeave?: () => void, now?: () => number, roomName?: string }} o
 */
export function createCouchSession(o) {
  const net = o.net;
  const now = o.now || (() => Date.now());
  const changed = () => { if (o.onChange) o.onChange(); };

  /** @typedef {{ index: number, key: string, url: string, color: string, peer: string | null, name: string,
   *   carIdx: number, ready: boolean, lastAt: number, input: ReturnType<typeof readInput>, fireSeen: number,
   *   specialSeen: number, fire: boolean, special: boolean, hudAt: number, hudFlag?: string, place: number }} Seat */
  /** @type {Seat[]} */
  const seats = [];
  const s = {
    seats,
    code: /** @type {string | null} */ (null),
    /** count | lobby | map | race | results */
    screen: 'count',
    trackIdx: 0,
    weather: 'random',
    laps: 3,
    /** 'random': what the screen rolled for the preview (and the race), shown on the phones too */
    rolled: '',
    error: '',
    open: false,
  };
  const listeners = [];

  function makeSeat(i) {
    const key = newKey();
    return {
      index: i, key, url: '', color: SEAT_COLORS[i % SEAT_COLORS.length], peer: null, name: '',
      carIdx: (i * 3) % o.cars.length, ready: false, lastAt: 0, input: readInput(null),
      fireSeen: 0, specialSeen: 0, fire: false, special: false, hudAt: 0, place: 0,
    };
  }
  const urlOf = (seat) => (s.code ? padUrl(o.origin, s.code, seat.index, seat.key) : '');

  /** host the room for `count` players (1…6); the phones join with the codes */
  async function start(count) {
    setSeats(count, false);
    s.error = '';
    try {
      await net.hostCouch({ name: o.roomName || 'Screen', keys: seats.map((x) => x.key) });
    } catch (e) {
      s.error = String((e && e.message) || e || 'Could not reach the game server.');
      s.screen = 'count';
      changed();
      throw e;
    }
    s.code = net.code;
    s.open = true;
    for (const x of seats) x.url = urlOf(x);
    s.screen = 'lobby';
    wire();
    changed();
  }

  function setSeats(count, tell = true) {
    count = Math.max(1, Math.min(MAX_SEATS, count | 0));
    while (seats.length > count) {
      const x = seats.pop();
      if (x && x.peer && net.kick) net.kick(x.peer);
    }
    while (seats.length < count) {
      const x = makeSeat(seats.length);
      x.url = urlOf(x);
      seats.push(x);
    }
    if (tell && s.open && net.setCouchKeys) net.setCouchKeys(seats.map((x) => x.key));
    if (tell) { for (const x of seats) x.ready = x.ready && !!x.peer; changed(); }
  }

  function wire() {
    const onMsg = (type, data, from) => message(type, data, from);
    const onPeers = (peers) => {
      const ids = new Set((peers || []).map((p) => p.id));
      let any = false;
      for (const x of seats) if (x.peer && !ids.has(x.peer)) { x.peer = null; any = true; }
      if (any) changed();
    };
    const onClose = (info) => {
      s.open = false;
      s.error = String((info && info.reason) || 'Connection lost');
      if (o.onEnd) o.onEnd('closed');
      changed();
    };
    net.on('message', onMsg);
    net.on('peers', onPeers);
    net.on('close', onClose);
    listeners.push(['message', onMsg], ['peers', onPeers], ['close', onClose]);
  }

  const seatOfPeer = (from) => seats.find((x) => x.peer === from) || null;
  const car = (x) => o.cars[((x.carIdx % o.cars.length) + o.cars.length) % o.cars.length];
  const allIn = () => seats.every((x) => x.peer && x.name);
  const allReady = () => seats.every((x) => x.peer && x.name && x.ready);

  function message(type, data, from) {
    const d = data && typeof data === 'object' ? data : {};
    if (type === 'pad-hello') {
      const i = d.seat | 0;
      const x = seats[i];
      if (!x || d.key !== x.key) return; // a code from an older session, or for a seat that is gone
      if (x.peer && x.peer !== from && net.kick) net.kick(x.peer); // the same link opened again: the newest phone wins
      x.peer = from;
      x.lastAt = now();
      const nm = cleanName(d.name);
      if (nm) x.name = nm;
      sendSeat(x);
      changed();
      return;
    }
    const x = seatOfPeer(from);
    if (!x) return;
    x.lastAt = now();
    switch (type) {
      case 'pad-in': {
        const inp = readInput(d);
        if (inp.seq && inp.seq < x.input.seq && x.input.seq - inp.seq < 1000) return; // an old packet, after a newer one
        // a tap of Item / Ultimate: the counter went up (each counts once, even if packets are lost)
        if (inp.fireN !== x.fireSeen) { if (s.screen === 'race') x.fire = true; x.fireSeen = inp.fireN; }
        if (inp.specialN !== x.specialSeen) { if (s.screen === 'race') x.special = true; x.specialSeen = inp.specialN; }
        x.input = inp;
        return;
      }
      case 'pad-name': {
        const nm = cleanName(d.name);
        if (!nm) return;
        x.name = nm;
        sendSeat(x);
        changed();
        return;
      }
      case 'pad-horn':
        if (o.onHorn) o.onHorn(x.index);
        return;
      case 'pad-pick':
        pick(x, String(d.action || ''), String(d.row || 'map'));
        return;
      default:
    }
  }

  function pick(x, action, row) {
    const lead = x.index === 0;
    if (s.screen === 'lobby') {
      if (!x.name) return;
      if (action === 'left' || action === 'right') {
        if (x.ready) return;
        x.carIdx = (x.carIdx + (action === 'left' ? -1 : 1) + o.cars.length) % o.cars.length;
      } else if (action === 'ok') x.ready = true;
      else if (action === 'back') x.ready = false;
      if (allReady()) toMap();
      else { sendAll(); changed(); }
      return;
    }
    if (s.screen === 'map' && lead) {
      const k = action === 'left' ? -1 : action === 'right' ? 1 : 0;
      if (k && row === 'map') {
        s.trackIdx = (s.trackIdx + k + o.tracks.length) % o.tracks.length;
        const t = o.tracks[s.trackIdx];
        s.laps = t.defaultLaps || 3;
      } else if (k && row === 'weather') s.weather = WEATHERS[(WEATHERS.indexOf(s.weather) + k + WEATHERS.length) % WEATHERS.length];
      else if (k && row === 'laps') s.laps = LAPS[(LAPS.indexOf(s.laps) + k + LAPS.length) % LAPS.length] || 3;
      else if (action === 'ok') { go(); return; }
      else if (action === 'back') { toLobby(); return; }
      sendAll();
      changed();
      return;
    }
    if (s.screen === 'results' && lead) {
      if (action === 'again') go();
      else if (action === 'map') toMap();
      else if (action === 'cars') toLobby();
      else if (action === 'quit' && o.onLeave) o.onLeave();
    }
  }

  function toLobby() {
    s.screen = 'lobby';
    for (const x of seats) x.ready = false;
    sendAll();
    changed();
  }
  function toMap() {
    s.screen = 'map';
    sendAll();
    changed();
  }
  /** the lead pressed Start (or Again): the race starts on the TV */
  function go() {
    if (!allIn()) { toLobby(); return; }
    s.screen = 'race';
    for (const x of seats) { x.fire = x.special = false; x.place = 0; x.hudAt = 0; x.input = readInput(null); x.input.seq = 0; }
    sendAll();
    changed();
    if (o.onStart) {
      o.onStart({
        trackId: o.tracks[s.trackIdx].id, laps: s.laps, conditions: s.weather,
        seats: seats.map((x) => ({ name: x.name || 'Player ' + (x.index + 1), carId: car(x).id })),
      });
    }
  }

  /** the race is over: places per seat (1 = winner) */
  function toResults(places) {
    s.screen = 'results';
    seats.forEach((x, i) => { x.place = (places && places[i]) || 0; });
    sendAll();
    changed();
  }

  function seatState(x) {
    const c = car(x);
    const t = o.tracks[s.trackIdx];
    const waitingFor = seats.filter((y) => !(y.peer && y.name && y.ready)).length;
    const screen = !x.name ? 'name' : s.screen === 'lobby' ? 'car' : s.screen;
    return {
      seat: x.index, seatColor: x.color, lead: x.index === 0, screen, players: seats.length, name: x.name,
      carId: c.id, carColor: c.color, carAccent: c.accent, carType: c.type || '',
      ready: x.ready, waiting: waitingFor ? `waiting for ${waitingFor}` : '',
      trackName: t ? t.name : '', laps: s.laps,
      weather: (WEATHER_NAMES[s.weather] || s.weather) + (s.weather === 'random' && s.rolled ? ' · ' + (WEATHER_NAMES[s.rolled] || s.rolled) : ''),
      place: x.place || 0,
    };
  }
  function sendSeat(x) { if (x.peer && net.connected) net.send('pad-seat', seatState(x), x.peer); }
  function sendAll() { for (const x of seats) sendSeat(x); }

  return Object.assign(s, {
    start,
    setCount: (n) => setSeats(n, true),
    toLobby, toMap, toResults, go,
    carOf: car,
    track: () => o.tracks[s.trackIdx],
    allIn, allReady,
    /** a seat's controls for this frame; Item / Ultimate are true once per tap */
    controls(i, out) {
      const x = seats[i];
      out.throttle = 0; out.steer = 0; out.handbrake = false; out.fire = false; out.special = false;
      if (!x || !s.screen || s.screen !== 'race' || lost(x)) return out;
      out.throttle = x.input.throttle;
      out.steer = x.input.steer;
      out.handbrake = x.input.handbrake;
      out.fire = x.fire; out.special = x.special;
      x.fire = x.special = false;
      return out;
    },
    /** racing: the seats whose phones have gone quiet (their cars let go, the race waits) */
    lostSeats() { return s.screen === 'race' ? seats.filter(lost) : []; },
    /** the little HUD on a phone, a few times a second */
    hud(i, data, dt) {
      const x = seats[i];
      if (!x || !x.peer) return;
      x.hudAt -= dt;
      // a new item or the power coming ready goes to the phone at once, the rest five times a second
      const flag = (data.item || '') + '|' + (data.meter >= 1);
      if (x.hudAt > 0 && flag === x.hudFlag) return;
      x.hudFlag = flag;
      x.hudAt = HUD_EVERY;
      net.send('pad-hud', data, x.peer);
    },
    /** the screen rolled the random weather: the phones show it too */
    setRolled(kind) { if (kind !== s.rolled) { s.rolled = kind; if (s.screen === 'map') sendAll(); } },
    pickTrack(k) { pick(seats[0] || makeSeat(0), k < 0 ? 'left' : 'right', 'map'); },
    setTrack(id) { const i = o.tracks.findIndex((t) => t.id === id); if (i >= 0) { s.trackIdx = i; s.laps = o.tracks[i].defaultLaps || 3; sendAll(); changed(); } },
    close() {
      for (const [ev, fn] of listeners) net.off(ev, fn);
      listeners.length = 0;
      if (s.open) net.leave();
      s.open = false;
      seats.length = 0;
      s.screen = 'count';
    },
  });

  function lost(x) { return !x.peer || now() - x.lastAt > LOST_MS; }
}
