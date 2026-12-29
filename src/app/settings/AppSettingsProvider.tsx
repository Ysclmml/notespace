import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useMemo,
  useState,
  type PropsWithChildren,
} from "react";

import { captureReadingPositions, observeTheme, typographyProperties } from "./appearance";
import { AppSettingsContext } from "./context";
import {
  DEFAULT_APP_SETTINGS,
  normalizeAppSettings,
  type AppLocale,
  type AppSettings,
} from "./model";
import {
  browserSettingsStorage,
  loadAppSettings,
  saveAppSettings,
  type SettingsStorage,
} from "./storage";

export interface AppSettingsProviderProps extends PropsWithChildren {
  readonly initialSettings?: Partial<AppSettings>;
  readonly storage?: SettingsStorage | null;
}

export function AppSettingsProvider({
  children,
  initialSettings,
  storage,
}: AppSettingsProviderProps) {
  const resolvedStorage = useMemo(
    () => (storage === undefined ? browserSettingsStorage() : storage),
    [storage],
  );
  const [settings, setSettings] = useState<AppSettings>(() =>
    normalizeAppSettings({
      ...loadAppSettings(resolvedStorage),
      ...initialSettings,
    }),
  );

  useEffect(() => {
    saveAppSettings(settings, resolvedStorage);
  }, [resolvedStorage, settings]);

  const {
    theme,
    locale,
    contentWidth,
    editorFontSize,
    proseFont,
    lineSpacing,
    paragraphSpacing,
  } = settings;
  const hasLayout = useRef(false);
  useLayoutEffect(() => {
    const root = document.documentElement;
    const old = { theme: root.dataset.theme, locale: root.dataset.locale };
    const properties = Object.keys(typographyProperties(DEFAULT_APP_SETTINGS)).map(
      (key) => [key, root.style.getPropertyValue(key)] as const,
    );
    return () => {
      for (const [key, value] of Object.entries(old)) {
        if (value === undefined) delete root.dataset[key];
        else root.dataset[key] = value;
      }
      for (const [key, value] of properties) root.style.setProperty(key, value);
      hasLayout.current = false;
    };
  }, []);
  useLayoutEffect(() => observeTheme(theme), [theme]);
  useLayoutEffect(() => {
    document.documentElement.dataset.locale = locale;
  }, [locale]);

  useLayoutEffect(() => {
    const restore = hasLayout.current ? captureReadingPositions() : null;
    const props = typographyProperties({
      contentWidth,
      editorFontSize,
      proseFont,
      lineSpacing,
      paragraphSpacing,
    });
    for (const [key, value] of Object.entries(props)) {
      document.documentElement.style.setProperty(key, value);
    }
    hasLayout.current = true;
    restore?.();
  }, [contentWidth, editorFontSize, proseFont, lineSpacing, paragraphSpacing]);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((current) => normalizeAppSettings({ ...current, ...patch }));
  }, []);

  const setLocale = useCallback((locale: AppLocale) => {
    setSettings((current) => ({ ...current, locale }));
  }, []);

  const resetSettings = useCallback(() => {
    setSettings({ ...DEFAULT_APP_SETTINGS });
  }, []);

  const value = useMemo(
    () => ({ settings, updateSettings, setLocale, resetSettings }),
    [resetSettings, setLocale, settings, updateSettings],
  );

  return <AppSettingsContext value={value}>{children}</AppSettingsContext>;
}
