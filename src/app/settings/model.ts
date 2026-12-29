import {
  DEFAULT_SHORTCUTS,
  normalizeShortcuts,
  type ShortcutBindings,
} from "../../features/shortcuts/shortcuts";
import {
  DEFAULT_SEARCH_HISTORY_LIMIT,
  normalizeSearchHistoryLimit,
} from "./searchHistoryLimit";

export const SUPPORTED_LOCALES = ["zh-CN", "en-US"] as const;
export const AUTO_SAVE_MODES = ["manual", "afterDelay"] as const;
export const STARTUP_BEHAVIORS = ["restore", "empty"] as const;
export const AUTO_SAVE_DELAY_MIN_SECONDS = 1;
export const AUTO_SAVE_DELAY_MAX_SECONDS = 300;

export type AppLocale = (typeof SUPPORTED_LOCALES)[number];
export type AutoSaveMode = (typeof AUTO_SAVE_MODES)[number];
export type StartupBehavior = (typeof STARTUP_BEHAVIORS)[number];

export type AppTheme = "light" | "paper" | "dark" | "system";
export const NOTEBOOK_MARKS = ["orbit", "mountain", "sun", "petal", "moon"] as const;
export const COVER_STYLES = ["gallery", "cloth", "horizon"] as const;
export type NotebookMark = (typeof NOTEBOOK_MARKS)[number];
export type CoverStyle = (typeof COVER_STYLES)[number];
export type ProseSpacing = "compact" | "standard" | "relaxed";

export const DEFAULT_TYPOGRAPHY = {
  editorFontSize: 16,
  contentWidth: 1080,
  proseFont: "system",
  lineSpacing: "standard",
  paragraphSpacing: "standard",
} as const;

export interface AppSettings {
  readonly theme: AppTheme;
  readonly proseFont: "system" | "serif";
  readonly lineSpacing: ProseSpacing;
  readonly paragraphSpacing: ProseSpacing;
  readonly locale: AppLocale;
  readonly editorFontSize: number;
  readonly contentWidth: number;
  readonly showCodeLineNumbers: boolean;
  readonly showTypingHints: boolean;
  readonly outlineDepth: number;
  readonly diagramStyle: "engineering" | "sketch";
  readonly showNotebookCovers: boolean;
  readonly notebookMark: NotebookMark;
  readonly coverStyle: CoverStyle;
  readonly showFavorites: boolean;
  readonly searchHistoryLimit: number;
  readonly checkUpdatesOnStartup: boolean;
  readonly codeWrap: boolean;
  readonly autoSaveMode: AutoSaveMode;
  readonly autoSaveDelaySeconds: number;
  readonly startupBehavior: StartupBehavior;
  readonly shortcuts: ShortcutBindings;
}

export const DEFAULT_APP_SETTINGS: Readonly<AppSettings> = Object.freeze({
  locale: "zh-CN",
  theme: "light",
  ...DEFAULT_TYPOGRAPHY,
  showCodeLineNumbers: true,
  showTypingHints: true,
  outlineDepth: 4,
  diagramStyle: "engineering",
  showNotebookCovers: false,
  notebookMark: "orbit",
  coverStyle: "gallery",
  showFavorites: true,
  searchHistoryLimit: DEFAULT_SEARCH_HISTORY_LIMIT,
  checkUpdatesOnStartup: true,
  codeWrap: true,
  autoSaveMode: "manual",
  autoSaveDelaySeconds: 5,
  startupBehavior: "restore",
  shortcuts: DEFAULT_SHORTCUTS,
});

function clampNumber(
  value: unknown,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.round(value)));
}

function spacing(value: unknown): ProseSpacing {
  return value === "compact" || value === "relaxed" ? value : "standard";
}

function booleanOr(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

export function isAppLocale(value: unknown): value is AppLocale {
  return value === "zh-CN" || value === "en-US";
}

export function isAutoSaveMode(value: unknown): value is AutoSaveMode {
  return value === "manual" || value === "afterDelay";
}

export function isStartupBehavior(value: unknown): value is StartupBehavior {
  return value === "restore" || value === "empty";
}

export function normalizeAppSettings(value: unknown): AppSettings {
  const candidate =
    typeof value === "object" && value !== null
      ? (value as Partial<Record<keyof AppSettings, unknown>>)
      : {};

  return {
    locale: isAppLocale(candidate.locale) ? candidate.locale : DEFAULT_APP_SETTINGS.locale,
    theme:
      candidate.theme === "paper" ||
      candidate.theme === "dark" ||
      candidate.theme === "system"
        ? candidate.theme
        : "light",
    proseFont: candidate.proseFont === "serif" ? "serif" : "system",
    lineSpacing: spacing(candidate.lineSpacing),
    paragraphSpacing: spacing(candidate.paragraphSpacing),
    editorFontSize: clampNumber(
      candidate.editorFontSize,
      DEFAULT_APP_SETTINGS.editorFontSize,
      12,
      28,
    ),
    contentWidth: clampNumber(
      candidate.contentWidth,
      DEFAULT_APP_SETTINGS.contentWidth,
      640,
      1600,
    ),
    showCodeLineNumbers: booleanOr(
      candidate.showCodeLineNumbers,
      DEFAULT_APP_SETTINGS.showCodeLineNumbers,
    ),
    showTypingHints: booleanOr(
      candidate.showTypingHints,
      DEFAULT_APP_SETTINGS.showTypingHints,
    ),
    outlineDepth: clampNumber(
      candidate.outlineDepth,
      DEFAULT_APP_SETTINGS.outlineDepth,
      1,
      6,
    ),
    diagramStyle: candidate.diagramStyle === "sketch" ? "sketch" : "engineering",
    showNotebookCovers: booleanOr(
      candidate.showNotebookCovers,
      DEFAULT_APP_SETTINGS.showNotebookCovers,
    ),
    notebookMark:
      NOTEBOOK_MARKS.find((mark) => mark === candidate.notebookMark) ??
      DEFAULT_APP_SETTINGS.notebookMark,
    coverStyle:
      COVER_STYLES.find((style) => style === candidate.coverStyle) ??
      DEFAULT_APP_SETTINGS.coverStyle,
    showFavorites: booleanOr(candidate.showFavorites, DEFAULT_APP_SETTINGS.showFavorites),
    searchHistoryLimit: normalizeSearchHistoryLimit(candidate.searchHistoryLimit),
    checkUpdatesOnStartup: booleanOr(
      candidate.checkUpdatesOnStartup,
      DEFAULT_APP_SETTINGS.checkUpdatesOnStartup,
    ),
    codeWrap: booleanOr(candidate.codeWrap, DEFAULT_APP_SETTINGS.codeWrap),
    autoSaveMode: isAutoSaveMode(candidate.autoSaveMode)
      ? candidate.autoSaveMode
      : DEFAULT_APP_SETTINGS.autoSaveMode,
    autoSaveDelaySeconds: clampNumber(
      candidate.autoSaveDelaySeconds,
      DEFAULT_APP_SETTINGS.autoSaveDelaySeconds,
      AUTO_SAVE_DELAY_MIN_SECONDS,
      AUTO_SAVE_DELAY_MAX_SECONDS,
    ),
    startupBehavior: isStartupBehavior(candidate.startupBehavior)
      ? candidate.startupBehavior
      : DEFAULT_APP_SETTINGS.startupBehavior,
    shortcuts: normalizeShortcuts(candidate.shortcuts),
  };
}

export {
  DEFAULT_SEARCH_HISTORY_LIMIT,
  SEARCH_HISTORY_LIMIT_MAX,
  SEARCH_HISTORY_LIMIT_MIN,
} from "./searchHistoryLimit";
