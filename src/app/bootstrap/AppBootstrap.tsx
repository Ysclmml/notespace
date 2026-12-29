import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect } from "react";

import { AppShell } from "../shell/AppShell";
import { AppSettingsProvider, useAppSettings } from "../settings";

function WindowAppearance() {
  const {
    settings: { theme },
  } = useAppSettings();
  useEffect(() => {
    if (!isTauri()) return;
    // Leave the native window free to track OS changes in system mode.
    void getCurrentWindow()
      .setTheme(theme === "system" ? null : theme === "paper" ? "light" : theme)
      .catch(() => {
        // A host without title-bar styling can still use the WebView palette.
      });
  }, [theme]);
  return null;
}

export function AppBootstrap() {
  return (
    <AppSettingsProvider>
      <WindowAppearance />
      <AppShell />
    </AppSettingsProvider>
  );
}
