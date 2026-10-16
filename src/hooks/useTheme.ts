import { useEffect } from 'react';
import { THEME_STORAGE_KEY } from '../data/settings';
import type { ThemePreference } from '../domain/types';

/** Keep the <html> class in sync with the saved preference and the OS setting. */
export function useApplyTheme(preference: ThemePreference) {
  useEffect(() => {
    // matchMedia is missing in some embedded browsers; fall back to light for "system".
    const media = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    const apply = () => {
      const dark = preference === 'dark' || (preference === 'system' && Boolean(media?.matches));
      document.documentElement.classList.toggle('dark', dark);
    };
    apply();
    try {
      localStorage.setItem(THEME_STORAGE_KEY, preference);
    } catch {
      /* ignore: storage can be unavailable in private modes */
    }
    media?.addEventListener('change', apply);
    return () => media?.removeEventListener('change', apply);
  }, [preference]);
}
