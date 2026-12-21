// Toyz Race — the guided first race: a short race on an easy track with a coach panel that teaches, one step at a
// time, driving, the drift boost, items and the ultimate. Each step waits for the player to do the thing (and moves
// on by itself after a while, so nobody is stuck). The integrator owns the panel and the race; this is the script.

/** the race the tutorial runs */
export const TUTORIAL_RACE = { mode: 'race', trackId: 'garden', laps: 2, opponents: 3, difficulty: 'easy', conditions: 'day', mirror: false };

/** how the controls are named on this device */
function labels(kind) {
  if (kind === 'touch') return { drive: null, drift: ['DRIFT'], item: ['ITEM'], ult: ['POWER'] };
  if (kind === 'pad') return { drive: ['RT'], drift: ['A'], item: ['X'], ult: ['Y'] };
  return { drive: ['↑', '←', '→'], drift: ['SHIFT'], item: ['SPACE'], ult: ['E'] };
}

/**
 * @param {{ race: any, kind: () => 'keys' | 'touch' | 'pad', autoGas: () => boolean, coach: (view: any) => void, play?: (name: string) => void }} o
 */
export function createTutorial({ race, kind, autoGas, coach, play = () => {} }) {
  const me = race.player;
  const steps = [
    {
      id: 'drive', title: 'Drive', keys: (l) => l.drive, limit: 0,
      text: (k) => (k === 'touch'
        ? (autoGas() ? 'Your car drives by itself. Steer with your left thumb.' : 'Hold GAS and steer with your left thumb.')
        : k === 'pad' ? 'Hold the right trigger to drive. Steer with the left stick.' : 'Hold the up arrow to drive. Steer with left and right.'),
    },
    {
      id: 'drift', title: 'Drift for a boost', keys: (l) => l.drift, limit: 45,
      text: () => 'Hold drift through a corner. When the sparks turn blue, let go and you get a boost.',
    },
    {
      id: 'item', title: 'Grab an item', keys: () => null, limit: 0,
      text: () => 'Drive through a box with a question mark.',
    },
    {
      id: 'use', title: 'Use your item', keys: (l) => l.item, limit: 30,
      text: () => 'You are holding an item. Fire it now.',
    },
    {
      id: 'ult', title: 'Your ultimate', keys: (l) => l.ult, limit: 30,
      text: () => 'Drifts, tricks and hits fill the meter. It is full now, so use it.',
    },
    {
      id: 'finish', title: 'Finish the race', keys: () => null, limit: 0,
      text: () => 'That is everything. Cross the line to finish.',
    },
  ];
  let i = -1, since = 0, hold = 0, ended = false, moved = 0, lastKind = '';
  const lastPos = { x: me.pos.x, z: me.pos.z };

  function view(done = false) {
    const s = steps[i], k = kind();
    return { n: i + 1, total: steps.length, title: s.title, text: s.text(k), keys: s.keys(labels(k)), done };
  }
  function enter(n) {
    i = n;
    since = 0;
    hold = 0;
    const s = steps[i];
    if (s.id === 'item' && race.info(me).item) { enter(i + 1); return; } // already holding one
    if (s.id === 'use' && !race.info(me).item) race.giveItem(me, 'turbo');
    if (s.id === 'ult') race.fillMeter(me, 1);
    lastKind = kind();
    coach(view());
  }
  /** the step is done: a tick for a moment, then the next one */
  function complete() {
    if (hold > 0 || ended || i >= steps.length - 1) return;
    hold = 1.1;
    coach(view(true));
    play('ui-select');
  }
  const on = (id) => i >= 0 && steps[i].id === id && hold <= 0;
  race.on('driftBoost', (car) => { if (car === me && on('drift')) complete(); });
  race.on('pickup', (car) => { if (car === me && on('item')) complete(); });
  race.on('fire', (car) => { if (car === me && on('use')) complete(); });
  race.on('special', (car, power) => { if (car === me && power && on('ult')) complete(); });

  return {
    get step() { return i >= 0 ? steps[i].id : null; },
    /** once per frame while the race runs */
    update(dt) {
      if (ended || race.state !== 'racing') return;
      if (i < 0) { enter(0); return; }
      if (hold > 0) {
        hold -= dt;
        if (hold <= 0) enter(i + 1);
        return;
      }
      since += dt;
      const s = steps[i];
      // the panel names the controls in use: a pad picked up or put down changes the words
      const k = kind();
      if (k !== lastKind) { lastKind = k; coach(view()); }
      if (s.id === 'drive') {
        moved += Math.hypot(me.pos.x - lastPos.x, me.pos.z - lastPos.z);
        if (moved > 45 && since > 2.5) complete();
      } else if (s.id === 'item') {
        if (race.info(me).item) complete();
        else if (since > 14) race.giveItem(me, 'turbo'); // no box in reach: here is one
      } else if (s.id === 'use') {
        if (!race.info(me).item && since > 0.5) complete(); // used (or lost) it
      }
      lastPos.x = me.pos.x; lastPos.z = me.pos.z;
      if (s.limit > 0 && since > s.limit) complete(); // nobody is stuck on a step
    },
    /** the race is over or left: the panel goes */
    end() {
      if (ended) return;
      ended = true;
      coach(null);
    },
  };
}
