import type { AppSettings, AppTheme } from "./model";

export function applyTheme(theme: AppTheme, systemDark = false) {
  document.documentElement.dataset.theme =
    theme === "system" ? (systemDark ? "dark" : "light") : theme;
}

export const darkQuery = "(prefers-color-scheme: dark)";

export function observeTheme(theme: AppTheme) {
  const media = theme === "system" ? window.matchMedia?.(darkQuery) : undefined;
  const update = () => applyTheme(theme, media?.matches);
  update();
  media?.addEventListener("change", update);
  return () => media?.removeEventListener("change", update);
}

type Typography = Pick<
  AppSettings,
  "proseFont" | "lineSpacing" | "paragraphSpacing" | "editorFontSize" | "contentWidth"
>;

export function typographyProperties(prefs: Typography) {
  return {
    "--app-editor-font-size": `${prefs.editorFontSize}px`,
    "--prose-max": `${prefs.contentWidth}px`,
    "--prose-font": prefs.proseFont === "serif" ? "var(--font-serif)" : "var(--font-ui)",
    "--prose-leading": { compact: "1.6", standard: "1.8", relaxed: "2.05" }[
      prefs.lineSpacing
    ],
    "--prose-gap": { compact: "0.35em", standard: "0.8em", relaxed: "1em" }[
      prefs.paragraphSpacing
    ],
  };
}

// Only an explicit change to text metrics needs a reading anchor. Sample each
// visible pane once, without touching the selection or walking the long document.
export function captureReadingPositions() {
  const positions: { pane: HTMLElement; block: Element; top: number }[] = [];
  for (const pane of document.querySelectorAll<HTMLElement>(".visual-markdown-editor")) {
    if (pane.closest("[data-parked-visual]") || pane.scrollTop <= 0 || !pane.clientHeight)
      continue;
    const blocks = pane.querySelector(".ProseMirror")?.children;
    if (!blocks?.length) continue;
    const edge = pane.getBoundingClientRect().top;
    let lo = 0;
    let hi = blocks.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (blocks[mid]!.getBoundingClientRect().bottom <= edge) lo = mid + 1;
      else hi = mid;
    }
    const block = blocks[lo];
    if (block) positions.push({ pane, block, top: block.getBoundingClientRect().top });
  }
  return () => {
    for (const { pane, block, top } of positions) {
      const delta = block.getBoundingClientRect().top - top;
      // WKWebView truncates fractional scrollTop assignments. Round the
      // destination so stepping the same preference back can't creep upward.
      if (Math.abs(delta) >= 0.5) pane.scrollTop = Math.round(pane.scrollTop + delta);
    }
  };
}
