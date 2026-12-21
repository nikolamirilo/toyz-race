// Toyz Race — the race conditions as data (no three.js here: the menus import this). The looks are in conditions.js.
export const CONDITIONS = ['day', 'night', 'rain'];
/** what the track screen and the lobby offer ('random' is rolled by whoever starts the race) */
export const CONDITION_CHOICES = [
  { value: 'random', label: 'Random' }, { value: 'day', label: 'Day' }, { value: 'night', label: 'Night' }, { value: 'rain', label: 'Rain' },
];
/** tracks under a roof: Random never rolls rain there (it can still be picked) */
export const INDOOR_TRACKS = ['kitchen', 'bedroom', 'toyshop'];
/** a concrete condition for a choice: random races are day 60 %, night 20 %, rain 20 % (indoors: day 70 %, night 30 %) */
export function rollCondition(choice, trackId = '', rnd = Math.random) {
  if (CONDITIONS.includes(choice)) return choice;
  const r = rnd();
  if (INDOOR_TRACKS.includes(trackId)) return r < 0.7 ? 'day' : 'night';
  return r < 0.6 ? 'day' : r < 0.8 ? 'night' : 'rain';
}
