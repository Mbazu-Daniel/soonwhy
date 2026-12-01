import { API_BASE, API_PREFIX } from './config';

export interface User {
  id: string;
  email: string;
  name: string | null;
  image?: string | null;
  emailVerified: boolean;
}

export const LEGACY_SESSION_TOKEN_KEY = 'session_token';

export interface AuthResult {
  data?: { session: { token: string; id: string; expiresAt: string }; user: User };
  error?: { message: string; status: number };
}

function authErrorMessage(data: unknown, fallback: string): string {
  if (!data || typeof data !== 'object') return fallback;
  const body = data as { message?: unknown; detail?: unknown; title?: unknown };

  for (const value of [body.message, body.detail, body.title]) {
    if (typeof value !== 'string' || !value.trim()) continue;
    const text = readableError(value);
    if (text !== 'Internal Server Error' && text !== 'An unexpected error occurred') return text;
  }

  return fallback;
}

function readableError(value: string): string {
  const trimmed = value.trim();
  if (!trimmed.startsWith('[')) return trimmed;

  try {
    const issues = JSON.parse(trimmed) as Array<{ message?: string }>;
    return issues.find((issue) => issue.message)?.message || trimmed;
  } catch {
    return trimmed;
  }
}

function withSessionToken(data: AuthResult['data'] & { token?: string }) {
  if (!data?.token || data.session?.token) return data;
  return {
    ...data,
    session: { token: data.token, id: '', expiresAt: '' },
  };
}

export interface AuthProviders {
  emailAndPassword: boolean;
  google: boolean;
  github: boolean;
  oidc: { id: string; name: string } | null;
}

export async function signIn(email: string, password: string): Promise<AuthResult> {
  try {
    const res = await fetch(`${API_BASE}${API_PREFIX}/auth/sign-in`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) return { error: { message: authErrorMessage(data, 'Sign in failed'), status: res.status } };
    return { data: withSessionToken(data) };
  } catch (err) {
    return { error: { message: err instanceof Error ? err.message : 'Sign in failed', status: 0 } };
  }
}

export async function signUp(email: string, password: string): Promise<AuthResult> {
  try {
    const res = await fetch(`${API_BASE}${API_PREFIX}/auth/sign-up`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) return { error: { message: authErrorMessage(data, 'Sign up failed'), status: res.status } };
    return { data: withSessionToken(data) };
  } catch (err) {
    return { error: { message: err instanceof Error ? err.message : 'Sign up failed', status: 0 } };
  }
}

export async function getAuthProviders(): Promise<AuthProviders> {
  const fallback: AuthProviders = { emailAndPassword: true, google: false, github: false, oidc: null };

  try {
    const res = await fetch(`${API_BASE}${API_PREFIX}/auth/providers`, {
      credentials: 'include',
    });
    if (!res.ok) return fallback;
    return { ...fallback, ...(await res.json()) };
  } catch {
    return fallback;
  }
}

export function getSsoSignInUrl(callbackPath = '/auth/callback'): string {
  const callbackURL = typeof window !== 'undefined'
    ? new URL(callbackPath, window.location.origin).toString()
    : callbackPath;

  return `${API_BASE}${API_PREFIX}/auth/sso?callbackURL=${encodeURIComponent(callbackURL)}`;
}

export function getSocialSignInUrl(provider: 'google' | 'github', callbackPath = '/auth/callback'): string {
  const callbackURL = typeof window !== 'undefined'
    ? new URL(callbackPath, window.location.origin).toString()
    : callbackPath;

  return `${API_BASE}${API_PREFIX}/auth/social/${provider}?callbackURL=${encodeURIComponent(callbackURL)}`;
}

export async function signOut(): Promise<void> {
  try {
    await fetch(`${API_BASE}${API_PREFIX}/auth/sign-out`, {
      method: 'POST',
      credentials: 'include',
    });
  } catch {
  }
}

export async function getSession(): Promise<AuthResult> {
  try {
    const res = await fetch(`${API_BASE}${API_PREFIX}/auth/session`, {
      credentials: 'include',
    });
    const data = await res.json();
    if (!res.ok) return { error: { message: authErrorMessage(data, 'Session expired'), status: res.status } };
    if (typeof window !== 'undefined') localStorage.removeItem(LEGACY_SESSION_TOKEN_KEY);
    return { data };
  } catch {
    return { error: { message: 'Network error', status: 0 } };
  }
}

export function clearSession() {
  if (typeof window !== 'undefined') {
    localStorage.removeItem(LEGACY_SESSION_TOKEN_KEY);
    localStorage.removeItem('org_id');
    localStorage.removeItem('org_slug');
    localStorage.removeItem('project_id');
  }
}
