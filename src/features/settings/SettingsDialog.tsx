import { restoreDialogFocus } from "../../app/shell/dialogFocus";
import { CloseIcon, SearchIcon } from "../../app/shell/icons";
import { ChoiceMenu } from "../../app/shell/ChoiceMenu";
import { useEffect, useId, useRef, useState } from "react";

import { useI18n } from "../../app/i18n";
import { normalizeSearchHistoryLimit } from "../../app/settings/searchHistoryLimit";
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  AUTO_SAVE_DELAY_MAX_SECONDS,
  AUTO_SAVE_DELAY_MIN_SECONDS,
  SEARCH_HISTORY_LIMIT_MAX,
  SEARCH_HISTORY_LIMIT_MIN,
  useAppSettings,
  type AppLocale,
  type AutoSaveMode,
  type StartupBehavior,
} from "../../app/settings";
import { loadSearchHistory } from "../workspace-search/searchHistory";
import { formatShortcut } from "../shortcuts/shortcuts";
import { shortcutLabels } from "../shortcuts/labels";
import { AppearanceSettings, CoverChoices, TypographySlider } from "./AppearanceSettings";
import { ShortcutSettings } from "./ShortcutSettings";
import "./SettingsDialog.css";

type SettingsSection =
  | "general"
  | "editor"
  | "appearance"
  | "shortcuts"
  | "reading"
  | "save"
  | "history"
  | "images"
  | "about";

const pageKeys: Record<SettingsSection, readonly (keyof AppSettings)[]> = {
  general: ["locale", "startupBehavior", "showFavorites"],
  appearance: [
    "theme",
    "outlineDepth",
    "diagramStyle",
    "showNotebookCovers",
    "notebookMark",
    "coverStyle",
  ],
  save: ["autoSaveMode", "autoSaveDelaySeconds"],
  editor: ["editorFontSize", "showCodeLineNumbers", "codeWrap", "showTypingHints"],
  about: ["checkUpdatesOnStartup"],
  history: ["searchHistoryLimit"],
  reading: [],
  shortcuts: [],
  images: [],
};
type ResetRequest = {
  kind: "all" | "page" | "limit";
  patch: Partial<AppSettings>;
  removed: number;
};

function HistoryLimitInput({ applyLimit }: { applyLimit: (limit: number) => void }) {
  const { settings } = useAppSettings();
  const { t } = useI18n();
  const [draft, setDraft] = useState<string | null>(null);
  // Applying partial digits would permanently truncate saved history.
  const commit = () => {
    if (draft && Number.isFinite(Number(draft))) {
      applyLimit(normalizeSearchHistoryLimit(Number(draft)));
    }
    setDraft(null);
  };
  return (
    <input
      aria-label={t("settings.searchHistoryLimit")}
      type="number"
      min={SEARCH_HISTORY_LIMIT_MIN}
      max={SEARCH_HISTORY_LIMIT_MAX}
      step="1"
      value={draft ?? settings.searchHistoryLimit}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || draft === null) return;
        if (event.key === "Escape" || event.key === "Enter") {
          event.preventDefault();
          event.stopPropagation();
          if (event.key === "Enter") commit();
          else setDraft(null);
        }
      }}
    />
  );
}

export interface SettingsDialogProps {
  readonly open: boolean;
  readonly initialSection?: SettingsSection;
  readonly onImages?: () => void;
  readonly workspaceName?: string;
  readonly onAbout?: () => void;
  readonly onClose: () => void;
}

function SwitchRow({
  checked,
  description,
  showDescription,
  label,
  onChange,
}: {
  readonly checked: boolean;
  readonly description: string;
  readonly showDescription?: boolean;
  readonly label: string;
  readonly onChange: (checked: boolean) => void;
}) {
  return (
    <label
      className="settings-switch-row"
      title={showDescription ? undefined : description}
    >
      <span className="settings-field__copy">
        <strong>{label}</strong>
        {showDescription && <small>{description}</small>}
      </span>
      <span className="settings-switch">
        <input
          aria-label={label}
          aria-description={description}
          checked={checked}
          onChange={(event) => onChange(event.currentTarget.checked)}
          type="checkbox"
        />
        <span aria-hidden="true" className="settings-switch__track" />
      </span>
    </label>
  );
}

export function SettingsDialog({
  open,
  initialSection,
  onClose,
  onImages,
  workspaceName,
  onAbout,
}: SettingsDialogProps) {
  const { t } = useI18n();
  const { settings, updateSettings, setLocale } = useAppSettings();
  const [request, setRequest] = useState<ResetRequest | null>(null);
  const [notice, setNotice] = useState("");
  const cancelRef = useRef<HTMLButtonElement>(null);
  const resetRef = useRef<HTMLButtonElement>(null);
  const pending = useRef(false);
  useEffect(() => {
    if (request) cancelRef.current?.focus({ preventScroll: true });
    else if (pending.current && open) resetRef.current?.focus({ preventScroll: true });
    pending.current = !!request;
  }, [request, open]);
  const [query, setQuery] = useState("");
  const zh = settings.locale === "zh-CN";
  const [section, setSection] = useState<SettingsSection>("general");
  const [previousSection, setPreviousSection] = useState<SettingsSection>();
  if (previousSection !== initialSection) {
    setPreviousSection(initialSection);
    if (initialSection) setSection(initialSection);
  }
  const dialogRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  const titleId = useId();
  const panelId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const original =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const surface = original?.matches(".ProseMirror")
      ? ".ProseMirror"
      : original?.matches(".cm-content") && !original.closest(".ProseMirror")
        ? ".cm-content"
        : null;
    const host = surface ? original?.closest<HTMLElement>("[data-editor-tab]") : null;
    const session = host?.dataset.session;
    const selection = document.getSelection();
    const inEditor = selection?.focusNode && original?.contains(selection.focusNode);
    const viewport = original?.closest(".visual-markdown-editor, .cm-scroller");
    const bounds = viewport?.getBoundingClientRect();
    const caret =
      surface && inEditor && selection?.rangeCount && bounds?.height
        ? selection.getRangeAt(0).getBoundingClientRect()
        : undefined;
    const offscreen =
      caret && bounds && (caret.bottom <= bounds.top || caret.top >= bounds.bottom);
    closeButtonRef.current?.focus({ preventScroll: true });
    // WebKit may still route text to the native editable selection even
    // though the close button has focus. The editor keeps its own selection.
    if (
      surface &&
      inEditor &&
      selection?.focusNode &&
      original?.contains(selection.focusNode) &&
      dialogRef.current?.contains(document.activeElement)
    ) {
      selection.removeAllRanges();
    }
    const blockBackgroundInput = (event: Event) => {
      if (
        event.target instanceof Element &&
        event.target.closest(".ProseMirror, .cm-content") &&
        !event.target.closest('[aria-modal="true"]')
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    const edits = ["beforeinput", "paste", "cut", "drop"];
    for (const type of edits) document.addEventListener(type, blockBackgroundInput, true);

    // A late editor mount may request focus after settings opened. Keep this
    // guard local to the dialog instead of restyling a long document as inert.
    const containFocus = (event: FocusEvent) => {
      const dialog = dialogRef.current;
      if (
        !dialog?.isConnected ||
        !(event.target instanceof HTMLElement) ||
        dialog.contains(event.target) ||
        event.target.closest('[aria-modal="true"]')
      )
        return;
      const previous = event.relatedTarget;
      const fallback = pending.current ? cancelRef.current : closeButtonRef.current;
      const target =
        previous instanceof HTMLElement &&
        dialog.contains(previous) &&
        !previous.closest("[inert], [disabled]")
          ? previous
          : fallback;
      target?.focus({ preventScroll: true });
    };
    document.addEventListener("focusin", containFocus, true);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      // WebKit can interpret Backspace on a dialog button as browser Back.
      if (
        event.key === "Backspace" &&
        !(
          event.target instanceof Element &&
          event.target.closest("input, textarea, [contenteditable=true]")
        )
      ) {
        event.preventDefault();
        return;
      }
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (pending.current) setRequest(null);
      else closeRef.current();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("focusin", containFocus, true);
      window.removeEventListener("keydown", handleKeyDown);
      for (const type of edits)
        document.removeEventListener(type, blockBackgroundInput, true);
      // Refocusing an off-screen caret can cause a delayed native scroll.
      if (offscreen) return;
      // Locale and code preferences may remount the editor while settings
      // is open. Only return to the same surface in the same active tab.
      const target =
        !original?.isConnected &&
        surface &&
        host?.isConnected &&
        host.dataset.session === session &&
        host.closest('[data-focused="true"]')
          ? host.querySelector<HTMLElement>(surface + ":not([data-parked-visual] *)")
          : original;
      restoreDialogFocus(target);
    };
  }, [open]);

  if (!open) {
    if (request) setRequest(null);
    if (notice) setNotice("");
    if (query) setQuery("");
    return null;
  }

  const sections: ReadonlyArray<{
    id: SettingsSection;
    label: string;
    path: string;
  }> = [
    {
      id: "general",
      label: t("settings.general"),
      path: "M3 7h3m4 0h11M3 17h11m4 0h3M6 4v6h4V4H6Zm8 10v6h4v-6h-4Z",
    },

    {
      id: "appearance",
      label: zh ? "外观与主题" : "Appearance",
      path: "M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18Zm0 0v18m3-16v14m3-13v12",
    },
    {
      id: "reading",
      label: zh ? "阅读与排版" : "Reading & Type",
      path: "M3 5q4-2 9 1 5-3 9-1v15q-4-2-9 0-5-2-9 0ZM12 6v14",
    },
    {
      id: "editor",
      label: zh ? "编辑与粘贴" : "Editing & Paste",
      path: "M4 8V5h16v3M12 5v14m-4 0h8",
    },
    {
      id: "save",
      label: zh ? "文件与保存" : "Files & Saving",
      path: "M4 3h12l4 4v14H4zM8 3v6h7V3M8 21v-8h8v8",
    },
    {
      id: "images",
      label: zh ? "图片与附件" : "Images & Files",
      path: "M3 4h18v16H3zM3 16l6-6 5 5 3-3 4 4M16 8h1",
    },
    {
      id: "history",
      label: zh ? "搜索与历史" : "Search & History",
      path: "M18 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM16 15l5 6",
    },
    {
      id: "shortcuts",
      label: shortcutLabels[settings.locale].title,
      path: "M9 9H6a3 3 0 1 1 3-3v12a3 3 0 1 1-3-3h12a3 3 0 1 1-3 3V6a3 3 0 1 1 3 3H9Z",
    },
    {
      id: "about",
      label: zh ? "关于与更新" : "About & Updates",
      path: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 11v6m0-10v1",
    },
  ];
  const keywords: Record<SettingsSection, string> = {
    general: "通用 界面语言 启动 恢复 收藏 语言 language startup restore favorites general",
    appearance:
      "外观 流程图 工程 手绘 大纲 标题层级 outline depth mermaid flowchart sketch 工作区 图标 笔记本 封面 画廊 布纹 远山 workspace icon notebook covers gallery cloth horizon 亮色 浅色 雾蓝 暖纸 暗色 深色 深夜蓝 夜间 跟随系统 主题 theme light mist blue warm paper midnight dark system",
    reading:
      "阅读 排版 字体 字号 大小 正文宽度 内容宽度 行距 段距 行间距 段落间距 衬线 font size width line spacing paragraph serif",
    editor:
      "编辑 代码块 自动换行 行号 输入提示 粘贴 纯文本 markdown paste wrap line numbers typing hints code",
    images: "图片 截图 粘贴 路径 保存 目录 附件 clipboard paste screenshot image folder",
    save: "文件 自动保存 手动保存 延迟 间隔 秒 save saving auto delay manual",
    history: "最近搜索 数量 搜索历史 记录 history search recent limit",
    shortcuts: "快捷键 快捷方式 按键 shortcuts keyboard",
    about: "关于 更新 检查 版本 about updates version",
  };
  const words = query.trim().toLocaleLowerCase().split(/\s+/u);
  const visible = sections.filter(({ id, label }) =>
    words.every((word) => (label.toLocaleLowerCase() + " " + keywords[id]).includes(word)),
  );
  const active = visible.some((s) => s.id === section) ? section : visible[0]?.id;
  const prepareReset = (kind: ResetRequest["kind"], limit?: number) => {
    const count = loadSearchHistory(undefined, SEARCH_HISTORY_LIMIT_MAX).length;
    const patch: Partial<AppSettings> =
      kind === "all"
        ? {
            ...DEFAULT_APP_SETTINGS,
            searchHistoryLimit: Math.max(DEFAULT_APP_SETTINGS.searchHistoryLimit, count),
          }
        : kind === "limit"
          ? { searchHistoryLimit: limit }
          : Object.fromEntries(
              (active ? pageKeys[active] : []).map((key) => [
                key,
                DEFAULT_APP_SETTINGS[key],
              ]),
            );
    const removed = Math.max(0, count - (patch.searchHistoryLimit ?? count));
    if (kind === "limit" && !removed) {
      updateSettings(patch);
      return;
    }
    setNotice("");
    setRequest({ kind, patch, removed });
  };
  const search = zh ? "搜索设置" : "Search settings";
  return (
    <div
      className="settings-dialog-layer"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) onClose();
      }}
    >
      <section
        aria-labelledby={titleId}
        aria-modal="true"
        className="settings-dialog"
        tabIndex={-1}
        onClick={(event) => {
          // WebKit can blur to body when a label or button is clicked.
          if (
            document.activeElement !== document.body ||
            !(event.target instanceof Element)
          )
            return;
          const control = event.target.closest<HTMLElement>(
            "button, input, label, [role=combobox]",
          );
          const field = control instanceof HTMLLabelElement ? control.control : control;
          (field ?? event.currentTarget).focus({ preventScroll: true });
        }}
        onKeyDown={(event) => {
          if (
            event.key !== "Tab" ||
            event.defaultPrevented ||
            event.nativeEvent.isComposing
          )
            return;
          const dialog = dialogRef.current;
          if (!dialog) return;
          const fields = [
            ...dialog.querySelectorAll<HTMLElement>(
              'button:not([disabled]):not([tabindex="-1"]), input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
            ),
          ].filter((field) => !field.closest('[hidden], [inert], [aria-hidden="true"]'));
          const first = fields[0];
          const last = fields.at(-1);
          if (!first || !last) return;
          const active = document.activeElement;
          if (
            !dialog.contains(active) ||
            (event.shiftKey ? active === first : active === last)
          ) {
            event.preventDefault();
            event.stopPropagation();
            (event.shiftKey ? last : first).focus();
          }
        }}
        ref={dialogRef}
        role="dialog"
      >
        <header className="settings-dialog__titlebar">
          <h2 id={titleId}>{t("settings.title")}</h2>
          <button
            aria-label={t("common.close")}
            className="settings-dialog__close"
            onClick={onClose}
            ref={closeButtonRef}
            type="button"
          >
            <CloseIcon />
          </button>
        </header>

        <div className="settings-dialog__body" inert={!!request}>
          <div className="settings-sidebar">
            <div className="search-field">
              <SearchIcon width="16" height="16" />
              <input
                type="search"
                className="settings-filter"
                placeholder={search}
                aria-label={search}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === "Escape" && query) {
                    e.stopPropagation();
                    e.preventDefault();
                    setQuery("");
                  }
                  if ((e.key === "ArrowDown" || e.key === "Enter") && active) {
                    e.preventDefault();
                    setSection(active);
                    dialogRef.current
                      ?.querySelector<HTMLButtonElement>('[role="tab"][aria-selected=true]')
                      ?.focus({ preventScroll: true });
                  }
                }}
              />
            </div>
            <nav
              aria-label={t("settings.title")}
              role="tablist"
              aria-orientation="vertical"
            >
              {visible.map((item) => (
                <button
                  aria-controls={panelId}
                  aria-selected={active === item.id}
                  className="settings-sidebar__item"
                  key={item.id}
                  onClick={() => {
                    setSection(item.id);
                    setNotice("");
                  }}
                  onKeyDown={(event) => {
                    if (
                      event.nativeEvent.isComposing ||
                      !["ArrowUp", "ArrowDown"].includes(event.key)
                    )
                      return;
                    event.preventDefault();
                    const next =
                      visible[
                        (visible.indexOf(item) +
                          (event.key === "ArrowDown" ? 1 : -1) +
                          visible.length) %
                          visible.length
                      ]!;
                    setSection(next.id);
                    event.currentTarget.parentElement
                      ?.querySelectorAll("button")
                      .item(visible.indexOf(next))
                      ?.focus({ preventScroll: true });
                  }}
                  role="tab"
                  type="button"
                >
                  <svg
                    aria-hidden="true"
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d={item.path} />
                  </svg>
                  {item.label}
                </button>
              ))}
            </nav>
          </div>

          <div
            aria-label={sections.find((item) => item.id === active)?.label}
            className="settings-panel"
            key={active}
            id={panelId}
            role="tabpanel"
          >
            {!active && (
              <p role="status">{zh ? "没有匹配的设置" : "No matching settings"}</p>
            )}
            <h3>{sections.find((item) => item.id === active)?.label}</h3>

            {active === "shortcuts" ? <ShortcutSettings /> : null}

            {active === "general" ? (
              <div className="settings-group">
                <div className="settings-field">
                  <span className="settings-field__copy">
                    <strong>{t("settings.language")}</strong>
                  </span>
                  <ChoiceMenu
                    label={t("settings.language")}
                    title={t("settings.languageDescription")}
                    onChange={(next) => setLocale(next as AppLocale)}
                    value={settings.locale}
                    options={[
                      { value: "zh-CN", label: t("settings.languageChinese") },
                      { value: "en-US", label: t("settings.languageEnglish") },
                    ]}
                  />
                </div>
                <div className="settings-field">
                  <span className="settings-field__copy">
                    <strong>{t("settings.startupBehavior")}</strong>
                    <small>{t("settings.startupBehaviorDescription")}</small>
                  </span>
                  <ChoiceMenu
                    label={t("settings.startupBehavior")}
                    onChange={(next) =>
                      updateSettings({
                        startupBehavior: next as StartupBehavior,
                      })
                    }
                    value={settings.startupBehavior}
                    options={[
                      { value: "restore", label: t("settings.startupRestore") },
                      { value: "empty", label: t("settings.startupEmpty") },
                    ]}
                  />
                </div>
                <SwitchRow
                  checked={settings.showFavorites}
                  description={t("settings.showFavoritesDescription")}
                  label={t("settings.showFavorites")}
                  onChange={(showFavorites) => updateSettings({ showFavorites })}
                />
              </div>
            ) : null}
            {active === "history" && (
              <div className="settings-group">
                {" "}
                <label className="settings-field">
                  <span className="settings-field__copy">
                    <strong>{t("settings.searchHistoryLimit")}</strong>
                    <small>{t("settings.searchHistoryLimitDescription")}</small>
                  </span>
                  <span className="settings-number">
                    <HistoryLimitInput
                      applyLimit={(limit) => prepareReset("limit", limit)}
                    />
                    <span>{t("settings.searchHistoryItems")}</span>
                  </span>
                </label>
              </div>
            )}

            {active === "about" && (
              <div className="settings-group">
                {" "}
                <SwitchRow
                  checked={settings.checkUpdatesOnStartup}
                  showDescription
                  description={t("settings.checkUpdatesOnStartupDescription")}
                  label={t("settings.checkUpdatesOnStartup")}
                  onChange={(checkUpdatesOnStartup) =>
                    updateSettings({ checkUpdatesOnStartup })
                  }
                />
                {onAbout && (
                  <button type="button" className="settings-reset-button" onClick={onAbout}>
                    {t("about.title")}…
                  </button>
                )}
              </div>
            )}

            {active === "images" && (
              <div className="settings-group">
                <button
                  type="button"
                  className="settings-reset-button"
                  disabled={!onImages}
                  onClick={onImages}
                >
                  {t("workspaceImages.title")}…
                </button>
                <p>{workspaceName ?? (zh ? "请先打开工作区" : "Open a workspace first")}</p>
              </div>
            )}

            {active === "save" && (
              <div className="settings-group">
                {" "}
                <div className="settings-field">
                  <span className="settings-field__copy">
                    <strong>{t("settings.autoSaveMode")}</strong>
                    <small>{t("settings.autoSaveModeDescription")}</small>
                  </span>
                  <ChoiceMenu
                    label={t("settings.autoSaveMode")}
                    onChange={(next) =>
                      updateSettings({
                        autoSaveMode: next as AutoSaveMode,
                      })
                    }
                    value={settings.autoSaveMode}
                    options={[
                      { value: "manual", label: t("settings.autoSaveManual") },
                      { value: "afterDelay", label: t("settings.autoSaveAfterDelay") },
                    ]}
                  />
                </div>
                <label className="settings-field">
                  <span className="settings-field__copy">
                    <strong>{t("settings.autoSaveDelay")}</strong>
                    <small>{t("settings.autoSaveDelayDescription")}</small>
                  </span>
                  <span className="settings-number">
                    <input
                      aria-label={t("settings.autoSaveDelay")}
                      disabled={settings.autoSaveMode !== "afterDelay"}
                      max={AUTO_SAVE_DELAY_MAX_SECONDS}
                      min={AUTO_SAVE_DELAY_MIN_SECONDS}
                      onChange={(event) =>
                        updateSettings({
                          autoSaveDelaySeconds: Number(event.currentTarget.value),
                        })
                      }
                      step="1"
                      type="number"
                      value={settings.autoSaveDelaySeconds}
                    />
                    <span>{t("settings.seconds")}</span>
                  </span>
                </label>
              </div>
            )}

            {active === "editor" ? (
              <div className="settings-group">
                <label className="settings-field settings-field--slider">
                  <span className="settings-field__copy">
                    <strong>{t("settings.fontSize")}</strong>
                  </span>
                  <TypographySlider field="editorFontSize" />
                </label>
                <SwitchRow
                  checked={settings.showCodeLineNumbers}
                  description={t("settings.lineNumbersDescription")}
                  label={t("settings.lineNumbers")}
                  onChange={(showCodeLineNumbers) =>
                    updateSettings({ showCodeLineNumbers })
                  }
                />
                <SwitchRow
                  checked={settings.codeWrap}
                  description={t("settings.codeWrapDescription")}
                  label={t("settings.codeWrap")}
                  onChange={(codeWrap) => updateSettings({ codeWrap })}
                />
                <SwitchRow
                  checked={settings.showTypingHints}
                  description={t("settings.typingHintsDescription")}
                  label={t("settings.typingHints")}
                  onChange={(showTypingHints) => updateSettings({ showTypingHints })}
                />
                <div className="settings-field">
                  <span>{t("context.pastePlain")}</span>
                  <kbd>{formatShortcut("Mod+Shift+V")}</kbd>
                </div>
                <div className="settings-field">
                  <span>{t("context.pasteMarkdown")}</span>
                  <kbd>{formatShortcut("Mod+Alt+V")}</kbd>
                </div>
              </div>
            ) : null}

            {active === "appearance" && (
              <>
                <AppearanceSettings themeOnly />
                <div className="appearance-layout">
                  <div className="settings-field">
                    <span className="settings-field__copy">
                      <strong>{zh ? "大纲显示到" : "Outline depth"}</strong>
                      <small>
                        {zh
                          ? "搜索标题仍会查找所有层级"
                          : "Search includes all heading levels"}
                      </small>
                    </span>
                    <ChoiceMenu
                      label={zh ? "大纲显示到" : "Outline depth"}
                      value={String(settings.outlineDepth)}
                      options={[1, 2, 3, 4, 5, 6].map((n) => ({
                        value: String(n),
                        label: n === 6 ? (zh ? "H6 · 全部" : "H6 · All") : "H" + n,
                      }))}
                      onChange={(value) => updateSettings({ outlineDepth: Number(value) })}
                    />
                  </div>
                  <div className="settings-field">
                    <span className="settings-field__copy">
                      <strong>{zh ? "流程图样式" : "Flowchart style"}</strong>
                      <small>
                        {zh
                          ? "保留 Mermaid 中自定义的样式"
                          : "Keeps styles specified in Mermaid"}
                      </small>
                    </span>
                    <ChoiceMenu
                      label={zh ? "流程图样式" : "Flowchart style"}
                      value={settings.diagramStyle}
                      options={[
                        { value: "engineering", label: zh ? "简洁工程" : "Clean" },
                        { value: "sketch", label: zh ? "纸上手绘" : "Sketch" },
                      ]}
                      onChange={(value) =>
                        updateSettings({
                          diagramStyle: value === "sketch" ? "sketch" : "engineering",
                        })
                      }
                    />
                  </div>
                </div>
                <div className="notebook-options">
                  <SwitchRow
                    checked={settings.showNotebookCovers}
                    showDescription
                    description={
                      zh
                        ? "在文件侧栏展示最近打开的三篇 Markdown 笔记"
                        : "Show the three most recent Markdown notes in Files"
                    }
                    label={zh ? "笔记本封面" : "Notebook covers"}
                    onChange={(showNotebookCovers) =>
                      updateSettings({ showNotebookCovers })
                    }
                  />
                  <CoverChoices />
                </div>
              </>
            )}
            {active === "reading" && <AppearanceSettings />}
          </div>
        </div>

        <footer className="settings-dialog__footer settings-actions">
          {request ? (
            <div
              role="alertdialog"
              aria-labelledby={panelId + "-reset"}
              aria-describedby={panelId + "-effect"}
              className="reset-review"
            >
              <div>
                <strong id={panelId + "-reset"}>
                  {request.kind === "all"
                    ? zh
                      ? "恢复全部设置？"
                      : "Reset all settings?"
                    : request.kind === "limit"
                      ? zh
                        ? "缩短搜索历史？"
                        : "Reduce history?"
                      : zh
                        ? "恢复本页设置？"
                        : "Reset this section?"}
                </strong>
                <p id={panelId + "-effect"}>
                  {request.removed
                    ? zh
                      ? `将保留最近 ${request.patch.searchHistoryLimit} 条，删除 ${request.removed} 条较早的记录。此操作无法撤销。`
                      : `Keep ${request.patch.searchHistoryLimit} entries and delete ${request.removed} older searches. This cannot be undone.`
                    : request.kind === "all"
                      ? zh
                        ? "将恢复语言、主题、排版和快捷键，改为手动保存，并开启启动检查更新。保留笔记和已有搜索记录。"
                        : "Reset language, appearance, shortcuts and startup preferences. Use manual save and check for updates at startup. Keep notes and existing searches."
                      : zh
                        ? `只恢复「${sections.find((item) => item.id === active)?.label}」的默认值。`
                        : `Restore defaults for ${sections.find((item) => item.id === active)?.label} only.`}
                </p>
              </div>
              <button ref={cancelRef} type="button" onClick={() => setRequest(null)}>
                {zh ? "取消" : "Cancel"}
              </button>
              <button
                type="button"
                className="settings-confirm"
                onClick={() => {
                  updateSettings(request.patch);
                  setRequest(null);
                  setNotice(zh ? "已应用设置" : "Settings applied");
                }}
              >
                {request.removed
                  ? zh
                    ? "确认删除"
                    : "Delete entries"
                  : zh
                    ? "确认恢复"
                    : "Confirm reset"}
              </button>
            </div>
          ) : (
            <>
              <span role="status">{notice}</span>
              {active && pageKeys[active].length > 0 && (
                <button
                  type="button"
                  className="settings-reset-button"
                  onClick={() => prepareReset("page")}
                >
                  {zh ? "恢复本页设置" : "Reset this section"}
                </button>
              )}
              <button
                ref={resetRef}
                className="settings-reset-button settings-reset-all"
                title={t("settings.resetDescription")}
                onClick={() => prepareReset("all")}
                type="button"
              >
                {t("common.reset")}
              </button>
            </>
          )}
        </footer>
      </section>
    </div>
  );
}
