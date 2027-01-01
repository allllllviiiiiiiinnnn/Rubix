import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http, { type IncomingMessage } from 'node:http';
import path from 'node:path';
import pg from 'pg';
import { WebSocket, WebSocketServer } from 'ws';

type HeadShapeId = 'classic' | 'blocky' | 'slim';
type FaceId = 'smile' | 'grin' | 'chill' | 'determined';
type HatId = 'none' | 'red_cap' | 'blue_visor' | 'top_hat' | 'crown';

interface AvatarColors {
  head: string;
  torso: string;
  leftArm: string;
  rightArm: string;
  leftLeg: string;
  rightLeg: string;
}

interface AvatarConfig {
  colors: AvatarColors;
  headShape: HeadShapeId;
  faceId: FaceId;
  hatId: HatId;
}

interface PublicUser {
  id: number;
  username: string;
  joinedAt: string;
  avatar: AvatarConfig;
  friendIds: number[];
  ownedItemIds: string[];
}

interface StoredAccount extends PublicUser {
  passwordSalt: string;
  passwordHash: string;
}

interface StoredSession {
  tokenHash: string;
  userId: number;
  expiresAt: string;
}

interface RubixDatabase {
  accounts: StoredAccount[];
  sessions: StoredSession[];
}

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const SESSION_COOKIE = 'rubix_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const USERNAME_REGEX = /^[A-Za-z0-9_]{3,20}$/;
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

const VALID_HEAD_SHAPES: HeadShapeId[] = ['classic', 'blocky', 'slim'];
const VALID_FACES: FaceId[] = ['smile', 'grin', 'chill', 'determined'];
const VALID_HATS: HatId[] = ['none', 'red_cap', 'blue_visor', 'top_hat', 'crown'];

const STARTER_ITEM_IDS = [
  'head_classic',
  'head_blocky',
  'head_slim',
  'face_smile',
  'face_grin',
  'face_chill',
  'face_determined',
  'hat_red_cap',
  'hat_blue_visor',
  'hat_top_hat',
  'hat_crown',
];

const DEFAULT_AVATAR: AvatarConfig = {
  colors: {
    head: '#f5cd30',
    torso: '#0d69ac',
    leftArm: '#f5cd30',
    rightArm: '#f5cd30',
    leftLeg: '#a4bd47',
    rightLeg: '#a4bd47',
  },
  headShape: 'classic',
  faceId: 'smile',
  hatId: 'none',
};

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE = path.resolve(DATA_DIR, 'rubix-data.json');
if (!DATA_FILE.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid database file path');
}

function cloneAvatar(avatar: AvatarConfig): AvatarConfig {
  return {
    colors: { ...avatar.colors },
    headShape: avatar.headShape,
    faceId: avatar.faceId,
    hatId: avatar.hatId,
  };
}

function toPublicUser(account: StoredAccount): PublicUser {
  return {
    id: account.id,
    username: account.username,
    joinedAt: account.joinedAt,
    avatar: cloneAvatar(account.avatar),
    friendIds: [...account.friendIds],
    ownedItemIds: [...account.ownedItemIds],
  };
}

interface EncryptedEnvelope {
  v: 2;
  encrypted: true;
  salt: string;
  iv: string;
  tag: string;
  data: string;
}

const DB_KEY_SECRET = (process.env.RUBIX_DB_KEY || '').trim();

function encryptDatabaseText(plaintext: string): string {
  if (!DB_KEY_SECRET) return plaintext;
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(DB_KEY_SECRET, salt, 32);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const envelope: EncryptedEnvelope = {
    v: 2,
    encrypted: true,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
  };
  return JSON.stringify(envelope, null, 2);
}

function decryptDatabaseText(raw: string): string {
  const parsed = JSON.parse(raw) as Partial<EncryptedEnvelope>;
  if (parsed && parsed.encrypted === true && parsed.v === 2) {
    if (!DB_KEY_SECRET) {
      throw new Error('RUBIX_DB_KEY is required to unlock encrypted database.');
    }
    const salt = Buffer.from(parsed.salt || '', 'base64');
    const iv = Buffer.from(parsed.iv || '', 'base64');
    const tag = Buffer.from(parsed.tag || '', 'base64');
    const ciphertext = Buffer.from(parsed.data || '', 'base64');
    const key = crypto.scryptSync(DB_KEY_SECRET, salt, 32);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  }
  return raw;
}

function loadDatabase(): RubixDatabase {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (!fs.existsSync(DATA_FILE)) {
      const empty: RubixDatabase = { accounts: [], sessions: [] };
      fs.writeFileSync(DATA_FILE, encryptDatabaseText(JSON.stringify(empty, null, 2)), 'utf8');
      return empty;
    }
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const jsonText = decryptDatabaseText(raw);
    const parsed = JSON.parse(jsonText) as Partial<RubixDatabase>;
    const now = Date.now();
    const accounts = Array.isArray(parsed.accounts) ? parsed.accounts : [];
    const sessions = Array.isArray(parsed.sessions)
      ? parsed.sessions.filter((s) => Date.parse(s.expiresAt) > now)
      : [];
    return { accounts, sessions };
  } catch (err) {
    console.error('Could not load Rubix database:', err);
    return { accounts: [], sessions: [] };
  }
}

const DATABASE_URL = (process.env.DATABASE_URL || '').trim();

function shouldUsePostgresSsl(connectionString: string): boolean {
  try {
    const parsed = new URL(connectionString);
    const host = parsed.hostname.toLowerCase();
    const sslMode = (parsed.searchParams.get('sslmode') || '').toLowerCase();
    if (sslMode === 'disable') return false;
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return false;
    return true;
  } catch {
    return true;
  }
}

interface PostgresAccountRow {
  id: number;
  username: string;
  joined_at: Date | string;
  avatar: AvatarConfig;
  friend_ids: number[] | null;
  owned_item_ids: string[] | null;
  password_salt: string;
  password_hash: string;
}

function rowToAccount(row: PostgresAccountRow): StoredAccount {
  return {
    id: Number(row.id),
    username: row.username,
    joinedAt:
      row.joined_at instanceof Date ? row.joined_at.toISOString() : String(row.joined_at),
    avatar: cloneAvatar(row.avatar),
    friendIds: Array.isArray(row.friend_ids) ? row.friend_ids.map(Number) : [],
    ownedItemIds: Array.isArray(row.owned_item_ids)
      ? [...row.owned_item_ids]
      : [...STARTER_ITEM_IDS],
    passwordSalt: row.password_salt,
    passwordHash: row.password_hash,
  };
}

interface RubixStore {
  mode: 'postgres' | 'file';
  init(): Promise<void>;
  close(): Promise<void>;
  findByUsername(username: string): Promise<StoredAccount | null>;
  findById(id: number): Promise<StoredAccount | null>;
  findByIds(ids: number[]): Promise<StoredAccount[]>;
  listAll(): Promise<StoredAccount[]>;
  createAccount(
    username: string,
    passwordSalt: string,
    passwordHash: string,
  ): Promise<StoredAccount | 'duplicate'>;
  updateAvatar(userId: number, avatar: AvatarConfig): Promise<StoredAccount | null>;
  setFriendship(userId: number, targetId: number, add: boolean): Promise<StoredAccount | 'not_found'>;
  createSession(userId: number, tokenHash: string, expiresAt: string): Promise<void>;
  deleteSession(tokenHash: string): Promise<void>;
  getAuthenticatedByTokenHash(tokenHash: string): Promise<StoredAccount | null>;
}

function createFileStore(): RubixStore {
  const db: RubixDatabase = loadDatabase();
  let writeChain: Promise<void> = Promise.resolve();

  const persistDatabase = (): Promise<void> => {
    const now = Date.now();
    db.sessions = db.sessions.filter((s) => Date.parse(s.expiresAt) > now);
    const serialized = encryptDatabaseText(JSON.stringify(db, null, 2));

    writeChain = writeChain
      .catch(() => undefined)
      .then(async () => {
        await fs.promises.mkdir(DATA_DIR, { recursive: true });
        const tmpPath = `${DATA_FILE}.tmp`;
        await fs.promises.writeFile(tmpPath, serialized, 'utf8');
        await fs.promises.rename(tmpPath, DATA_FILE);
      });
    return writeChain;
  };

  return {
    mode: 'file',
    async init() {
      // Loaded synchronously during creation
    },
    async close() {
      await writeChain.catch(() => undefined);
    },
    async findByUsername(username) {
      const lower = username.toLowerCase();
      return db.accounts.find((a) => a.username.toLowerCase() === lower) ?? null;
    },
    async findById(id) {
      return db.accounts.find((a) => a.id === id) ?? null;
    },
    async findByIds(ids) {
      const set = new Set(ids);
      return db.accounts.filter((a) => set.has(a.id));
    },
    async listAll() {
      return [...db.accounts];
    },
    async createAccount(username, passwordSalt, passwordHash) {
      const lower = username.toLowerCase();
      if (db.accounts.some((a) => a.username.toLowerCase() === lower)) {
        return 'duplicate';
      }
      const nextId = db.accounts.reduce((max, a) => (a.id > max ? a.id : max), 0) + 1;
      const newAccount: StoredAccount = {
        id: nextId,
        username,
        joinedAt: new Date().toISOString(),
        avatar: cloneAvatar(DEFAULT_AVATAR),
        friendIds: [],
        ownedItemIds: [...STARTER_ITEM_IDS],
        passwordSalt,
        passwordHash,
      };
      db.accounts.push(newAccount);
      await persistDatabase();
      return newAccount;
    },
    async updateAvatar(userId, avatar) {
      const account = db.accounts.find((a) => a.id === userId);
      if (!account) return null;
      account.avatar = cloneAvatar(avatar);
      await persistDatabase();
      return account;
    },
    async setFriendship(userId, targetId, add) {
      const user = db.accounts.find((a) => a.id === userId);
      const target = db.accounts.find((a) => a.id === targetId);
      if (!user || !target) return 'not_found';
      const updateList = (list: number[], otherId: number) => {
        const set = new Set(list);
        if (add) set.add(otherId);
        else set.delete(otherId);
        return Array.from(set);
      };
      user.friendIds = updateList(user.friendIds, target.id);
      target.friendIds = updateList(target.friendIds, user.id);
      await persistDatabase();
      return user;
    },
    async createSession(userId, tokenHash, expiresAt) {
      db.sessions.push({ tokenHash, userId, expiresAt });
      await persistDatabase();
    },
    async deleteSession(tokenHash) {
      const prevLen = db.sessions.length;
      db.sessions = db.sessions.filter((s) => s.tokenHash !== tokenHash);
      if (db.sessions.length !== prevLen) {
        await persistDatabase();
      }
    },
    async getAuthenticatedByTokenHash(tokenHash) {
      const now = Date.now();
      const session = db.sessions.find(
        (s) => s.tokenHash === tokenHash && Date.parse(s.expiresAt) > now,
      );
      if (!session) return null;
      return db.accounts.find((a) => a.id === session.userId) ?? null;
    },
  };
}

function createPostgresStore(connectionString: string): RubixStore {
  const pool = new pg.Pool({
    connectionString,
    ssl: shouldUsePostgresSsl(connectionString) ? { rejectUnauthorized: false } : false,
    max: 10,
  });

  return {
    mode: 'postgres',
    async init() {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS rubix_accounts (
          id SERIAL PRIMARY KEY,
          username TEXT NOT NULL,
          username_lower TEXT NOT NULL UNIQUE,
          joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          avatar JSONB NOT NULL,
          friend_ids INTEGER[] NOT NULL DEFAULT '{}',
          owned_item_ids TEXT[] NOT NULL,
          password_salt TEXT NOT NULL,
          password_hash TEXT NOT NULL
        );
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS rubix_sessions (
          token_hash TEXT PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES rubix_accounts(id) ON DELETE CASCADE,
          expires_at TIMESTAMPTZ NOT NULL
        );
      `);
      await pool.query(`DELETE FROM rubix_sessions WHERE expires_at <= NOW();`);
    },
    async close() {
      await pool.end();
    },
    async findByUsername(username) {
      const res = await pool.query<PostgresAccountRow>(
        `SELECT * FROM rubix_accounts WHERE username_lower = $1 LIMIT 1`,
        [username.toLowerCase()],
      );
      return res.rows[0] ? rowToAccount(res.rows[0]) : null;
    },
    async findById(id) {
      const res = await pool.query<PostgresAccountRow>(
        `SELECT * FROM rubix_accounts WHERE id = $1 LIMIT 1`,
        [id],
      );
      return res.rows[0] ? rowToAccount(res.rows[0]) : null;
    },
    async findByIds(ids) {
      if (ids.length === 0) return [];
      const res = await pool.query<PostgresAccountRow>(
        `SELECT * FROM rubix_accounts WHERE id = ANY($1::int[]) ORDER BY id ASC`,
        [ids],
      );
      return res.rows.map(rowToAccount);
    },
    async listAll() {
      const res = await pool.query<PostgresAccountRow>(
        `SELECT * FROM rubix_accounts ORDER BY id ASC`,
      );
      return res.rows.map(rowToAccount);
    },
    async createAccount(username, passwordSalt, passwordHash) {
      try {
        const res = await pool.query<PostgresAccountRow>(
          `INSERT INTO rubix_accounts
             (username, username_lower, avatar, friend_ids, owned_item_ids, password_salt, password_hash)
           VALUES ($1, $2, $3::jsonb, '{}'::int[], $4::text[], $5, $6)
           RETURNING *`,
          [
            username,
            username.toLowerCase(),
            JSON.stringify(DEFAULT_AVATAR),
            STARTER_ITEM_IDS,
            passwordSalt,
            passwordHash,
          ],
        );
        return rowToAccount(res.rows[0]);
      } catch (err) {
        if ((err as { code?: string }).code === '23505') {
          return 'duplicate';
        }
        throw err;
      }
    },
    async updateAvatar(userId, avatar) {
      const res = await pool.query<PostgresAccountRow>(
        `UPDATE rubix_accounts SET avatar = $1::jsonb WHERE id = $2 RETURNING *`,
        [JSON.stringify(avatar), userId],
      );
      return res.rows[0] ? rowToAccount(res.rows[0]) : null;
    },
    async setFriendship(userId, targetId, add) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const userRes = await client.query<PostgresAccountRow>(
          `SELECT * FROM rubix_accounts WHERE id = $1 FOR UPDATE`,
          [userId],
        );
        const targetRes = await client.query<PostgresAccountRow>(
          `SELECT * FROM rubix_accounts WHERE id = $1 FOR UPDATE`,
          [targetId],
        );
        if (!userRes.rows[0] || !targetRes.rows[0]) {
          await client.query('ROLLBACK');
          return 'not_found';
        }
        const updateList = (list: number[] | null, otherId: number) => {
          const set = new Set((list || []).map(Number));
          if (add) set.add(otherId);
          else set.delete(otherId);
          return Array.from(set);
        };
        const nextUserFriends = updateList(userRes.rows[0].friend_ids, targetId);
        const nextTargetFriends = updateList(targetRes.rows[0].friend_ids, userId);
        const updatedUser = await client.query<PostgresAccountRow>(
          `UPDATE rubix_accounts SET friend_ids = $1::int[] WHERE id = $2 RETURNING *`,
          [nextUserFriends, userId],
        );
        await client.query(
          `UPDATE rubix_accounts SET friend_ids = $1::int[] WHERE id = $2`,
          [nextTargetFriends, targetId],
        );
        await client.query('COMMIT');
        return rowToAccount(updatedUser.rows[0]);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    async createSession(userId, tokenHash, expiresAt) {
      await pool.query(`DELETE FROM rubix_sessions WHERE expires_at <= NOW()`);
      await pool.query(
        `INSERT INTO rubix_sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3::timestamptz)`,
        [tokenHash, userId, expiresAt],
      );
    },
    async deleteSession(tokenHash) {
      await pool.query(`DELETE FROM rubix_sessions WHERE token_hash = $1`, [tokenHash]);
    },
    async getAuthenticatedByTokenHash(tokenHash) {
      const res = await pool.query<PostgresAccountRow>(
        `SELECT a.*
           FROM rubix_sessions s
           JOIN rubix_accounts a ON a.id = s.user_id
          WHERE s.token_hash = $1 AND s.expires_at > NOW()
          LIMIT 1`,
        [tokenHash],
      );
      return res.rows[0] ? rowToAccount(res.rows[0]) : null;
    },
  };
}

function scryptHash(password: string, saltHex: string): Promise<string> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, saltHex, 64, (err, derived) => {
      if (err) return reject(err);
      resolve(derived.toString('hex'));
    });
  });
}

function timingSafeHexEqual(a: string, b: string): boolean {
  try {
    const bufA = Buffer.from(a, 'hex');
    const bufB = Buffer.from(b, 'hex');
    if (bufA.length !== bufB.length || bufA.length === 0) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function asObject(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const forwardedProto = req.get('x-forwarded-proto');
  const isHttps = req.secure || forwardedProto === 'https';
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const forwardedProto = req.get('x-forwarded-proto');
  const isHttps = req.secure || forwardedProto === 'https';
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

async function getAuthenticatedAccountFromHeaders(
  store: RubixStore,
  cookieHeader: string | undefined,
): Promise<{
  account: StoredAccount;
  tokenHash: string;
} | null> {
  const cookies = parseCookies(cookieHeader);
  const rawToken = cookies[SESSION_COOKIE];
  if (!rawToken || rawToken.length < 16) return null;

  const tokenHash = sha256Hex(rawToken);
  const account = await store.getAuthenticatedByTokenHash(tokenHash);
  if (!account) return null;
  return { account, tokenHash };
}

function getAuthenticatedAccount(
  store: RubixStore,
  req: Request,
): Promise<{
  account: StoredAccount;
  tokenHash: string;
} | null> {
  return getAuthenticatedAccountFromHeaders(store, req.headers.cookie);
}

function isValidAvatar(value: unknown): value is AvatarConfig {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  if (!v.colors || typeof v.colors !== 'object') return false;
  const c = v.colors as Record<string, unknown>;
  const colorKeys: (keyof AvatarColors)[] = [
    'head',
    'torso',
    'leftArm',
    'rightArm',
    'leftLeg',
    'rightLeg',
  ];
  for (const key of colorKeys) {
    if (typeof c[key] !== 'string' || !HEX_COLOR_REGEX.test(c[key])) {
      return false;
    }
  }
  if (!VALID_HEAD_SHAPES.includes(v.headShape as HeadShapeId)) return false;
  if (!VALID_FACES.includes(v.faceId as FaceId)) return false;
  if (!VALID_HATS.includes(v.hatId as HatId)) return false;
  return true;
}

// Simple per-IP rate limiter for auth endpoints
const authAttempts = new Map<string, { count: number; resetAt: number }>();
const AUTH_LIMIT = 20;
const AUTH_WINDOW_MS = 60 * 1000;

function checkAuthRateLimit(req: Request, res: Response, next: NextFunction): void {
  const ip = req.ip || 'unknown';
  const now = Date.now();
  const entry = authAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    authAttempts.set(ip, { count: 1, resetAt: now + AUTH_WINDOW_MS });
    if (authAttempts.size > 500) {
      for (const [k, v] of authAttempts) {
        if (now > v.resetAt) authAttempts.delete(k);
      }
    }
    return next();
  }
  if (entry.count >= AUTH_LIMIT) {
    res.status(429).json({ ok: false, error: 'Too many attempts. Please wait a minute.' });
    return;
  }
  entry.count += 1;
  next();
}

function verifyCsrf(req: Request, res: Response, next: NextFunction): void {
  const requestedWith = req.get('x-requested-with');
  if (requestedWith !== 'Rubix') {
    res.status(403).json({ ok: false, error: 'Request blocked.' });
    return;
  }
  const origin = req.get('origin');
  if (origin) {
    const expectedHost = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
    try {
      const originHost = new URL(origin).host;
      if (expectedHost && originHost !== expectedHost) {
        res.status(403).json({ ok: false, error: 'Origin mismatch.' });
        return;
      }
    } catch {
      res.status(403).json({ ok: false, error: 'Invalid origin.' });
      return;
    }
  }
  next();
}

async function startServer() {
  const store = DATABASE_URL ? createPostgresStore(DATABASE_URL) : createFileStore();
  await store.init();
  console.log(`Rubix storage mode: ${store.mode}`);

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, mode: 'node', storage: store.mode, multiplayer: true });
  });

  app.get('/api/auth/me', async (req, res) => {
    try {
      const auth = await getAuthenticatedAccount(store, req);
      if (!auth) {
        res.status(401).json({ ok: false, user: null });
        return;
      }
      res.json({ ok: true, user: toPublicUser(auth.account) });
    } catch {
      res.status(500).json({ ok: false, error: 'Database error.' });
    }
  });

  app.post('/api/auth/signup', verifyCsrf, checkAuthRateLimit, async (req, res) => {
    try {
      const body = asObject(req.body);
      const rawUsername = typeof body.username === 'string' ? body.username.trim() : '';
      const password = typeof body.password === 'string' ? body.password : '';

      if (!USERNAME_REGEX.test(rawUsername)) {
        res.status(400).json({
          ok: false,
          error: 'Username must be 3–20 letters, numbers, or underscores.',
        });
        return;
      }
      if (password.length < 4 || password.length > 128) {
        res.status(400).json({
          ok: false,
          error: 'Password must be 4–128 characters.',
        });
        return;
      }

      const existing = await store.findByUsername(rawUsername);
      if (existing) {
        res.status(409).json({
          ok: false,
          error: 'That username is already taken.',
        });
        return;
      }

      const passwordSalt = crypto.randomBytes(16).toString('hex');
      const passwordHash = await scryptHash(password, passwordSalt);

      const created = await store.createAccount(rawUsername, passwordSalt, passwordHash);
      if (created === 'duplicate') {
        res.status(409).json({
          ok: false,
          error: 'That username is already taken.',
        });
        return;
      }

      const rawToken = crypto.randomBytes(32).toString('base64url');
      await store.createSession(
        created.id,
        sha256Hex(rawToken),
        new Date(Date.now() + SESSION_TTL_MS).toISOString(),
      );

      setSessionCookie(req, res, rawToken);
      res.status(201).json({ ok: true, user: toPublicUser(created) });
    } catch {
      res.status(500).json({ ok: false, error: 'Could not create account.' });
    }
  });

  app.post('/api/auth/login', verifyCsrf, checkAuthRateLimit, async (req, res) => {
    try {
      const body = asObject(req.body);
      const rawUsername = typeof body.username === 'string' ? body.username.trim() : '';
      const password = typeof body.password === 'string' ? body.password : '';

      if (!rawUsername || !password || password.length > 128) {
        res.status(400).json({ ok: false, error: 'Enter both your username and password.' });
        return;
      }

      const account = await store.findByUsername(rawUsername);
      if (!account) {
        res.status(401).json({ ok: false, error: 'Incorrect username or password.' });
        return;
      }

      const candidateHash = await scryptHash(password, account.passwordSalt);
      if (!timingSafeHexEqual(candidateHash, account.passwordHash)) {
        res.status(401).json({ ok: false, error: 'Incorrect username or password.' });
        return;
      }

      const rawToken = crypto.randomBytes(32).toString('base64url');
      await store.createSession(
        account.id,
        sha256Hex(rawToken),
        new Date(Date.now() + SESSION_TTL_MS).toISOString(),
      );

      setSessionCookie(req, res, rawToken);
      res.json({ ok: true, user: toPublicUser(account) });
    } catch {
      res.status(500).json({ ok: false, error: 'Could not sign in.' });
    }
  });

  app.post('/api/auth/logout', verifyCsrf, async (req, res) => {
    try {
      const auth = await getAuthenticatedAccount(store, req);
      if (auth) {
        await store.deleteSession(auth.tokenHash);
      }
      clearSessionCookie(req, res);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ ok: false, error: 'Could not sign out.' });
    }
  });

  app.get('/api/users', async (req, res) => {
    try {
      const auth = await getAuthenticatedAccount(store, req);
      if (!auth) {
        res.status(401).json({ ok: false, error: 'Sign in required.' });
        return;
      }

      const idsParam = typeof req.query.ids === 'string' ? req.query.ids : '';
      const qParam = typeof req.query.q === 'string' ? req.query.q.trim() : '';

      if (idsParam) {
        const ids = Array.from(
          new Set(
            idsParam
              .split(',')
              .map((s) => Number(s.trim()))
              .filter((n) => Number.isInteger(n) && n > 0),
          ),
        );
        const users = (await store.findByIds(ids)).map(toPublicUser);
        res.json({ ok: true, users });
        return;
      }

      if (qParam) {
        let match: StoredAccount | null = null;
        if (/^#?\d+$/.test(qParam)) {
          const numId = Number(qParam.replace('#', ''));
          match = await store.findById(numId);
        }
        if (!match) {
          match = await store.findByUsername(qParam);
        }
        res.json({ ok: true, users: match ? [toPublicUser(match)] : [] });
        return;
      }

      res.json({ ok: true, users: (await store.listAll()).map(toPublicUser) });
    } catch {
      res.status(500).json({ ok: false, error: 'Database error.' });
    }
  });

  app.get('/api/users/:id', async (req, res) => {
    try {
      const auth = await getAuthenticatedAccount(store, req);
      if (!auth) {
        res.status(401).json({ ok: false, error: 'Sign in required.' });
        return;
      }

      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ ok: false, error: 'Invalid user ID.' });
        return;
      }

      const account = await store.findById(id);
      if (!account) {
        res.status(404).json({ ok: false, error: 'User not found.' });
        return;
      }
      res.json({ ok: true, user: toPublicUser(account) });
    } catch {
      res.status(500).json({ ok: false, error: 'Database error.' });
    }
  });

  app.put('/api/me/avatar', verifyCsrf, async (req, res) => {
    try {
      const auth = await getAuthenticatedAccount(store, req);
      if (!auth) {
        res.status(401).json({ ok: false, error: 'Sign in required.' });
        return;
      }

      const body = asObject(req.body);
      if (!isValidAvatar(body.avatar)) {
        res.status(400).json({ ok: false, error: 'Invalid avatar settings.' });
        return;
      }

      const nextAvatar: AvatarConfig = {
        colors: {
          head: body.avatar.colors.head.toLowerCase(),
          torso: body.avatar.colors.torso.toLowerCase(),
          leftArm: body.avatar.colors.leftArm.toLowerCase(),
          rightArm: body.avatar.colors.rightArm.toLowerCase(),
          leftLeg: body.avatar.colors.leftLeg.toLowerCase(),
          rightLeg: body.avatar.colors.rightLeg.toLowerCase(),
        },
        headShape: body.avatar.headShape,
        faceId: body.avatar.faceId,
        hatId: body.avatar.hatId,
      };

      const updated = await store.updateAvatar(auth.account.id, nextAvatar);
      if (!updated) {
        res.status(404).json({ ok: false, error: 'User not found.' });
        return;
      }
      res.json({ ok: true, user: toPublicUser(updated) });
    } catch {
      res.status(500).json({ ok: false, error: 'Could not save avatar.' });
    }
  });

  app.post('/api/me/friends/:targetId', verifyCsrf, async (req, res) => {
    try {
      const auth = await getAuthenticatedAccount(store, req);
      if (!auth) {
        res.status(401).json({ ok: false, error: 'Sign in required.' });
        return;
      }

      const targetId = Number(req.params.targetId);
      if (!Number.isInteger(targetId) || targetId <= 0) {
        res.status(400).json({ ok: false, error: 'Invalid target user ID.' });
        return;
      }
      if (targetId === auth.account.id) {
        res.status(400).json({ ok: false, error: 'You cannot add yourself as a friend.' });
        return;
      }

      const body = asObject(req.body);
      if (typeof body.add !== 'boolean') {
        res.status(400).json({ ok: false, error: 'Invalid friend request.' });
        return;
      }

      const result = await store.setFriendship(auth.account.id, targetId, body.add);
      if (result === 'not_found') {
        res.status(404).json({ ok: false, error: 'User not found.' });
        return;
      }

      res.json({ ok: true, user: toPublicUser(result) });
    } catch {
      res.status(500).json({ ok: false, error: 'Could not update friends.' });
    }
  });

  app.get('/download/rubix.html', (_req, res) => {
    const rootDir = path.resolve(process.cwd());
    const singleFile = path.resolve(rootDir, 'rubix.html');
    if (!singleFile.startsWith(rootDir + path.sep) || !fs.existsSync(singleFile)) {
      res.status(404).json({ ok: false, error: 'Standalone HTML build not found.' });
      return;
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="rubix.html"');
    res.sendFile(singleFile);
  });

  app.get('/download/rubix-edgeone.zip', (_req, res) => {
    const rootDir = path.resolve(process.cwd());
    const zipFile = path.resolve(rootDir, 'rubix-edgeone.zip');
    if (!zipFile.startsWith(rootDir + path.sep) || !fs.existsSync(zipFile)) {
      res.status(404).json({ ok: false, error: 'EdgeOne bundle not found.' });
      return;
    }
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="rubix-edgeone.zip"');
    res.sendFile(zipFile);
  });

  app.get('/download/edgeone-api.js', (_req, res) => {
    const rootDir = path.resolve(process.cwd());
    const apiFile = path.resolve(rootDir, 'functions', 'api', '[[default]].js');
    if (!apiFile.startsWith(rootDir + path.sep) || !fs.existsSync(apiFile)) {
      res.status(404).json({ ok: false, error: 'EdgeOne API function not found.' });
      return;
    }
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="edgeone-api.js"');
    res.sendFile(apiFile);
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ ok: false, error: 'Not found.' });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);

  // Real-time Baseplate multiplayer WebSocket server (authenticated via rubix_session cookie)
  type AnimState = 'idle' | 'run' | 'jump' | 'fall';
  const VALID_ANIM_STATES: AnimState[] = ['idle', 'run', 'jump', 'fall'];

  interface ConnectedPlayer {
    id: number;
    username: string;
    avatar: AvatarConfig;
    x: number;
    y: number;
    z: number;
    facingYaw: number;
    animState: AnimState;
    ws: WebSocket;
    lastMoveAt: number;
    chatTimestamps: number[];
  }

  const baseplatePlayers = new Map<number, ConnectedPlayer>();
  let nextChatId = 1;

  const toWirePlayer = (p: ConnectedPlayer) => ({
    id: p.id,
    username: p.username,
    avatar: cloneAvatar(p.avatar),
    x: p.x,
    y: p.y,
    z: p.z,
    facingYaw: p.facingYaw,
    animState: p.animState,
  });

  const broadcastJson = (payload: unknown, excludeId?: number) => {
    const raw = JSON.stringify(payload);
    for (const p of baseplatePlayers.values()) {
      if (excludeId !== undefined && p.id === excludeId) continue;
      if (p.ws.readyState === WebSocket.OPEN) {
        p.ws.send(raw);
      }
    }
  };

  const clampNum = (v: unknown, min: number, max: number, fallback: number): number => {
    if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
    return Math.min(max, Math.max(min, v));
  };

  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });

  server.on('upgrade', async (req: IncomingMessage, socket, head) => {
    let urlPath = '';
    try {
      urlPath = new URL(req.url || '/', 'http://localhost').pathname;
    } catch {
      socket.destroy();
      return;
    }
    if (urlPath !== '/ws/baseplate') {
      return;
    }

    // Verify Origin matches Host when provided
    const origin = req.headers.origin;
    if (origin) {
      const expectedHost = String(
        req.headers['x-forwarded-host'] || req.headers.host || '',
      )
        .split(',')[0]
        .trim();
      try {
        const originHost = new URL(origin).host;
        if (expectedHost && originHost !== expectedHost) {
          socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
          socket.destroy();
          return;
        }
      } catch {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
    }

    let auth: { account: StoredAccount; tokenHash: string } | null = null;
    try {
      auth = await getAuthenticatedAccountFromHeaders(store, req.headers.cookie);
    } catch {
      socket.write('HTTP/1.1 500 Internal Server Error\r\n\r\n');
      socket.destroy();
      return;
    }
    if (!auth) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, auth.account);
    });
  });

  wss.on('connection', (ws: WebSocket, account: StoredAccount) => {
    // Replace any existing socket for the same user cleanly
    const prev = baseplatePlayers.get(account.id);
    if (prev && prev.ws !== ws) {
      try {
        prev.ws.close(1000, 'Replaced by newer connection');
      } catch {
        // ignore
      }
      baseplatePlayers.delete(account.id);
    }

    const player: ConnectedPlayer = {
      id: account.id,
      username: account.username,
      avatar: cloneAvatar(account.avatar),
      x: 0,
      y: 1,
      z: 0,
      facingYaw: Math.PI,
      animState: 'idle',
      ws,
      lastMoveAt: 0,
      chatTimestamps: [],
    };
    baseplatePlayers.set(player.id, player);

    // Send full initial state to joining player
    ws.send(
      JSON.stringify({
        type: 'init',
        selfId: player.id,
        players: Array.from(baseplatePlayers.values()).map(toWirePlayer),
      }),
    );

    // Announce join to others
    broadcastJson({ type: 'player:join', player: toWirePlayer(player) }, player.id);

    ws.on('message', (data) => {
      let msg: Record<string, unknown>;
      try {
        const parsed = JSON.parse(data.toString('utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
        msg = parsed as Record<string, unknown>;
      } catch {
        return;
      }

      const now = Date.now();
      if (msg.type === 'move') {
        if (now - player.lastMoveAt < 25) return; // cap ~40 updates/sec
        player.lastMoveAt = now;
        player.x = clampNum(msg.x, -220, 220, player.x);
        player.y = clampNum(msg.y, -550, 250, player.y);
        player.z = clampNum(msg.z, -220, 220, player.z);
        player.facingYaw = clampNum(msg.facingYaw, -Math.PI * 100, Math.PI * 100, player.facingYaw);
        if (VALID_ANIM_STATES.includes(msg.animState as AnimState)) {
          player.animState = msg.animState as AnimState;
        }
        broadcastJson(
          {
            type: 'player:move',
            id: player.id,
            x: player.x,
            y: player.y,
            z: player.z,
            facingYaw: player.facingYaw,
            animState: player.animState,
          },
          player.id,
        );
      } else if (msg.type === 'chat') {
        if (typeof msg.text !== 'string') return;
        const text = msg.text.trim().slice(0, 200);
        if (!text) return;
        // Rate limit: max 5 chat messages per 3 seconds
        player.chatTimestamps = player.chatTimestamps.filter((ts) => now - ts < 3000);
        if (player.chatTimestamps.length >= 5) return;
        player.chatTimestamps.push(now);

        broadcastJson({
          type: 'chat:message',
          id: nextChatId++,
          userId: player.id,
          sender: player.username,
          text,
          ts: now,
        });
      }
    });

    ws.on('close', () => {
      const active = baseplatePlayers.get(player.id);
      if (active && active.ws === ws) {
        baseplatePlayers.delete(player.id);
        broadcastJson({ type: 'player:leave', id: player.id });
      }
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Rubix server listening on http://localhost:${PORT}`);
  });

  const shutdown = () => {
    server.close(() => {
      store.close().finally(() => process.exit(0));
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start Rubix server:', err);
  process.exit(1);
});
