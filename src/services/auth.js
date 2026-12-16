// Local sign-in, sessions and the MCP token.
//
// Passwords: scrypt with a random 16-byte salt per user, stored as "scrypt$<salt>$<hash>".
// A salt means two people with the same password get different hashes, so one cracked
// hash or a precomputed table does not unlock everybody. Comparison is constant-time.
//
// Sessions: a random 32-byte token goes to the browser in a cookie; the database keeps only
// its SHA-256. Somebody who reads the sessions table cannot use what they read.
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { config } from '../config.js';
import { badRequest, conflict, unauthorized } from '../errors.js';
import * as users from '../data/users.js';

const scrypt = promisify(scryptCb);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name });
export const hashToken = (token) => createHash('sha256').update(token).digest('hex');

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifyPassword(password, stored) {
  const [scheme, salt, hash] = String(stored ?? '').split('$');
  // Keep the derivation cost the same for absent and Google-only accounts.
  const expected = Buffer.from(hash ?? '', 'base64');
  const actual = await scrypt(password, Buffer.from(salt ?? '', 'base64'), 64);
  return scheme === 'scrypt' && Boolean(salt) && expected.length === 64 && timingSafeEqual(actual, expected);
}

/** Start a session for a user. Returns the raw token: it exists only in this return value and the cookie. */
export async function startSession(db, userId, kind = 'web') {
  const token = randomBytes(32).toString('base64url');
  await users.createSession(db, { tokenHash: hashToken(token), userId, kind, days: kind === 'mcp' ? 90 : config.sessionDays });
  return token;
}

export function checkSignUp({ email, name, password }) {
  const clean = { email: String(email ?? '').trim(), name: String(name ?? '').trim(), password: String(password ?? '') };
  if (!EMAIL.test(clean.email)) throw badRequest('Enter a valid email address.');
  if (clean.name.length < 2 || clean.name.length > 60) throw badRequest('Enter your name (2 to 60 characters).');
  if (clean.password.length < 8) throw badRequest('Use a password of at least 8 characters.');
  if (clean.password.length > 200) throw badRequest('That password is too long.');
  return clean;
}

export async function register(db, input) {
  const { email, name, password } = checkSignUp(input);
  const existing = await users.byEmail(db, email);
  if (existing) {
    throw conflict(existing.passwordHash
      ? 'An account with this email already exists. Sign in instead.'
      : 'This email already has an account through Google. Use "Continue with Google".');
  }
  const passwordHash = await hashPassword(password);
  return db.tx(async (t) => {
    const user = await users.create(t, { email, name, passwordHash });
    return { user: publicUser(user), token: await startSession(t, user.id) };
  });
}

export async function login(db, { email, password }) {
  const user = await users.byEmail(db, String(email ?? '').trim());
  // Same sentence whether the email is unknown or the password is wrong: no account probing.
  const ok = await verifyPassword(String(password ?? ''), user?.passwordHash);
  if (!ok) throw unauthorized('Email or password is incorrect.');
  return { user: publicUser(user), token: await startSession(db, user.id) };
}

export async function userForToken(db, token) {
  if (!token) return null;
  return (await users.userForSession(db, hashToken(token))) ?? null;
}

export async function logout(db, token) {
  if (token) await users.deleteSession(db, hashToken(token));
}

export function requireUser(user) {
  if (!user) throw unauthorized();
  return user;
}

/** A long-lived token for the MCP server. It is an ordinary session: it can do what the user can, nothing more. */
export async function createMcpToken(db, user) {
  requireUser(user);
  return startSession(db, user.id, 'mcp');
}

/**
 * The one HTTP detail in this layer, on purpose: the cookie must live exactly as long as the
 * session row, and keeping both numbers here means they cannot drift apart.
 */
export const cookieOptions = () => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: config.production,
  path: '/',
  maxAge: config.sessionDays * 24 * 60 * 60 * 1000,
});
