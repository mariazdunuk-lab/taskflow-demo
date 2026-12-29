import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Buffer } from 'node:buffer';
import { HttpError, methodNotAllowed, readJson } from './http.js';

const derive = promisify(scrypt);
const scryptOptions = { N: 16_384, r: 8, p: 5, maxmem: 64 * 1024 * 1024 };
const sessionSeconds = 8 * 60 * 60;
const loginWindowSeconds = 5 * 60;
const now = () => Math.floor(Date.now() / 1000);
const sha256 = value => createHash('sha256').update(value).digest('hex');

function credentials(data) {
  const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
  const { password } = data;
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    || typeof password !== 'string' || password.length < 12 || password.length > 128) {
    throw new HttpError(400, 'Invalid email or password');
  }
  return { email, password };
}

function passwordKey(password, salt) {
  return derive(password, Buffer.from(salt, 'hex'), 32, scryptOptions);
}

function newSession(db, user) {
  const token = randomBytes(32).toString('hex');
  const timestamp = now();
  const clean = db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(timestamp);
  const insert = db.prepare(`
    INSERT INTO sessions (token_hash, user_id, expires_at)
    SELECT ?, id, ? FROM users WHERE id = ?
  `).bind(sha256(token), timestamp + sessionSeconds, user.id);
  return { statements: [clean, insert], result: { token, user } };
}

async function register(request, db) {
  const { email, password } = credentials(await readJson(request));
  const salt = randomBytes(16).toString('hex');
  const passwordHash = (await passwordKey(password, salt)).toString('hex');
  const user = { id: crypto.randomUUID(), email };
  const session = newSession(db, user);
  const insert = db.prepare(`
    INSERT INTO users (id, email, password_hash, salt)
    VALUES (?, ?, ?, ?) ON CONFLICT(email) DO NOTHING
  `).bind(user.id, email, passwordHash, salt);
  const [created] = await db.batch([insert, ...session.statements]);
  if (!created.meta.changes) throw new HttpError(409, 'Email already registered');
  return session.result;
}

async function reserveLoginAttempt(db, email) {
  const timestamp = now();
  const key = sha256(email);
  const [, update, window] = await db.batch([
    db.prepare('DELETE FROM login_limits WHERE reset_at <= ?').bind(timestamp),
    db.prepare(`
      INSERT INTO login_limits (email_hash, attempts, reset_at) VALUES (?, 1, ?)
      ON CONFLICT(email_hash) DO UPDATE SET attempts = attempts + 1
      WHERE attempts < 5
    `).bind(key, timestamp + loginWindowSeconds),
    db.prepare('SELECT reset_at FROM login_limits WHERE email_hash = ?').bind(key),
  ]);
  if (update.meta.changes === 0) {
    const retryAfter = Math.max(1, window.results[0].reset_at - timestamp);
    throw new HttpError(429, 'Too many login attempts', { 'Retry-After': String(retryAfter) });
  }
}

async function login(request, db) {
  const { email, password } = credentials(await readJson(request));
  await reserveLoginAttempt(db, email);
  const account = await db.prepare('SELECT id, email, salt, password_hash FROM users WHERE email = ?')
    .bind(email).first();
  const actual = await passwordKey(password, account?.salt ?? '00'.repeat(16));
  const expected = Buffer.from(account?.password_hash ?? '00'.repeat(32), 'hex');
  if (!timingSafeEqual(actual, expected) || !account) throw new HttpError(401, 'Invalid credentials');
  const session = newSession(db, { id: account.id, email: account.email });
  await db.batch(session.statements);
  return session.result;
}

export async function currentUser(request, db) {
  const token = request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1];
  if (!token) throw new HttpError(401, 'Unauthorized');
  const tokenHash = sha256(token);
  const user = await db.prepare(`
    SELECT u.id, u.email
    FROM sessions s JOIN users u ON s.user_id = u.id
    WHERE s.token_hash = ? AND s.expires_at > ?
  `).bind(tokenHash, now()).first();
  if (!user) throw new HttpError(401, 'Unauthorized');
  return { ...user, tokenHash };
}

export async function authRoute(request, db, path, json) {
  if (path === '/api/auth/register') {
    if (request.method !== 'POST') return methodNotAllowed(json, 'POST, OPTIONS');
    return json(await register(request, db), 201);
  }
  if (path === '/api/auth/login') {
    if (request.method !== 'POST') return methodNotAllowed(json, 'POST, OPTIONS');
    return json(await login(request, db));
  }
  if (path === '/api/auth/me') {
    if (request.method !== 'GET') return methodNotAllowed(json, 'GET, OPTIONS');
    const { id, email } = await currentUser(request, db);
    return json({ id, email });
  }
  if (path === '/api/auth/logout') {
    if (request.method !== 'POST') return methodNotAllowed(json, 'POST, OPTIONS');
    const { tokenHash } = await currentUser(request, db);
    await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    return json({ ok: true });
  }
  throw new HttpError(404, 'Not found');
}
