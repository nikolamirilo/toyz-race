// Quick reactions in multiplayer: keys 1-6 in a race, or the reaction button. Shown as a bubble over the sender's car
// and a line in the chat. The wire carries only the index (main.js 'react' { k }).
export const REACTIONS = [
  { id: 'gg', text: 'GG', color: '#ffd24a' },
  { id: 'nice', text: 'Nice!', color: '#7dffb0' },
  { id: 'oops', text: 'Oops', color: '#ff9b5c' },
  { id: 'wow', text: 'Wow!', color: '#7fd6ff' },
  { id: 'catch', text: 'Catch me!', color: '#ff6bd1' },
  { id: 'thanks', text: 'Thanks!', color: '#c9a2ff' },
];
/** keys 1-6 (top row or keypad) -> reaction index, or -1 */
export function reactionKey(code) {
  const m = /^(?:Digit|Numpad)([1-6])$/.exec(String(code || ''));
  return m ? +m[1] - 1 : -1;
}
