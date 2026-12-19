import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { transaction } from './db.js';
import { httpError } from './http.js';

const deriveKey = promisify(scrypt);
const scryptOptions = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const dummyHash = `${randomBytes(16).toString('hex')}:${randomBytes(64).toString('hex')}`;
const sessionLifetime = 7 * 24 * 60 * 60 * 1000;

async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await deriveKey(password, salt, 64, scryptOptions);
  return `${salt}:${key.toString('hex')}`;
}

async function matchesPassword(password, stored) {
  const [salt, expected] = stored.split(':');
  const key = await deriveKey(password, salt, 64, scryptOptions);
  return timingSafeEqual(key, Buffer.from(expected, 'hex'));
}

function tokenHash(token) {
  return createHash('sha256').update(token).digest('hex');
}

function credentials(body) {
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = body?.password;
  if (email.length > 254 || email.includes('\0') || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw httpError(400, 'Enter a valid email address.');
  }
  if (typeof password !== 'string' || password.length > 128 || password.length === 0) {
    throw httpError(400, 'Enter a password of up to 128 characters.');
  }
  return { email, password };
}

export function createAuth(pool, secureCookies) {
  const router = Router();
  const cookieName = secureCookies ? '__Host-gather_session' : 'gather_session';
  const cookieOptions = { httpOnly: true, sameSite: 'strict', secure: secureCookies, path: '/' };
  const authLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Try again in a few minutes.' },
  });

  function readToken(req) {
    const cookie = req.get('Cookie')?.split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${cookieName}=`))
      ?.slice(cookieName.length + 1);
    return /^[A-Za-z0-9_-]{43}$/.test(cookie ?? '') ? cookie : null;
  }

  async function findUser(req) {
    const token = readToken(req);
    if (!token) return null;
    const { rows } = await pool.query(`
      SELECT users.id, users.name, users.email
      FROM sessions JOIN users ON users.id = sessions.user_id
      WHERE sessions.token_hash = $1 AND sessions.expires_at > now()
    `, [tokenHash(token)]);
    return rows[0] ?? null;
  }

  async function issueSession(client, req, userId) {
    const previous = readToken(req);
    await client.query(`
      DELETE FROM sessions WHERE expires_at <= now() OR token_hash = $1
    `, [previous ? tokenHash(previous) : null]);
    const token = randomBytes(32).toString('base64url');
    await client.query(`
      INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)
    `, [tokenHash(token), userId, new Date(Date.now() + sessionLifetime)]);
    return token;
  }

  router.post('/signup', authLimit, async (req, res) => {
    const { email, password } = credentials(req.body);
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    if (!name || name.length > 80 || name.includes('\0')) {
      throw httpError(400, 'Enter a name between 1 and 80 characters.');
    }
    if (password.length < 12) throw httpError(400, 'Use at least 12 characters for your password.');
    const passwordHash = await hashPassword(password);
    const { user, token } = await transaction(pool, async (client) => {
      const { rows: [user] } = await client.query(`
        INSERT INTO users (name, email, password_hash)
        VALUES ($1, $2, $3) ON CONFLICT (email) DO NOTHING
        RETURNING id, name, email
      `, [name, email, passwordHash]);
      if (!user) throw httpError(409, 'An account already exists for this email.');
      return { user, token: await issueSession(client, req, user.id) };
    });
    res.cookie(cookieName, token, { ...cookieOptions, maxAge: sessionLifetime });
    res.status(201).json({ user });
  });

  router.post('/login', authLimit, async (req, res) => {
    const { email, password } = credentials(req.body);
    const { rows: [account] } = await pool.query(`
      SELECT id, name, email, password_hash FROM users WHERE email = $1
    `, [email]);
    const valid = await matchesPassword(password, account?.password_hash ?? dummyHash);
    if (!account || !valid) throw httpError(401, 'Email or password is incorrect.');

    const { id, name } = account;
    const token = await transaction(pool, (client) => issueSession(client, req, id));
    res.cookie(cookieName, token, { ...cookieOptions, maxAge: sessionLifetime });
    res.json({ user: { id, name, email } });
  });

  router.post('/logout', async (req, res) => {
    const token = readToken(req);
    if (token) await pool.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash(token)]);
    res.clearCookie(cookieName, cookieOptions).sendStatus(204);
  });

  router.get('/me', async (req, res) => res.json({ user: await findUser(req) }));

  async function requireUser(req, res, next) {
    req.user = await findUser(req);
    if (!req.user) throw httpError(401, 'Sign in to continue.');
    next();
  }

  return { router, requireUser };
}
