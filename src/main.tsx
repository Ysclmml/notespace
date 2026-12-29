import React from "react";
import ReactDOM from "react-dom/client";

import { applyTheme, darkQuery } from "./app/settings/appearance";
import { loadAppSettings } from "./app/settings/storage";
import "./styles/tokens.css";
import "./styles/base.css";

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Application root element is missing");
}

async function renderApplication() {
  // Paint the saved paper colour while the desktop editor bundle loads.
  if (__APP_SURFACE__ !== "mobile") {
    const { theme } = loadAppSettings();
    applyTheme(theme, theme === "system" && window.matchMedia?.(darkQuery).matches);
  }
  const Application =
    __APP_SURFACE__ === "mobile"
      ? (await import("./mobile/MobileAppBootstrap")).MobileAppBootstrap
      : (await import("./app/bootstrap/AppBootstrap")).AppBootstrap;

  ReactDOM.createRoot(rootElement as HTMLElement).render(
    <React.StrictMode>
      <Application />
    </React.StrictMode>,
  );
}

void renderApplication();
