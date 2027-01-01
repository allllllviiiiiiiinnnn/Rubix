import { ALL_STARTER_ITEM_IDS, cloneAvatar, DEFAULT_AVATAR } from './catalog';
import type { AvatarConfig, RubixUser } from './types';

interface LocalAccount extends RubixUser {
  passwordSalt: string;
  passwordHash: string;
}

interface LocalDatabase {
  version: 1;
  accounts: LocalAccount[];
  sessionUserId: number | null;
}

const DB_NAME = 'rubix_standalone_db';
const DB_VERSION = 1;
const STORE_NAME = 'state';
const RECORD_KEY = 'rubix_v1';
const FALLBACK_KEY = 'rubix_standalone_fallback_v1';
const USERNAME_REGEX = /^[A-Za-z0-9_]{3,20}$/;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function hashPassword(password: string, saltHex: string): Promise<string> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(hexToBytes(saltHex)),
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256,
  );
  return bytesToHex(new Uint8Array(bits));
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function toPublicUser(account: LocalAccount): RubixUser {
  return {
    id: account.id,
    username: account.username,
    joinedAt: account.joinedAt,
    avatar: cloneAvatar(account.avatar),
    friendIds: [...account.friendIds],
    ownedItemIds: [...account.ownedItemIds],
  };
}

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readDb(): Promise<LocalDatabase> {
  const empty: LocalDatabase = { version: 1, accounts: [], sessionUserId: null };
  const idb = await openDb();
  if (idb) {
    try {
      const data = await new Promise<LocalDatabase | undefined>((resolve, reject) => {
        const tx = idb.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(RECORD_KEY);
        req.onsuccess = () => resolve(req.result as LocalDatabase | undefined);
        req.onerror = () => reject(req.error);
      });
      if (data && Array.isArray(data.accounts)) {
        return {
          version: 1,
          accounts: data.accounts,
          sessionUserId: typeof data.sessionUserId === 'number' ? data.sessionUserId : null,
        };
      }
    } catch {
      // fall through
    }
  }
  try {
    const raw = localStorage.getItem(FALLBACK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalDatabase>;
      if (Array.isArray(parsed.accounts)) {
        return {
          version: 1,
          accounts: parsed.accounts,
          sessionUserId: typeof parsed.sessionUserId === 'number' ? parsed.sessionUserId : null,
        };
      }
    }
  } catch {
    // ignore
  }
  return empty;
}

async function writeDb(data: LocalDatabase): Promise<void> {
  const idb = await openDb();
  if (idb) {
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = idb.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.put(data, RECORD_KEY);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
      return;
    } catch {
      // fall back
    }
  }
  try {
    localStorage.setItem(FALLBACK_KEY, JSON.stringify(data));
  } catch {
    // ignore
  }
}

export async function localFetchSessionUser(): Promise<RubixUser | null> {
  const db = await readDb();
  if (!db.sessionUserId) return null;
  const account = db.accounts.find((a) => a.id === db.sessionUserId);
  return account ? toPublicUser(account) : null;
}

export async function localFetchUserById(id: number): Promise<RubixUser | null> {
  const db = await readDb();
  const account = db.accounts.find((a) => a.id === id);
  return account ? toPublicUser(account) : null;
}

export async function localFetchUsersByIds(ids: number[]): Promise<RubixUser[]> {
  if (ids.length === 0) return [];
  const idSet = new Set(ids);
  const db = await readDb();
  return db.accounts.filter((a) => idSet.has(a.id)).map(toPublicUser);
}

export async function localFindUserByQuery(query: string): Promise<RubixUser | null> {
  const trimmed = query.trim();
  if (!trimmed) return null;
  const db = await readDb();
  if (/^#?\d+$/.test(trimmed)) {
    const numId = Number(trimmed.replace('#', ''));
    const byId = db.accounts.find((a) => a.id === numId);
    if (byId) return toPublicUser(byId);
  }
  const lower = trimmed.toLowerCase();
  const byName = db.accounts.find((a) => a.username.toLowerCase() === lower);
  return byName ? toPublicUser(byName) : null;
}

export async function localCreateAccount(
  usernameInput: string,
  password: string,
): Promise<{ ok: boolean; user?: RubixUser; error?: string }> {
  const username = usernameInput.trim();
  if (!USERNAME_REGEX.test(username)) {
    return { ok: false, error: 'Username must be 3–20 letters, numbers, or underscores.' };
  }
  if (password.length < 4 || password.length > 128) {
    return { ok: false, error: 'Password must be 4–128 characters.' };
  }

  const db = await readDb();
  if (db.accounts.some((a) => a.username.toLowerCase() === username.toLowerCase())) {
    return { ok: false, error: 'That username is already taken.' };
  }

  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const passwordSalt = bytesToHex(saltBytes);
  const passwordHash = await hashPassword(password, passwordSalt);
  const nextId = db.accounts.reduce((max, a) => (a.id > max ? a.id : max), 0) + 1;

  const newAccount: LocalAccount = {
    id: nextId,
    username,
    joinedAt: new Date().toISOString(),
    avatar: cloneAvatar(DEFAULT_AVATAR),
    friendIds: [],
    ownedItemIds: [...ALL_STARTER_ITEM_IDS],
    passwordSalt,
    passwordHash,
  };

  db.accounts.push(newAccount);
  db.sessionUserId = newAccount.id;
  await writeDb(db);
  return { ok: true, user: toPublicUser(newAccount) };
}

export async function localLoginAccount(
  usernameInput: string,
  password: string,
): Promise<{ ok: boolean; user?: RubixUser; error?: string }> {
  const username = usernameInput.trim();
  if (!username || !password) {
    return { ok: false, error: 'Enter both your username and password.' };
  }

  const db = await readDb();
  const account = db.accounts.find(
    (a) => a.username.toLowerCase() === username.toLowerCase(),
  );
  if (!account) {
    return { ok: false, error: 'Incorrect username or password.' };
  }

  const candidate = await hashPassword(password, account.passwordSalt);
  if (!timingSafeEqual(candidate, account.passwordHash)) {
    return { ok: false, error: 'Incorrect username or password.' };
  }

  db.sessionUserId = account.id;
  await writeDb(db);
  return { ok: true, user: toPublicUser(account) };
}

export async function localLogoutAccount(): Promise<void> {
  const db = await readDb();
  db.sessionUserId = null;
  await writeDb(db);
}

export async function localSaveUserAvatar(
  avatar: AvatarConfig,
): Promise<{ ok: boolean; user?: RubixUser; error?: string }> {
  const db = await readDb();
  const account = db.accounts.find((a) => a.id === db.sessionUserId);
  if (!account) {
    return { ok: false, error: 'You are not signed in.' };
  }
  account.avatar = cloneAvatar(avatar);
  await writeDb(db);
  return { ok: true, user: toPublicUser(account) };
}

export async function localToggleFriendship(
  targetId: number,
  add: boolean,
): Promise<{ ok: boolean; user?: RubixUser; error?: string }> {
  const db = await readDb();
  const account = db.accounts.find((a) => a.id === db.sessionUserId);
  if (!account) {
    return { ok: false, error: 'You are not signed in.' };
  }
  const target = db.accounts.find((a) => a.id === targetId);
  if (!target) {
    return { ok: false, error: 'User not found.' };
  }
  if (target.id === account.id) {
    return { ok: false, error: 'You cannot add yourself as a friend.' };
  }

  const updateSet = (list: number[], id: number, include: boolean) => {
    const s = new Set(list);
    if (include) s.add(id);
    else s.delete(id);
    return Array.from(s);
  };

  account.friendIds = updateSet(account.friendIds, target.id, add);
  target.friendIds = updateSet(target.friendIds, account.id, add);
  await writeDb(db);
  return { ok: true, user: toPublicUser(account) };
}
