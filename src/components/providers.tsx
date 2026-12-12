'use client';

import { useEffect } from 'react';
import { useTheme } from 'next-themes';
import { ThemeProvider } from '@/components/ThemeProvider';
import { FirebaseClientProvider } from '@/firebase';
import { applyThemeMode, getStoredThemeMode, syncDomThemeFromStorage } from '@/lib/theme-sync';

function ThemeSyncBridge() {
  const { theme, setTheme } = useTheme();

  // On mount and whenever custom theme events fire, keep next-themes & DOM locked in sync
  useEffect(() => {
    const sync = () => {
      const mode = syncDomThemeFromStorage();
      setTheme(mode);
    };
    sync();

    window.addEventListener('app_theme_changed', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('app_theme_changed', sync);
      window.removeEventListener('storage', sync);
    };
  }, [setTheme]);

  // Whenever a component calls next-themes setTheme('light' | 'dark'), mirror to all keys & listeners
  useEffect(() => {
    if (theme === 'dark' || theme === 'light') {
      const stored = getStoredThemeMode();
      if (stored !== theme) {
        applyThemeMode(theme, true);
      } else {
        syncDomThemeFromStorage();
      }
    }
  }, [theme]);

  return null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="dark"
      enableSystem={false}
      storageKey="mol5saty_theme"
      disableTransitionOnChange
    >
      <ThemeSyncBridge />
      <FirebaseClientProvider>{children}</FirebaseClientProvider>
    </ThemeProvider>
  );
}
