const TOKEN_KEY = 'campus_token';
const USER_KEY = 'campus_user';
const PREFS_KEY = 'campus_preferences';

export function getStoredToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) || 'null');
  } catch {
    return null;
  }
}

export function setStoredAuth(token, user) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
  else localStorage.removeItem(USER_KEY);
}

export function clearStoredAuth() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function getStoredPreferences() {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
  } catch {
    return {};
  }
}

export function setStoredPreferences(prefs) {
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
}

export function clearStoredPreferences() {
  localStorage.removeItem(PREFS_KEY);
}

export function initials(name) {
  if (!name) return '?';
  return String(name)
    .trim()
    .split(/\s+/)
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

export function downloadCsv(filename, rows, columns, onEmpty) {
  if (!rows || !rows.length) {
    if (onEmpty) onEmpty();
    return;
  }
  const csv = [columns.join(',')]
    .concat(
      rows.map((row) =>
        columns
          .map((col) => {
            const value = String(row[col] ?? '').replace(/"/g, '""');
            return `"${value}"`;
          })
          .join(',')
      )
    )
    .join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function createApiClient({ onUnauthorized, onPasswordChangeRequired }) {
  return async function api(url, options = {}) {
    const token = getStoredToken();
    const response = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers || {})
      }
    });

    const json = await response.json().catch(() => ({}));

    if (response.status === 401) {
      clearStoredAuth();
      if (onUnauthorized) onUnauthorized();
      throw new Error(json.error || 'Please sign in again.');
    }

    if (response.status === 403 && json.code === 'PASSWORD_CHANGE_REQUIRED') {
      const currentUser = getStoredUser() || {};
      const updated = { ...currentUser, must_change_password: true };
      setStoredAuth(token, updated);
      if (onPasswordChangeRequired) onPasswordChangeRequired(updated);
      throw Object.assign(new Error(json.error || 'Password change required'), {
        code: json.code
      });
    }

    if (!response.ok) {
      throw new Error(json.error || 'Request failed');
    }

    return json.data;
  };
}
