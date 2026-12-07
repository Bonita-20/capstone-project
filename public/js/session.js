const SESSION_KEY = 'ticketing_session_v1';

export function getSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.token !== 'string' || !parsed.user) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function setSession({ token, user }) {
  localStorage.setItem(SESSION_KEY, JSON.stringify({ token, user }));
}

export function clearSession() {
  localStorage.removeItem(SESSION_KEY);
}

export function getToken() {
  return getSession()?.token ?? null;
}

export function getCurrentUser() {
  return getSession()?.user ?? null;
}
