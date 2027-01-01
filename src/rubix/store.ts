import {
  localCreateAccount,
  localFetchSessionUser,
  localFetchUserById,
  localFetchUsersByIds,
  localFindUserByQuery,
  localLoginAccount,
  localLogoutAccount,
  localSaveUserAvatar,
  localToggleFriendship,
} from './localDb';
import type { AvatarConfig, RubixUser } from './types';

declare global {
  interface Window {
    __RUBIX_STANDALONE__?: boolean;
  }
}

export interface AuthResult {
  ok: boolean;
  user?: RubixUser;
  error?: string;
}

export function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  return window.__RUBIX_STANDALONE__ === true || window.location.protocol === 'file:';
}

// Use the host website's /api/* backend whenever served over http(s) (EdgeOne Pages KV or Express).
// Only fall back to local browser IndexedDB when opened directly as a file:// URL.
function useOfflineLocalDb(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.protocol === 'file:';
}

const API_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'Rubix',
};

async function requestJson<T>(url: string, init?: RequestInit): Promise<{
  status: number;
  data: T | null;
}> {
  try {
    const res = await fetch(url, {
      credentials: 'include',
      ...init,
      headers: {
        ...API_HEADERS,
        ...(init?.headers ?? {}),
      },
    });
    const data = (await res.json().catch(() => null)) as T | null;
    return { status: res.status, data };
  } catch {
    return { status: 0, data: null };
  }
}

export async function checkMultiplayerSupported(): Promise<boolean> {
  if (useOfflineLocalDb()) return false;
  const { status, data } = await requestJson<{ ok?: boolean; multiplayer?: boolean }>(
    '/api/health',
  );
  return status === 200 && data?.ok === true && data.multiplayer === true;
}

export async function fetchSessionUser(): Promise<RubixUser | null> {
  if (useOfflineLocalDb()) return localFetchSessionUser();
  const { status, data } = await requestJson<{ ok: boolean; user: RubixUser | null }>(
    '/api/auth/me',
  );
  if (status === 200 && data?.ok && data.user) {
    return data.user;
  }
  return null;
}

export async function fetchUserById(id: number): Promise<RubixUser | null> {
  if (useOfflineLocalDb()) return localFetchUserById(id);
  const { status, data } = await requestJson<{ ok: boolean; user?: RubixUser }>(
    `/api/users/${encodeURIComponent(String(id))}`,
  );
  if (status === 200 && data?.ok && data.user) {
    return data.user;
  }
  return null;
}

export async function fetchUsersByIds(ids: number[]): Promise<RubixUser[]> {
  if (useOfflineLocalDb()) return localFetchUsersByIds(ids);
  if (ids.length === 0) return [];
  const { status, data } = await requestJson<{ ok: boolean; users?: RubixUser[] }>(
    `/api/users?ids=${encodeURIComponent(ids.join(','))}`,
  );
  if (status === 200 && data?.ok && Array.isArray(data.users)) {
    return data.users;
  }
  return [];
}

export async function findUserByQuery(query: string): Promise<RubixUser | null> {
  if (useOfflineLocalDb()) return localFindUserByQuery(query);
  const trimmed = query.trim();
  if (!trimmed) return null;
  const { status, data } = await requestJson<{ ok: boolean; users?: RubixUser[] }>(
    `/api/users?q=${encodeURIComponent(trimmed)}`,
  );
  if (status === 200 && data?.ok && Array.isArray(data.users) && data.users.length > 0) {
    return data.users[0];
  }
  return null;
}

export async function createAccount(
  usernameInput: string,
  password: string,
): Promise<AuthResult> {
  if (useOfflineLocalDb()) return localCreateAccount(usernameInput, password);
  const { status, data } = await requestJson<AuthResult>('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ username: usernameInput.trim(), password }),
  });
  if (status === 201 && data?.ok && data.user) {
    return { ok: true, user: data.user };
  }
  if (status === 0 || (status === 404 && !data)) {
    return {
      ok: false,
      error:
        'Database API (/api/auth/signup) not found. Make sure edge-functions/api/[[default]].js is deployed with RUBIX_KV bound on EdgeOne.',
    };
  }
  return {
    ok: false,
    error: data?.error ?? 'Could not create account right now.',
  };
}

export async function loginAccount(
  usernameInput: string,
  password: string,
): Promise<AuthResult> {
  if (useOfflineLocalDb()) return localLoginAccount(usernameInput, password);
  const { status, data } = await requestJson<AuthResult>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username: usernameInput.trim(), password }),
  });
  if (status === 200 && data?.ok && data.user) {
    return { ok: true, user: data.user };
  }
  if (status === 0 || (status === 404 && !data)) {
    return {
      ok: false,
      error:
        'Database API (/api/auth/login) not found. Make sure edge-functions/api/[[default]].js is deployed with RUBIX_KV bound on EdgeOne.',
    };
  }
  return {
    ok: false,
    error: data?.error ?? 'Incorrect username or password.',
  };
}

export async function logoutAccount(): Promise<void> {
  if (useOfflineLocalDb()) {
    await localLogoutAccount();
    return;
  }
  await requestJson('/api/auth/logout', { method: 'POST' });
}

export async function saveUserAvatar(
  avatar: AvatarConfig,
): Promise<AuthResult> {
  if (useOfflineLocalDb()) return localSaveUserAvatar(avatar);
  const { status, data } = await requestJson<AuthResult>('/api/me/avatar', {
    method: 'PUT',
    body: JSON.stringify({ avatar }),
  });
  if (status === 200 && data?.ok && data.user) {
    return { ok: true, user: data.user };
  }
  return {
    ok: false,
    error: data?.error ?? 'Could not save avatar.',
  };
}

export async function toggleFriendship(
  targetId: number,
  add: boolean,
): Promise<AuthResult> {
  if (useOfflineLocalDb()) return localToggleFriendship(targetId, add);
  const { status, data } = await requestJson<AuthResult>(
    `/api/me/friends/${encodeURIComponent(String(targetId))}`,
    {
      method: 'POST',
      body: JSON.stringify({ add }),
    },
  );
  if (status === 200 && data?.ok && data.user) {
    return { ok: true, user: data.user };
  }
  return {
    ok: false,
    error: data?.error ?? 'Could not update friends.',
  };
}
