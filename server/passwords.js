// Toyz Race — passwords for player profiles (docs/DATABASE.md, section 3.1): what a new password has to look like,
// and how it is stored.
//
// A password is optional. It is hashed with scrypt, which is part of Node, and only the hash is kept. The cost numbers
// travel inside the stored text, so they can be raised later without touching the passwords that exist.

import crypto from 'node:crypto';

export const PASSWORD_MIN = 6;
export const PASSWORD_MAX = 72;

// scrypt cost: 2^15 blocks of 8 * 128 bytes is 32 MB and roughly a tenth of a second for one hash.
const LOG_N = 15;
const R = 8;
const P = 1;
const SALT_BYTES = 16;
const KEY_BYTES = 32;
/** Hashes worked out at the same moment. The rest wait: two of them hold 64 MB, and the relay shares this process. */
const AT_ONCE = 2;
/** Hashes that may wait. Past this the caller is told to try again. */
const WAITING_MAX = 24;

// The passwords everybody tries first. Compared without case, spaces and the usual separators.
const COMMON = new Set([
  '123456', '1234567', '12345678', '123456789', '1234567890', '0123456789', '012345', '654321', '987654', '987654321',
  '123123', '123321', '112233', '121212', '123123123', '102030', '123654', '147258', '159753', '246810', '135790',
  'password', 'password1', 'password123', 'passw0rd', 'pass123', 'pass1234', 'lozinka', 'lozinka1', 'sifra123',
  'qwerty', 'qwertz', 'qwerty1', 'qwerty123', 'qwertyuiop', 'asdfgh', 'asdfghjkl', 'asdf1234', 'zxcvbn', 'zxcvbnm',
  '1q2w3e', '1q2w3e4r', 'qazwsx', 'abc123', 'abcd1234', 'abcdef', 'abcdefg', 'abcdefgh', 'aabbcc', 'a1b2c3',
  'iloveyou', 'letmein', 'welcome', 'welcome1', 'secret', 'monkey', 'dragon', 'football', 'soccer', 'superman',
  'batman', 'pokemon', 'minecraft', 'roblox', 'fortnite', 'toyzrace', 'toyz123', 'racing', 'racecar', 'player1',
]);

const plain = (s) => s.toLowerCase().replace(/[\s._-]/g, '');

/**
 * Check a password a player wants to set. `name`: the profile's name, which may not be the password.
 * @param {unknown} raw
 * @param {{ name?: string }} [opts]
 * @returns {{ ok: true, password: string } | { ok: false, reason: string, message: string }}
 */
export function checkPassword(raw, { name = '' } = {}) {
  const bad = (reason, message) => /** @type {const} */ ({ ok: false, reason, message });
  if (typeof raw !== 'string' || !raw) return bad('missing', 'Type a password first.');
  const password = normalizePassword(raw);
  const len = [...password].length;
  if (len < PASSWORD_MIN) return bad('short', `A password needs at least ${PASSWORD_MIN} characters.`);
  if (len > PASSWORD_MAX) return bad('long', `A password can have at most ${PASSWORD_MAX} characters.`);
  if (/[\u0000-\u001f\u007f]/.test(password)) return bad('chars', 'That password has a character that cannot be typed again. Pick another one.');
  const p = plain(password);
  if (name && p === plain(name.normalize('NFKC'))) return bad('name', 'Your name is too easy to guess as a password. Pick another one.');
  if (new Set(p).size < 3 || COMMON.has(p)) return bad('common', 'That password is too easy to guess. Pick another one.');
  return { ok: true, password };
}

/**
 * The form a password is hashed and compared in: the same letter typed on two devices can arrive as different code
 * points (an accent as its own character, a full-width digit), and NFKC folds those into one.
 */
export function normalizePassword(raw) {
  return String(raw).normalize('NFKC');
}

// ---------------------------------------------------------------- hashing
let running = 0;
/** @type {(() => void)[]} */
const waiting = [];

/** Run `job` when one of the AT_ONCE places is free. Rejects with code 'BUSY' when too many are waiting already. */
async function inTurn(job) {
  if (running >= AT_ONCE) {
    if (waiting.length >= WAITING_MAX) throw Object.assign(new Error('too many password checks at once'), { code: 'BUSY' });
    await new Promise((go) => waiting.push(() => go(undefined)));
  } else running++;
  try {
    return await job();
  } finally {
    const next = waiting.shift();
    if (next) next(); // the place goes straight to the next one waiting
    else running--;
  }
}

function scrypt(password, salt, logN, r, p, bytes) {
  return new Promise((resolve, reject) => {
    const N = 2 ** logN;
    crypto.scrypt(Buffer.from(password, 'utf8'), salt, bytes, { N, r, p, maxmem: 256 * N * r + 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

/** The text to store for a password: 'scrypt$15$8$1$<salt>$<key>'. */
export function hashPassword(password) {
  return inTurn(async () => {
    const salt = crypto.randomBytes(SALT_BYTES);
    const key = await scrypt(normalizePassword(password), salt, LOG_N, R, P, KEY_BYTES);
    return ['scrypt', LOG_N, R, P, salt.toString('base64url'), key.toString('base64url')].join('$');
  });
}

/** Does `password` match the stored text? False for a text this code cannot read. */
export async function verifyPassword(password, stored) {
  const m = /^scrypt\$(\d{1,2})\$(\d{1,2})\$(\d{1,2})\$([A-Za-z0-9_-]{16,64})\$([A-Za-z0-9_-]{22,128})$/.exec(String(stored || ''));
  if (!m || typeof password !== 'string') return false;
  const logN = Number(m[1]), r = Number(m[2]), p = Number(m[3]);
  // only costs this server would pick itself: a damaged row must not ask for gigabytes
  if (logN < 10 || logN > 18 || r < 1 || r > 16 || p < 1 || p > 4) return false;
  const want = Buffer.from(m[5], 'base64url');
  return inTurn(async () => {
    const got = await scrypt(normalizePassword(password), Buffer.from(m[4], 'base64url'), logN, r, p, want.length);
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  });
}
