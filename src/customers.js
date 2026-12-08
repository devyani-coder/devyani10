import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

// Rules for customer accounts. Usernames are stored in lowercase so "Asha" and "asha" are the same account.
export const CUSTOMER_LIMITS = {
  usernameMin: 3,
  usernameMax: 30,
  passwordMin: 8,
  passwordMax: 100,
  nameMax: 100,
};

const L = CUSTOMER_LIMITS;
const USERNAME_RE = /^[a-z0-9][a-z0-9._-]*$/;

const str = (v) => (typeof v === 'string' ? v.trim() : '');
// Passwords are kept exactly as typed (spaces count), but must be a string.
const raw = (v) => (typeof v === 'string' ? v : '');

export function normaliseUsername(v) {
  return str(v).toLowerCase();
}

function checkUsername(username) {
  if (!username) return 'Please enter a username.';
  if (username.length < L.usernameMin || username.length > L.usernameMax) {
    return `Username must be ${L.usernameMin}–${L.usernameMax} characters.`;
  }
  if (!USERNAME_RE.test(username)) {
    return 'Username can use letters, numbers, dots, dashes and underscores, and must start with a letter or number.';
  }
  return null;
}

/**
 * Checks a new account. `usernameTaken(username)` says whether the (lowercased) username exists.
 * Returns { errors } (field -> message) or { customer: { username, password, name } }.
 */
export function validateRegistration(input, { usernameTaken }) {
  const body = input && typeof input === 'object' ? input : {};
  const errors = {};

  const username = normaliseUsername(body.username);
  const usernameError = checkUsername(username);
  if (usernameError) errors.username = usernameError;
  else if (usernameTaken(username)) errors.username = 'That username is already taken. Please choose another, or log in.';

  const password = raw(body.password);
  if (!password) errors.password = 'Please enter a password.';
  else if (password.length < L.passwordMin) errors.password = `Password must be at least ${L.passwordMin} characters.`;
  else if (password.length > L.passwordMax) errors.password = `Password can be at most ${L.passwordMax} characters.`;
  else if (!/\p{L}/u.test(password) || !/\p{Nd}/u.test(password)) {
    errors.password = 'Password must contain at least one letter and one number.';
  } else if (password.trim().toLowerCase() === username) {
    errors.password = 'Password must not be the same as your username.';
  }

  const name = str(body.name);
  if (!name) errors.name = 'Please enter your name.';
  else if (name.length > L.nameMax) errors.name = `Name can be at most ${L.nameMax} characters.`;

  if (Object.keys(errors).length) return { errors };
  return { customer: { username, password, name } };
}

/**
 * Checks a login form against the same rules every account was made with, so a typo such as
 * "asha@" or a 5-character password is pointed out before the password is checked.
 * These messages only repeat the public sign-up rules; they never say whether an account exists.
 * Returns { errors } or { username, password }.
 */
export function validateLogin(input) {
  const body = input && typeof input === 'object' ? input : {};
  const errors = {};

  const username = normaliseUsername(body.username);
  if (!username) errors.username = 'Please enter your username.';
  else if (username.length < L.usernameMin || username.length > L.usernameMax) {
    errors.username = `Usernames are ${L.usernameMin}–${L.usernameMax} characters long.`;
  } else if (!USERNAME_RE.test(username)) {
    errors.username = 'Usernames only use letters, numbers, dots, dashes and underscores, and start with a letter or number.';
  }

  const password = raw(body.password);
  if (!password) errors.password = 'Please enter your password.';
  else if (password.length < L.passwordMin || password.length > L.passwordMax) {
    errors.password = `Passwords are ${L.passwordMin}–${L.passwordMax} characters long.`;
  } else if (!/\p{L}/u.test(password) || !/\p{Nd}/u.test(password)) {
    errors.password = 'Passwords contain at least one letter and one number.';
  }

  if (Object.keys(errors).length) return { errors };
  return { username, password };
}

// Passwords are never stored: only a salted scrypt hash, as "salt:hash" in hex.
export function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 32);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

export function checkPassword(password, stored) {
  const [saltHex, hashHex] = String(stored).split(':');
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  // Not real hex (e.g. "zz") decodes to zero bytes, and two empty hashes would "match" any password.
  if (!expected.length || expected.length * 2 !== hashHex.length) return false;
  const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(actual, expected);
}
