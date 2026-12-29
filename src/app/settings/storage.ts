import { normalizeAppSettings, type AppSettings } from "./model";

export const APP_SETTINGS_STORAGE_KEY = "markdown-workspace.settings.v1";

export interface SettingsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function browserSettingsStorage(): SettingsStorage | null {
  if (typeof window === "undefined") return null;

  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadAppSettings(
  storage: SettingsStorage | null = browserSettingsStorage(),
): AppSettings {
  if (!storage) return normalizeAppSettings(undefined);

  try {
    const serialized = storage.getItem(APP_SETTINGS_STORAGE_KEY);
    const stored = serialized ? JSON.parse(serialized) : null;
    // Earlier versions persisted the default even if the slider was never touched.
    if (stored?.contentWidth === 920 && !stored.widthExplicit) delete stored.contentWidth;
    return normalizeAppSettings(stored);
  } catch {
    return normalizeAppSettings({});
  }
}

export function saveAppSettings(
  settings: AppSettings,
  storage: SettingsStorage | null = browserSettingsStorage(),
): boolean {
  if (!storage) return false;

  try {
    storage.setItem(
      APP_SETTINGS_STORAGE_KEY,
      JSON.stringify(
        settings.contentWidth === 920 ? { ...settings, widthExplicit: true } : settings,
      ),
    );
    return true;
  } catch {
    return false;
  }
}
