'use client';

export type AppThemeMode = 'dark' | 'light';

const THEME_KEYS = ['mol5saty_theme', 'app_mode_dark', 'mol5saty_mode', 'theme'] as const;

/**
 * Reads the persisted dark/light mode across all legacy and current keys.
 * Defaults to 'dark' unless explicitly set to 'light'.
 * Automatically ignores legacy color names ('blue', 'green') that used to collide with 'mol5saty_theme'.
 */
export function getStoredThemeMode(): AppThemeMode {
  if (typeof window === 'undefined') return 'dark';
  try {
    const candidates = [
      localStorage.getItem('mol5saty_theme'),
      localStorage.getItem('app_mode_dark'),
      localStorage.getItem('theme'),
      localStorage.getItem('mol5saty_mode'),
    ];
    for (const val of candidates) {
      if (val === 'light') return 'light';
      if (val === 'dark') return 'dark';
    }
  } catch {
    // ignore storage errors
  }
  return 'dark';
}

/**
 * Applies dark or light mode to <html>, updates colorScheme, persists to all keys
 * (including next-themes's key), and notifies listeners.
 */
export function applyThemeMode(mode: AppThemeMode, notify = true): void {
  if (typeof window === 'undefined') return;
  const isDark = mode === 'dark';
  try {
    for (const key of THEME_KEYS) {
      localStorage.setItem(key, mode);
    }
    const root = document.documentElement;
    root.classList.toggle('dark', isDark);
    root.classList.toggle('light', !isDark);
    root.style.colorScheme = mode;
    if (notify) {
      window.dispatchEvent(new CustomEvent('app_theme_changed', { detail: { mode } }));
      window.dispatchEvent(new Event('mol5saty_theme_change'));
    }
  } catch {
    // ignore storage errors
  }
}

/**
 * Syncs <html> classList & colorScheme from storage without dispatching a loop of events.
 */
export function syncDomThemeFromStorage(): AppThemeMode {
  const mode = getStoredThemeMode();
  if (typeof window !== 'undefined') {
    const isDark = mode === 'dark';
    const root = document.documentElement;
    root.classList.toggle('dark', isDark);
    root.classList.toggle('light', !isDark);
    root.style.colorScheme = mode;
  }
  return mode;
}
