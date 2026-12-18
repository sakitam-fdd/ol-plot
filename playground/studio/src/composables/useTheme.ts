import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

export type ThemePreference = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'ol-plot-studio-theme';

function readStoredPreference(): ThemePreference {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === 'light' || raw === 'dark') {
      return raw;
    }
  } catch {
    // Ignore storage read failures in restricted environments.
  }
  return 'system';
}

function applyMetaColorScheme(pref: ThemePreference): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.content = pref === 'system' ? 'light dark' : pref;
  }
}

export function useTheme() {
  const preference = ref<ThemePreference>(readStoredPreference());
  const systemDark = ref(
    typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches,
  );

  const resolvedTheme = computed<'light' | 'dark'>(() => {
    if (preference.value === 'system') {
      return systemDark.value ? 'dark' : 'light';
    }
    return preference.value;
  });

  const setPreference = (next: ThemePreference) => {
    preference.value = next;
    applyMetaColorScheme(next);
    try {
      if (next === 'system') {
        window.localStorage.removeItem(STORAGE_KEY);
      } else {
        window.localStorage.setItem(STORAGE_KEY, next);
      }
    } catch {
      // Ignore storage write failures.
    }
  };

  const cycleTheme = () => {
    const order: ThemePreference[] = ['system', 'light', 'dark'];
    const next = order[(order.indexOf(preference.value) + 1) % order.length];
    setPreference(next);
  };

  let mediaQuery: MediaQueryList | null = null;
  const handleMediaChange = (event: MediaQueryListEvent) => {
    systemDark.value = event.matches;
  };

  const handleStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) {
      const next = readStoredPreference();
      preference.value = next;
      applyMetaColorScheme(next);
    }
  };

  onMounted(() => {
    applyMetaColorScheme(preference.value);
    if (typeof window.matchMedia === 'function') {
      mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      systemDark.value = mediaQuery.matches;
      mediaQuery.addEventListener('change', handleMediaChange);
    }
    window.addEventListener('storage', handleStorage);
  });

  onBeforeUnmount(() => {
    mediaQuery?.removeEventListener('change', handleMediaChange);
    window.removeEventListener('storage', handleStorage);
  });

  return {
    preference,
    resolvedTheme,
    setPreference,
    cycleTheme,
  };
}
