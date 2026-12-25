// Toyz Race — rules for the public names on the leaderboards (docs/DATABASE.md, section 3.1).
//
// A name is 2 to 12 characters: letters and digits of any alphabet, plus single spaces, dots, dashes and underscores
// between them. Two names are the same name when their keys match: the key ignores case and those separators, so
// "Ana", "ANA" and "A_n.a" cannot all exist.
//
// Known gap: letters that look alike in two alphabets. A name may not mix Latin, Cyrillic and Greek letters, which
// stops the common trick (one Cyrillic "а" inside a Latin name). A name written entirely in one alphabet can still
// look like a name written in another.

export const NAME_MIN = 2;
export const NAME_MAX = 12;

// Names nobody can take: the game's own labels, and words that would read as an official account.
const RESERVED = new Set([
  'player', 'you', 'host', 'guest', 'bot', 'spectator', 'admin', 'administrator', 'moderator', 'mod', 'system', 'staff',
  'support', 'official', 'toyz', 'toyzrace', 'anonymous', 'anon', 'null', 'undefined', 'unknown', 'nobody',
]);

// Rude words, matched anywhere in the key after undoing the usual digit-for-letter spellings. Kept short and to words
// that do not hide inside ordinary names; add your own with the NAME_BLOCKLIST variable (comma-separated).
const BLOCKED = [
  'fuck', 'shit', 'cunt', 'bitch', 'nigger', 'nigga', 'faggot', 'retard', 'whore', 'slut', 'rapist', 'nazi', 'hitler',
  'penis', 'vagina', 'porn',
];
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', 9: 'g' };

const ALLOWED = /^[\p{L}\p{N}]+(?:[ ._-][\p{L}\p{N}]+)*$/u;
const SCRIPTS = [/\p{Script=Latin}/u, /\p{Script=Cyrillic}/u, /\p{Script=Greek}/u];

/** Words from NAME_BLOCKLIST ("word,other word"), lower-cased, without separators. */
export function parseBlocklist(value) {
  return String(value || '').split(',').map((w) => w.normalize('NFKC').toLowerCase().replace(/[ ._-]/g, '')).filter((w) => w.length >= 2);
}

/** How a name is written down: NFKC folds the "same letter, other code point" forms into the plain ones. */
const tidy = (raw) => raw.normalize('NFKC').replace(/\s+/g, ' ').trim();
/** The form two names are compared in: lower case, without the separators. */
const keyOf = (name) => name.toLowerCase().replace(/[ ._-]/g, '');

/**
 * The key a typed name is looked up by when a player signs in, or '' for something that cannot be a name. No word
 * lists here: a name that was given out still signs in after the lists changed.
 * @param {unknown} raw
 */
export function nameKey(raw) {
  if (typeof raw !== 'string' || raw.length > 200) return '';
  const name = tidy(raw);
  const len = [...name].length;
  return len >= NAME_MIN && len <= NAME_MAX ? keyOf(name) : '';
}

/**
 * Check a name typed by a player.
 * @param {unknown} raw
 * @param {{ extraBlocked?: string[] }} [opts]
 * @returns {{ ok: true, name: string, key: string } | { ok: false, reason: string, message: string }}
 */
export function checkName(raw, { extraBlocked = [] } = {}) {
  const bad = (reason, message) => /** @type {const} */ ({ ok: false, reason, message });
  if (typeof raw !== 'string') return bad('missing', 'Type a name first.');
  const name = tidy(raw); // full-width letters and ligatures become the plain ones
  const len = [...name].length;
  if (len < NAME_MIN) return bad('short', `A name needs at least ${NAME_MIN} characters.`);
  if (len > NAME_MAX) return bad('long', `A name can have at most ${NAME_MAX} characters.`);
  if (!ALLOWED.test(name)) return bad('chars', 'Use letters and digits; a space, dot, dash or underscore may sit between them.');
  if (SCRIPTS.filter((re) => re.test(name)).length > 1) return bad('mixed', 'Use letters from one alphabet only.');
  const key = keyOf(name);
  if (RESERVED.has(key)) return bad('reserved', 'That name is reserved. Pick another one.');
  const plain = key.replace(/[01345789]/g, (c) => LEET[c]);
  for (const w of [...BLOCKED, ...extraBlocked]) {
    if (key.includes(w) || plain.includes(w)) return bad('blocked', 'That name is not allowed. Pick another one.');
  }
  return { ok: true, name, key };
}
