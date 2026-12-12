'use client';

import { useState, useEffect, useCallback } from 'react';
import { applyThemeMode, getStoredThemeMode, syncDomThemeFromStorage } from '@/lib/theme-sync';

export type ThemeColor = 'blue' | 'green';
export type ThemeMode = 'light' | 'dark';

export const getMol5satyStyles = (theme: ThemeColor, mode: ThemeMode): React.CSSProperties => {
  if (theme === 'green') {
    if (mode === 'dark') {
      return {
        '--bg': '#04130d',
        '--card-bg': '#072418',
        '--ink': '#ecfdf5',
        '--ink-dim': 'rgba(236, 253, 245, 0.7)',
        '--ink-faint': 'rgba(236, 253, 245, 0.12)',
        '--border': '#059669',
        '--accent': '#10b981',
        '--accent-hover': '#34d399',
        '--accent-dim': 'rgba(16, 185, 129, 0.15)',
        '--success': '#10b981',
        '--warning': '#fbbf24',
      } as React.CSSProperties;
    }
    // green light
    return {
      '--bg': '#f0fdf4',
      '--card-bg': '#ffffff',
      '--ink': '#064e3b',
      '--ink-dim': '#374151',
      '--ink-faint': 'rgba(6, 78, 59, 0.08)',
      '--border': '#bbf7d0',
      '--accent': '#059669',
      '--accent-hover': '#047857',
      '--accent-dim': 'rgba(5, 150, 105, 0.12)',
      '--success': '#059669',
      '--warning': '#d97706',
    } as React.CSSProperties;
  }

  // theme === 'blue'
  if (mode === 'dark') {
    return {
      '--bg': '#080d1a',
      '--card-bg': '#0d1629',
      '--ink': '#f8fafc',
      '--ink-dim': 'rgba(248, 250, 252, 0.7)',
      '--ink-faint': 'rgba(248, 250, 252, 0.12)',
      '--border': '#1e3a8a',
      '--accent': '#3b82f6',
      '--accent-hover': '#60a5fa',
      '--accent-dim': 'rgba(59, 130, 246, 0.15)',
      '--success': '#10b981',
      '--warning': '#f59e0b',
    } as React.CSSProperties;
  }

  // blue light (default)
  return {
    '--bg': '#f0f4f9',
    '--card-bg': '#ffffff',
    '--ink': '#0f172a',
    '--ink-dim': '#475569',
    '--ink-faint': 'rgba(15, 23, 42, 0.08)',
    '--border': '#cbd5e1',
    '--accent': '#2563eb',
    '--accent-hover': '#1d4ed8',
    '--accent-dim': 'rgba(37, 99, 235, 0.12)',
    '--success': '#10b981',
    '--warning': '#f59e0b',
  } as React.CSSProperties;
};

export function useMol5satyTheme() {
  const [theme, setThemeState] = useState<ThemeColor>('blue');
  const [mode, setModeState] = useState<ThemeMode>('dark');

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const readStored = () => {
      const storedAccent = (localStorage.getItem('mol5saty_accent_color') as ThemeColor) || 'blue';
      const storedMode = syncDomThemeFromStorage();
      setThemeState(storedAccent === 'green' ? 'green' : 'blue');
      setModeState(storedMode);
    };

    readStored();
    window.addEventListener('mol5saty_theme_change', readStored);
    window.addEventListener('app_theme_changed', readStored);
    window.addEventListener('storage', readStored);

    return () => {
      window.removeEventListener('mol5saty_theme_change', readStored);
      window.removeEventListener('app_theme_changed', readStored);
      window.removeEventListener('storage', readStored);
    };
  }, []);

  const setTheme = useCallback((newTheme: ThemeColor) => {
    setThemeState(newTheme);
    if (typeof window !== 'undefined') {
      localStorage.setItem('mol5saty_accent_color', newTheme);
      window.dispatchEvent(new Event('mol5saty_theme_change'));
    }
  }, []);

  const setMode = useCallback((newMode: ThemeMode) => {
    setModeState(newMode);
    applyThemeMode(newMode, true);
  }, []);

  const toggleMode = useCallback(() => {
    const nextMode: ThemeMode = getStoredThemeMode() === 'dark' ? 'light' : 'dark';
    setMode(nextMode);
  }, [setMode]);

  const styles = getMol5satyStyles(theme, mode);

  return {
    theme,
    mode,
    isDarkMode: mode === 'dark',
    setTheme,
    setMode,
    toggleMode,
    styles,
  };
}
