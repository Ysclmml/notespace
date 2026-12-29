import { describe, expect, it } from "vitest";

import {
  AUTO_SAVE_DELAY_MAX_SECONDS,
  AUTO_SAVE_DELAY_MIN_SECONDS,
  DEFAULT_APP_SETTINGS,
  DEFAULT_SEARCH_HISTORY_LIMIT,
  SEARCH_HISTORY_LIMIT_MAX,
  SEARCH_HISTORY_LIMIT_MIN,
  normalizeAppSettings,
} from "./model";

describe("normalizeAppSettings", () => {
  it("upgrades old outline and diagram preferences safely", () => {
    expect(normalizeAppSettings({ diagramStyle: "other" })).toMatchObject({
      outlineDepth: 4,
      diagramStyle: "engineering",
    });
    expect(normalizeAppSettings({ diagramStyle: "sketch", outlineDepth: 5 })).toMatchObject(
      { outlineDepth: 5, diagramStyle: "sketch" },
    );
    expect(normalizeAppSettings({ outlineDepth: 12 }).outlineDepth).toBe(6);
  });
  it("migrates old typography without dropping existing sizes and rejects unknown choices", () => {
    expect(normalizeAppSettings({ editorFontSize: 21, contentWidth: 850 })).toEqual({
      ...DEFAULT_APP_SETTINGS,
      editorFontSize: 21,
      contentWidth: 850,
    });
    expect(
      normalizeAppSettings({
        theme: "auto",
        proseFont: [],
        lineSpacing: "1",
        paragraphSpacing: false,
      }),
    ).toEqual(DEFAULT_APP_SETTINGS);
    for (const theme of ["light", "paper", "dark", "system"]) {
      expect(normalizeAppSettings({ theme }).theme).toBe(theme);
    }
  });
  it("shows favorites by default and preserves an explicit hidden preference", () => {
    expect(DEFAULT_APP_SETTINGS.showNotebookCovers).toBe(false);
    expect(normalizeAppSettings({ showNotebookCovers: true }).showNotebookCovers).toBe(
      true,
    );
    expect(normalizeAppSettings({ showNotebookCovers: "true" }).showNotebookCovers).toBe(
      false,
    );
    expect(DEFAULT_APP_SETTINGS.showFavorites).toBe(true);
    expect(normalizeAppSettings(undefined).showFavorites).toBe(true);
    expect(normalizeAppSettings({ showFavorites: false }).showFavorites).toBe(false);
    expect(normalizeAppSettings({ showFavorites: "hidden" }).showFavorites).toBe(true);
  });

  it("keeps the local notebook choices independent of the shelf switch and theme", () => {
    expect(
      normalizeAppSettings({ notebookMark: "moon", coverStyle: "cloth", theme: "dark" }),
    ).toMatchObject({
      notebookMark: "moon",
      coverStyle: "cloth",
      theme: "dark",
      showNotebookCovers: false,
    });
    expect(normalizeAppSettings({ notebookMark: "other", coverStyle: [] })).toMatchObject({
      notebookMark: "orbit",
      coverStyle: "gallery",
    });
  });

  it("checks for updates on startup by default and preserves an explicit opt-out", () => {
    expect(DEFAULT_APP_SETTINGS.checkUpdatesOnStartup).toBe(true);
    expect(normalizeAppSettings(undefined).checkUpdatesOnStartup).toBe(true);
    expect(
      normalizeAppSettings({ checkUpdatesOnStartup: false }).checkUpdatesOnStartup,
    ).toBe(false);
    expect(
      normalizeAppSettings({ checkUpdatesOnStartup: "never" }).checkUpdatesOnStartup,
    ).toBe(true);
  });

  it("defaults search history to 15 entries and clamps custom limits to 1–30", () => {
    expect(DEFAULT_APP_SETTINGS.searchHistoryLimit).toBe(DEFAULT_SEARCH_HISTORY_LIMIT);
    expect(normalizeAppSettings(undefined).searchHistoryLimit).toBe(15);
    expect(normalizeAppSettings({ searchHistoryLimit: 24.6 }).searchHistoryLimit).toBe(25);
    expect(normalizeAppSettings({ searchHistoryLimit: 0 }).searchHistoryLimit).toBe(
      SEARCH_HISTORY_LIMIT_MIN,
    );
    expect(normalizeAppSettings({ searchHistoryLimit: 999 }).searchHistoryLimit).toBe(
      SEARCH_HISTORY_LIMIT_MAX,
    );
    expect(normalizeAppSettings({ searchHistoryLimit: "many" }).searchHistoryLimit).toBe(
      DEFAULT_SEARCH_HISTORY_LIMIT,
    );
  });

  it("migrates old preferences with defaults and normalizes explicit shortcut overrides", () => {
    expect(normalizeAppSettings({ locale: "en-US" }).shortcuts).toEqual(
      DEFAULT_APP_SETTINGS.shortcuts,
    );
    expect(
      normalizeAppSettings({
        shortcuts: { toggleBold: "Mod+J", heading1: null, toggleItalic: "Mod+S" },
      }).shortcuts,
    ).toMatchObject({ toggleBold: "Mod+J", heading1: null, toggleItalic: "Mod+I" });
  });
  it("restores browsing by default and accepts an explicit empty startup", () => {
    expect(DEFAULT_APP_SETTINGS.startupBehavior).toBe("restore");
    expect(normalizeAppSettings({ locale: "en-US" }).startupBehavior).toBe("restore");
    expect(normalizeAppSettings({ startupBehavior: "empty" }).startupBehavior).toBe(
      "empty",
    );
    expect(normalizeAppSettings({ startupBehavior: "anything" }).startupBehavior).toBe(
      "restore",
    );
  });

  it("defaults to manual saving with a five-second inactive delay", () => {
    expect(normalizeAppSettings(undefined)).toMatchObject({
      autoSaveMode: "manual",
      autoSaveDelaySeconds: 5,
    });
    expect(DEFAULT_APP_SETTINGS.autoSaveMode).toBe("manual");
  });

  it("accepts delayed auto-save and clamps its delay to 1–300 seconds", () => {
    expect(
      normalizeAppSettings({
        autoSaveMode: "afterDelay",
        autoSaveDelaySeconds: 0,
      }),
    ).toMatchObject({
      autoSaveMode: "afterDelay",
      autoSaveDelaySeconds: AUTO_SAVE_DELAY_MIN_SECONDS,
    });
    expect(normalizeAppSettings({ autoSaveDelaySeconds: 999 })).toMatchObject({
      autoSaveDelaySeconds: AUTO_SAVE_DELAY_MAX_SECONDS,
    });
  });

  it("falls back safely for unknown modes and invalid delays", () => {
    expect(
      normalizeAppSettings({
        autoSaveMode: "always",
        autoSaveDelaySeconds: Number.NaN,
      }),
    ).toMatchObject({
      autoSaveMode: "manual",
      autoSaveDelaySeconds: 5,
    });
  });
});
