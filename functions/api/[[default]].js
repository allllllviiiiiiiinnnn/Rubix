/**
 * EdgeOne Pages Function backing all Rubix /api/* routes with EdgeOne KV (RUBIX_KV).
 *
 * Setup on EdgeOne Pages:
 * 1. Create a KV namespace in EdgeOne Pages -> KV Storage.
 * 2. Bind it to this project with variable name: RUBIX_KV
 * 3. Deploy this file at: edge-functions/api/[[default]].js
 *    alongside index.html (built rubix.html).
 *
 * No Firebase, no email, no Gmail, no MFA required.
 */

const SESSION_COOKIE = 'rubix_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const USERNAME_REGEX = /^[A-Za-z0-9_]{3,20}$/;
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;
const MAX_BODY_BYTES = 65536;
const MAX_FRIENDS = 200;

const VALID_HEAD_SHAPES = ['classic', 'blocky', 'slim'];
const VALID_FACES = ['smile', 'grin', 'chill', 'determined'];
const VALID_HATS = ['none', 'red_cap', 'blue_visor', 'top_hat', 'crown'];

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

const DEFAULT_AVATAR = {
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

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function getKv(env) {
  if (env && env.RUBIX_KV) return env.RUBIX_KV;
  if (typeof globalThis !== 'undefined' && globalThis.RUBIX_KV) return globalThis.RUBIX_KV;
  return null;
}

async function kvGetJson(kv, key) {
  const raw = await kv.get(key);
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw));
  } catch {
    return null;
  }
}

async function kvPutJson(kv, key, value) {
  await kv.put(key, JSON.stringify(value));
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex) {
  const out = new Uint8Array(Math.floor(hex.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

function bytesToBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function sha256Hex(input) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return bytesToHex(new Uint8Array(buf));
}

async function hashPassword(password, saltHex) {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: hexToBytes(saltHex),
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256,
  );
  return bytesToHex(new Uint8Array(bits));
}

function timingSafeHexEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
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

function buildSessionCookie(request, token, maxAgeSec) {
  const url = new URL(request.url);
  const forwardedProto = request.headers.get('x-forwarded-proto');
  const isHttps = url.protocol === 'https:' || forwardedProto === 'https';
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
  return parts.join('; ');
}

function verifyCsrf(request) {
  const requestedWith = request.headers.get('x-requested-with');
  if (requestedWith !== 'Rubix') {
    return jsonResponse({ ok: false, error: 'Request blocked.' }, 403);
  }
  const origin = request.headers.get('origin');
  if (origin) {
    const expectedHost = (
      request.headers.get('x-forwarded-host') ||
      request.headers.get('host') ||
      new URL(request.url).host
    )
      .split(',')[0]
      .trim();
    try {
      const originHost = new URL(origin).host;
      if (expectedHost && originHost !== expectedHost) {
        return jsonResponse({ ok: false, error: 'Origin mismatch.' }, 403);
      }
    } catch {
      return jsonResponse({ ok: false, error: 'Invalid origin.' }, 403);
    }
  }
  return null;
}

async function readJsonBody(request) {
  const contentLength = Number(request.headers.get('content-length') || 0);
  if (contentLength > MAX_BODY_BYTES) {
    return null;
  }
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) return null;
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed;
  } catch {
    return null;
  }
}

function cloneAvatar(avatar) {
  return {
    colors: { ...avatar.colors },
    headShape: avatar.headShape,
    faceId: avatar.faceId,
    hatId: avatar.hatId,
  };
}

function isValidAvatar(value) {
  if (!value || typeof value !== 'object') return false;
  if (!value.colors || typeof value.colors !== 'object') return false;
  const colorKeys = ['head', 'torso', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg'];
  for (const key of colorKeys) {
    if (typeof value.colors[key] !== 'string' || !HEX_COLOR_REGEX.test(value.colors[key])) {
      return false;
    }
  }
  if (!VALID_HEAD_SHAPES.includes(value.headShape)) return false;
  if (!VALID_FACES.includes(value.faceId)) return false;
  if (!VALID_HATS.includes(value.hatId)) return false;
  return true;
}

function toPublicUser(account) {
  return {
    id: account.id,
    username: account.username,
    joinedAt: account.joinedAt,
    avatar: cloneAvatar(account.avatar),
    friendIds: Array.isArray(account.friendIds) ? [...account.friendIds] : [],
    ownedItemIds: Array.isArray(account.ownedItemIds)
      ? [...account.ownedItemIds]
      : [...STARTER_ITEM_IDS],
  };
}

async function getAuthenticatedUser(request, kv) {
  const cookies = parseCookies(request.headers.get('cookie'));
  const rawToken = cookies[SESSION_COOKIE];
  if (!rawToken || rawToken.length < 16) return null;

  const tokenHash = await sha256Hex(rawToken);
  const session = await kvGetJson(kv, `session:${tokenHash}`);
  if (!session || typeof session.userId !== 'number') return null;
  if (Date.parse(session.expiresAt) <= Date.now()) {
    await kv.delete(`session:${tokenHash}`);
    return null;
  }

  const account = await kvGetJson(kv, `user:${session.userId}`);
  if (!account) return null;
  return { account, tokenHash };
}

async function issueSession(kv, userId) {
  const rawBytes = crypto.getRandomValues(new Uint8Array(32));
  const rawToken = bytesToBase64Url(rawBytes);
  const tokenHash = await sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  await kvPutJson(kv, `session:${tokenHash}`, { userId, expiresAt });
  return rawToken;
}

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  const method = request.method.toUpperCase();

  // Health check
  if (pathname === '/api/health' && method === 'GET') {
    const kv = getKv(env);
    return jsonResponse({ ok: true, mode: 'edgeone', kvBound: Boolean(kv), multiplayer: false });
  }

  const kv = getKv(env);
  if (!kv) {
    return jsonResponse(
      {
        ok: false,
        error:
          'EdgeOne KV storage is not bound yet. In EdgeOne Pages, create a KV namespace and bind it as variable name RUBIX_KV.',
      },
      503,
    );
  }

  // GET /api/auth/me
  if (pathname === '/api/auth/me' && method === 'GET') {
    const auth = await getAuthenticatedUser(request, kv);
    if (!auth) {
      return jsonResponse({ ok: false, user: null }, 401);
    }
    return jsonResponse({ ok: true, user: toPublicUser(auth.account) });
  }

  // POST /api/auth/signup
  if (pathname === '/api/auth/signup' && method === 'POST') {
    const csrfErr = verifyCsrf(request);
    if (csrfErr) return csrfErr;
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ ok: false, error: 'Invalid request body.' }, 400);

    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!USERNAME_REGEX.test(username)) {
      return jsonResponse(
        { ok: false, error: 'Username must be 3–20 letters, numbers, or underscores.' },
        400,
      );
    }
    if (password.length < 4 || password.length > 128) {
      return jsonResponse({ ok: false, error: 'Password must be 4–128 characters.' }, 400);
    }

    const lower = username.toLowerCase();
    const existingName = await kvGetJson(kv, `username:${lower}`);
    if (existingName) {
      return jsonResponse({ ok: false, error: 'That username is already taken.' }, 409);
    }

    // Allocate sequential numeric ID
    const counter = await kvGetJson(kv, 'counter:users');
    let nextId = counter && typeof counter.nextId === 'number' ? counter.nextId + 1 : 1;
    // Guard against stale edge-cache reads colliding on an existing user ID
    for (let attempt = 0; attempt < 25; attempt++) {
      const taken = await kvGetJson(kv, `user:${nextId}`);
      if (!taken) break;
      nextId += 1;
    }

    const saltHex = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
    const passwordHash = await hashPassword(password, saltHex);

    const account = {
      id: nextId,
      username,
      joinedAt: new Date().toISOString(),
      avatar: cloneAvatar(DEFAULT_AVATAR),
      friendIds: [],
      ownedItemIds: [...STARTER_ITEM_IDS],
      passwordSalt: saltHex,
      passwordHash,
    };

    await kvPutJson(kv, 'counter:users', { nextId });
    await kvPutJson(kv, `user:${nextId}`, account);
    await kvPutJson(kv, `username:${lower}`, { userId: nextId });

    const token = await issueSession(kv, nextId);
    const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
    return jsonResponse(
      { ok: true, user: toPublicUser(account) },
      201,
      { 'Set-Cookie': buildSessionCookie(request, token, maxAgeSec) },
    );
  }

  // POST /api/auth/login
  if (pathname === '/api/auth/login' && method === 'POST') {
    const csrfErr = verifyCsrf(request);
    if (csrfErr) return csrfErr;
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ ok: false, error: 'Invalid request body.' }, 400);

    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!username || !password || password.length > 128) {
      return jsonResponse({ ok: false, error: 'Enter both your username and password.' }, 400);
    }

    const nameEntry = await kvGetJson(kv, `username:${username.toLowerCase()}`);
    if (!nameEntry || typeof nameEntry.userId !== 'number') {
      return jsonResponse({ ok: false, error: 'Incorrect username or password.' }, 401);
    }

    const account = await kvGetJson(kv, `user:${nameEntry.userId}`);
    if (!account) {
      return jsonResponse({ ok: false, error: 'Incorrect username or password.' }, 401);
    }

    const candidateHash = await hashPassword(password, account.passwordSalt);
    if (!timingSafeHexEqual(candidateHash, account.passwordHash)) {
      return jsonResponse({ ok: false, error: 'Incorrect username or password.' }, 401);
    }

    const token = await issueSession(kv, account.id);
    const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
    return jsonResponse(
      { ok: true, user: toPublicUser(account) },
      200,
      { 'Set-Cookie': buildSessionCookie(request, token, maxAgeSec) },
    );
  }

  // POST /api/auth/logout
  if (pathname === '/api/auth/logout' && method === 'POST') {
    const csrfErr = verifyCsrf(request);
    if (csrfErr) return csrfErr;
    const auth = await getAuthenticatedUser(request, kv);
    if (auth) {
      await kv.delete(`session:${auth.tokenHash}`);
    }
    return jsonResponse(
      { ok: true },
      200,
      { 'Set-Cookie': buildSessionCookie(request, '', 0) },
    );
  }

  // GET /api/users?ids=... or ?q=...
  if (pathname === '/api/users' && method === 'GET') {
    const auth = await getAuthenticatedUser(request, kv);
    if (!auth) return jsonResponse({ ok: false, error: 'Sign in required.' }, 401);

    const idsParam = url.searchParams.get('ids') || '';
    const qParam = (url.searchParams.get('q') || '').trim();

    if (idsParam) {
      const ids = Array.from(
        new Set(
          idsParam
            .split(',')
            .map((s) => Number(s.trim()))
            .filter((n) => Number.isInteger(n) && n > 0),
        ),
      ).slice(0, MAX_FRIENDS);
      const users = (
        await Promise.all(ids.map((id) => kvGetJson(kv, `user:${id}`)))
      )
        .filter(Boolean)
        .map(toPublicUser);
      return jsonResponse({ ok: true, users });
    }

    if (qParam) {
      let account = null;
      if (/^#?\d+$/.test(qParam)) {
        const numId = Number(qParam.replace('#', ''));
        account = await kvGetJson(kv, `user:${numId}`);
      }
      if (!account) {
        const nameEntry = await kvGetJson(kv, `username:${qParam.toLowerCase()}`);
        if (nameEntry && typeof nameEntry.userId === 'number') {
          account = await kvGetJson(kv, `user:${nameEntry.userId}`);
        }
      }
      return jsonResponse({ ok: true, users: account ? [toPublicUser(account)] : [] });
    }

    return jsonResponse({ ok: true, users: [toPublicUser(auth.account)] });
  }

  // GET /api/users/:id
  const userIdMatch = pathname.match(/^\/api\/users\/(\d+)$/);
  if (userIdMatch && method === 'GET') {
    const auth = await getAuthenticatedUser(request, kv);
    if (!auth) return jsonResponse({ ok: false, error: 'Sign in required.' }, 401);
    const id = Number(userIdMatch[1]);
    if (!Number.isInteger(id) || id <= 0) {
      return jsonResponse({ ok: false, error: 'Invalid user ID.' }, 400);
    }
    const account = await kvGetJson(kv, `user:${id}`);
    if (!account) return jsonResponse({ ok: false, error: 'User not found.' }, 404);
    return jsonResponse({ ok: true, user: toPublicUser(account) });
  }

  // PUT /api/me/avatar
  if (pathname === '/api/me/avatar' && method === 'PUT') {
    const csrfErr = verifyCsrf(request);
    if (csrfErr) return csrfErr;
    const auth = await getAuthenticatedUser(request, kv);
    if (!auth) return jsonResponse({ ok: false, error: 'Sign in required.' }, 401);
    const body = await readJsonBody(request);
    if (!body || !isValidAvatar(body.avatar)) {
      return jsonResponse({ ok: false, error: 'Invalid avatar settings.' }, 400);
    }

    auth.account.avatar = {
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

    await kvPutJson(kv, `user:${auth.account.id}`, auth.account);
    return jsonResponse({ ok: true, user: toPublicUser(auth.account) });
  }

  // POST /api/me/friends/:targetId
  const friendMatch = pathname.match(/^\/api\/me\/friends\/(\d+)$/);
  if (friendMatch && method === 'POST') {
    const csrfErr = verifyCsrf(request);
    if (csrfErr) return csrfErr;
    const auth = await getAuthenticatedUser(request, kv);
    if (!auth) return jsonResponse({ ok: false, error: 'Sign in required.' }, 401);

    const targetId = Number(friendMatch[1]);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      return jsonResponse({ ok: false, error: 'Invalid target user ID.' }, 400);
    }
    if (targetId === auth.account.id) {
      return jsonResponse({ ok: false, error: 'You cannot add yourself as a friend.' }, 400);
    }

    const body = await readJsonBody(request);
    if (!body || typeof body.add !== 'boolean') {
      return jsonResponse({ ok: false, error: 'Invalid friend request.' }, 400);
    }

    const target = await kvGetJson(kv, `user:${targetId}`);
    if (!target) return jsonResponse({ ok: false, error: 'User not found.' }, 404);

    const updateList = (list, otherId, add) => {
      const set = new Set(Array.isArray(list) ? list : []);
      if (add) set.add(otherId);
      else set.delete(otherId);
      return Array.from(set).slice(0, MAX_FRIENDS);
    };

    auth.account.friendIds = updateList(auth.account.friendIds, target.id, body.add);
    target.friendIds = updateList(target.friendIds, auth.account.id, body.add);

    await kvPutJson(kv, `user:${auth.account.id}`, auth.account);
    await kvPutJson(kv, `user:${target.id}`, target);

    return jsonResponse({ ok: true, user: toPublicUser(auth.account) });
  }

  return jsonResponse({ ok: false, error: 'Not found.' }, 404);
}

export default onRequest;
