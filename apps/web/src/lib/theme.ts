import { useEffect, useState } from 'react';

export type ThemePreference = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'publigo-theme';
const THEME_EVENT = 'publigo:theme-change';

function resolveDark(preference: ThemePreference): boolean {
  if (preference === 'dark') return true;
  if (preference === 'light') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function getStoredThemePreference(): ThemePreference {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
  } catch {
    // Fallback al atributo del documento
  }
  const attr = document.documentElement.dataset.themePreference;
  return attr === 'light' || attr === 'dark' ? attr : 'system';
}

function commitThemeDom(preference: ThemePreference): void {
  const dark = resolveDark(preference);
  document.documentElement.dataset.themePreference = preference;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (themeColor) themeColor.content = dark ? '#0b111c' : '#f6f8fb';
}

/**
 * Cambia el tema con animación circular expansiva usando View Transitions API
 * (y transición suave de colores como respaldo cuando no está disponible).
 */
export function setThemePreference(
  next: ThemePreference,
  origin?: { clientX: number; clientY: number },
): void {
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Continuar en memoria
  }

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const docWithVT = document as Document & {
    startViewTransition?: (cb: () => void) => { ready: Promise<void> };
  };

  if (!reducedMotion && typeof docWithVT.startViewTransition === 'function') {
    const x = origin?.clientX ?? window.innerWidth / 2;
    const y = origin?.clientY ?? 36;
    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    );

    const transition = docWithVT.startViewTransition(() => {
      commitThemeDom(next);
    });

    void transition.ready.then(() => {
      document.documentElement.animate(
        {
          clipPath: [
            `circle(0px at ${x}px ${y}px)`,
            `circle(${endRadius}px at ${x}px ${y}px)`,
          ],
        },
        {
          duration: 460,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          pseudoElement: '::view-transition-new(root)',
        },
      );
    }).catch(() => undefined);
  } else {
    document.documentElement.classList.add('theme-transitioning');
    commitThemeDom(next);
    window.setTimeout(() => {
      document.documentElement.classList.remove('theme-transitioning');
    }, 360);
  }

  window.dispatchEvent(new CustomEvent<ThemePreference>(THEME_EVENT, { detail: next }));
}

export function useThemePreference() {
  const [preference, setPreference] = useState<ThemePreference>(getStoredThemePreference);
  const [isDark, setIsDark] = useState<boolean>(() => resolveDark(getStoredThemePreference()));

  useEffect(() => {
    const syncDom = (pref: ThemePreference) => {
      commitThemeDom(pref);
      setIsDark(resolveDark(pref));
    };

    syncDom(preference);

    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onMediaChange = () => {
      if (getStoredThemePreference() === 'system') {
        syncDom('system');
      }
    };
    const onThemeEvent = (event: Event) => {
      const next = (event as CustomEvent<ThemePreference>).detail ?? getStoredThemePreference();
      setPreference(next);
      setIsDark(resolveDark(next));
    };

    media.addEventListener('change', onMediaChange);
    window.addEventListener(THEME_EVENT, onThemeEvent);
    return () => {
      media.removeEventListener('change', onMediaChange);
      window.removeEventListener(THEME_EVENT, onThemeEvent);
    };
  }, [preference]);

  return {
    preference,
    isDark,
    changeTheme: (next: ThemePreference, origin?: { clientX: number; clientY: number }) => {
      setPreference(next);
      setThemePreference(next, origin);
    },
    toggleLightDark: (origin?: { clientX: number; clientY: number }) => {
      const next: ThemePreference = isDark ? 'light' : 'dark';
      setPreference(next);
      setThemePreference(next, origin);
    },
  };
}
