import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { AppSettingsProvider } from "./AppSettingsProvider";
import { DEFAULT_APP_SETTINGS } from "./model";
import {
  APP_SETTINGS_STORAGE_KEY,
  loadAppSettings,
  saveAppSettings,
  type SettingsStorage,
} from "./storage";
import { useAppSettings } from "./useAppSettings";

class MemoryStorage implements SettingsStorage {
  readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

function SettingsProbe() {
  const { resetSettings, setLocale, settings, updateSettings } = useAppSettings();
  return (
    <div>
      <output aria-label="locale">{settings.locale}</output>
      <output aria-label="font-size">{settings.editorFontSize}</output>
      <output aria-label="auto-save-mode">{settings.autoSaveMode}</output>
      <output aria-label="auto-save-delay">{settings.autoSaveDelaySeconds}</output>
      <output aria-label="startup-behavior">{settings.startupBehavior}</output>
      <output aria-label="show-favorites">{String(settings.showFavorites)}</output>
      <output aria-label="search-history-limit">{settings.searchHistoryLimit}</output>
      <output aria-label="check-updates">{String(settings.checkUpdatesOnStartup)}</output>
      <output aria-label="bold-shortcut">{settings.shortcuts.toggleBold ?? "none"}</output>
      <button
        onClick={() =>
          updateSettings({
            shortcuts: { ...settings.shortcuts, toggleBold: "Mod+J", heading1: null },
          })
        }
        type="button"
      >
        Custom shortcut
      </button>
      <button onClick={() => updateSettings({ startupBehavior: "empty" })} type="button">
        Start empty
      </button>
      <button onClick={() => updateSettings({ showFavorites: false })} type="button">
        Hide favorites
      </button>
      <button onClick={() => updateSettings({ searchHistoryLimit: 22 })} type="button">
        Keep more searches
      </button>
      <button
        onClick={() => updateSettings({ checkUpdatesOnStartup: false })}
        type="button"
      >
        Disable update checks
      </button>
      <button onClick={() => setLocale("en-US")} type="button">
        English
      </button>
      <button onClick={() => updateSettings({ editorFontSize: 21 })} type="button">
        Large text
      </button>
      <button
        onClick={() =>
          updateSettings({ autoSaveMode: "afterDelay", autoSaveDelaySeconds: 12 })
        }
        type="button"
      >
        Auto-save
      </button>
      <button onClick={resetSettings} type="button">
        Reset
      </button>
    </div>
  );
}

describe("AppSettingsProvider", () => {
  it("widens the legacy default once and keeps an explicitly reselected width", () => {
    const storage = new MemoryStorage();
    for (const contentWidth of [850, 920, 1320]) {
      storage.setItem(
        APP_SETTINGS_STORAGE_KEY,
        JSON.stringify({ contentWidth, theme: "dark" }),
      );
      expect(loadAppSettings(storage)).toMatchObject({
        contentWidth: contentWidth === 920 ? 1080 : contentWidth,
        theme: "dark",
      });
    }
    saveAppSettings({ ...DEFAULT_APP_SETTINGS, contentWidth: 920 }, storage);
    expect(loadAppSettings(storage).contentWidth).toBe(920);
  });
  it("loads, updates, persists and resets settings", async () => {
    const storage = new MemoryStorage();
    storage.values.set(
      APP_SETTINGS_STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_APP_SETTINGS, editorFontSize: 18 }),
    );
    const { unmount } = render(
      <AppSettingsProvider storage={storage}>
        <SettingsProbe />
      </AppSettingsProvider>,
    );

    expect(screen.getByLabelText("font-size")).toHaveTextContent("18");
    fireEvent.click(screen.getByRole("button", { name: "English" }));
    fireEvent.click(screen.getByRole("button", { name: "Large text" }));
    fireEvent.click(screen.getByRole("button", { name: "Auto-save" }));
    fireEvent.click(screen.getByRole("button", { name: "Start empty" }));
    fireEvent.click(screen.getByRole("button", { name: "Hide favorites" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep more searches" }));
    fireEvent.click(screen.getByRole("button", { name: "Disable update checks" }));
    fireEvent.click(screen.getByRole("button", { name: "Custom shortcut" }));
    await waitFor(() =>
      expect(JSON.parse(storage.getItem(APP_SETTINGS_STORAGE_KEY) ?? "{}")).toMatchObject({
        autoSaveDelaySeconds: 12,
        autoSaveMode: "afterDelay",
        checkUpdatesOnStartup: false,
        editorFontSize: 21,
        locale: "en-US",
        searchHistoryLimit: 22,
        showFavorites: false,
        startupBehavior: "empty",
        shortcuts: { toggleBold: "Mod+J", heading1: null },
      }),
    );

    unmount();
    render(
      <AppSettingsProvider storage={storage}>
        <SettingsProbe />
      </AppSettingsProvider>,
    );
    expect(screen.getByLabelText("locale")).toHaveTextContent("en-US");
    expect(screen.getByLabelText("font-size")).toHaveTextContent("21");
    expect(screen.getByLabelText("auto-save-mode")).toHaveTextContent("afterDelay");
    expect(screen.getByLabelText("auto-save-delay")).toHaveTextContent("12");
    expect(screen.getByLabelText("startup-behavior")).toHaveTextContent("empty");
    expect(screen.getByLabelText("show-favorites")).toHaveTextContent("false");
    expect(screen.getByLabelText("search-history-limit")).toHaveTextContent("22");
    expect(screen.getByLabelText("check-updates")).toHaveTextContent("false");
    expect(screen.getByLabelText("bold-shortcut")).toHaveTextContent("Mod+J");

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(screen.getByLabelText("locale")).toHaveTextContent("zh-CN");
    expect(screen.getByLabelText("font-size")).toHaveTextContent("16");
    expect(screen.getByLabelText("auto-save-mode")).toHaveTextContent("manual");
    expect(screen.getByLabelText("auto-save-delay")).toHaveTextContent("5");
    expect(screen.getByLabelText("startup-behavior")).toHaveTextContent("restore");
    expect(screen.getByLabelText("show-favorites")).toHaveTextContent("true");
    expect(screen.getByLabelText("search-history-limit")).toHaveTextContent("15");
    expect(screen.getByLabelText("check-updates")).toHaveTextContent("true");
    expect(screen.getByLabelText("bold-shortcut")).toHaveTextContent("Mod+B");
  });

  it("uses safe defaults when browser storage is unavailable", () => {
    expect(() =>
      renderToString(
        <AppSettingsProvider storage={null}>
          <SettingsProbe />
        </AppSettingsProvider>,
      ),
    ).not.toThrow();
  });

  it("normalizes malformed persisted values", () => {
    const storage = new MemoryStorage();
    storage.values.set(
      APP_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        autoSaveDelaySeconds: 900,
        autoSaveMode: "whenever",
        codeWrap: "yes",
        checkUpdatesOnStartup: "never",
        editorFontSize: 900,
        locale: "invalid",
        searchHistoryLimit: 99,
        showFavorites: "hidden",
      }),
    );
    render(
      <AppSettingsProvider storage={storage}>
        <SettingsProbe />
      </AppSettingsProvider>,
    );

    expect(screen.getByLabelText("locale")).toHaveTextContent("zh-CN");
    expect(screen.getByLabelText("font-size")).toHaveTextContent("28");
    expect(screen.getByLabelText("auto-save-mode")).toHaveTextContent("manual");
    expect(screen.getByLabelText("auto-save-delay")).toHaveTextContent("300");
    expect(screen.getByLabelText("show-favorites")).toHaveTextContent("true");
    expect(screen.getByLabelText("search-history-limit")).toHaveTextContent("30");
    expect(screen.getByLabelText("check-updates")).toHaveTextContent("true");
  });
});
