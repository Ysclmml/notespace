import { restoreDialogFocus } from "../../app/shell/dialogFocus";
import { SearchIcon, CloseIcon } from "../../app/shell/icons";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useAppSettings } from "../../app/settings";
import { FORMATTING_ACTIONS, formatShortcut } from "../shortcuts/shortcuts";
import { getFormattingActionLabel } from "../shortcuts/labels";
import { helpSections } from "./helpContent";
import { tableShortcuts } from "./tableShortcuts";
import "./HelpDialog.css";

export function HelpDialog({
  onClose,
  initialTopic = "start",
}: {
  readonly onClose: () => void;
  readonly initialTopic?: "start" | "shortcuts";
}) {
  const { settings } = useAppSettings();
  const zh = settings.locale === "zh-CN";
  const sections = helpSections(settings.locale);
  const [query, setQuery] = useState("");
  const term = query.trim().toLocaleLowerCase();
  const matches = term
    ? sections.flatMap((topic) =>
        topic.items
          .filter((item) =>
            [topic.title, item.title, item.text].some((s) =>
              s.toLocaleLowerCase().includes(term),
            ),
          )
          .map((item) => ({ ...item, topic: topic.title })),
      )
    : [];
  const [selected, setSelected] = useState<string>(initialTopic);
  const panelRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useLayoutEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const previous =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelRef.current
      ?.querySelector<HTMLButtonElement>("button")
      ?.focus({ preventScroll: true });
    const keyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.target instanceof HTMLInputElement && event.target.value) {
          setQuery("");
          if (contentRef.current) contentRef.current.scrollTop = 0;
        } else closeRef.current();
      }
      if (event.key !== "Tab") return;
      const fields = panelRef.current?.querySelectorAll<HTMLElement>(
        "button, input, [tabindex='0']",
      );
      const first = fields?.[0],
        last = fields?.[fields.length - 1];
      if (!first || !last) return;
      if (
        !panelRef.current?.contains(document.activeElement) ||
        document.activeElement === (event.shiftKey ? first : last)
      ) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    window.addEventListener("keydown", keyDown, true);
    return () => {
      window.removeEventListener("keydown", keyDown, true);
      restoreDialogFocus(previous);
    };
  }, []);
  const section = sections.find((item) => item.id === selected);
  return (
    <div
      className="help-dialog-layer"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={panelRef}
        className="dialog-surface help-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={zh ? "使用帮助" : "User guide"}
      >
        <header className="help-dialog__header">
          <div>
            <h2>{zh ? "使用帮助" : "User guide"}</h2>
            <p>
              {zh ? "NoteSpace · 本地写作与阅读" : "NoteSpace · Local writing and reading"}
            </p>
          </div>
          <button
            className="dialog-close"
            type="button"
            onClick={onClose}
            aria-label={zh ? "关闭使用帮助" : "Close user guide"}
          >
            <CloseIcon />
          </button>
        </header>
        <div className="help-dialog__layout">
          <nav aria-label={zh ? "帮助主题" : "Help topics"}>
            <div className="search-field">
              <SearchIcon width="16" height="16" />
              <input
                type="search"
                aria-label={zh ? "搜索帮助" : "Search guide"}
                placeholder={zh ? "搜索帮助" : "Search guide"}
                value={query}
                onChange={(e) => {
                  setQuery(e.currentTarget.value);
                  if (contentRef.current) contentRef.current.scrollTop = 0;
                }}
              />
            </div>
            {[
              ...sections.map(({ id, title }) => ({ id, title })),
              { id: "shortcuts", title: zh ? "快捷键速查" : "Shortcut reference" },
            ].map((item) => (
              <button
                type="button"
                key={item.id}
                aria-current={!term && selected === item.id ? "page" : undefined}
                onClick={() => {
                  setQuery("");
                  setSelected(item.id);
                  if (contentRef.current) contentRef.current.scrollTop = 0;
                }}
              >
                {item.title}
              </button>
            ))}
          </nav>
          <div className="help-dialog__content" ref={contentRef} tabIndex={0}>
            {term ? (
              <>
                <h3 aria-live="polite">
                  {zh ? "搜索结果" : "Results"} · {matches.length}
                </h3>
                {!matches.length && (
                  <p>{zh ? "没有匹配的帮助条目" : "No matching topics"}</p>
                )}
                {matches.map((item) => (
                  <section key={item.topic + item.title}>
                    <h4>
                      {item.topic} · {item.title}
                    </h4>
                    <p>{item.text}</p>
                  </section>
                ))}
              </>
            ) : section ? (
              <>
                <h3>{section.title}</h3>
                <p className="help-dialog__intro">{section.intro}</p>
                {section.items.map((item) => (
                  <section key={item.title}>
                    <h4>{item.title}</h4>
                    <p>{item.text}</p>
                  </section>
                ))}
              </>
            ) : (
              <>
                <h3>{zh ? "快捷键速查" : "Shortcut reference"}</h3>
                <p className="help-dialog__intro">
                  {zh
                    ? "Mac 使用 Cmd（⌘），Windows / Linux 使用 Ctrl。格式键显示你当前的配置，可在设置 → 快捷键中修改或恢复。"
                    : "Mac uses Cmd (⌘); Windows / Linux use Ctrl. Formatting keys show your current settings and can be customized or reset in Settings → Shortcuts."}
                </p>
                <dl className="help-dialog__shortcuts">
                  {[
                    [zh ? "快速打开文件" : "Quick open", "Mod+K"],
                    [zh ? "全文搜索" : "Search contents", "Mod+Shift+F"],
                    [zh ? "当前页查找 / 替换" : "Find / replace in page", "Mod+F"],
                    [zh ? "保存" : "Save", "Mod+S"],
                    [zh ? "可视 / 源码" : "Visual / source", "Mod+/"],
                    [zh ? "专注模式" : "Focus mode", "Mod+Shift+Enter"],
                  ].map(([label, binding]) => (
                    <div key={binding}>
                      <dt>{label}</dt>
                      <dd>
                        <kbd>{formatShortcut(binding ?? null)}</kbd>
                      </dd>
                    </div>
                  ))}
                </dl>
                <h4>
                  {zh ? "表格预览 · 聚焦表头后" : "Table preview · With a header focused"}
                </h4>
                <dl className="help-dialog__shortcuts">
                  {tableShortcuts(zh).map(([action, keys]) => (
                    <div key={action}>
                      <dt>{action}</dt>
                      <dd>
                        {keys.map((key) => (
                          <kbd key={key}>{key}</kbd>
                        ))}
                      </dd>
                    </div>
                  ))}
                </dl>
                <h4>{zh ? "正文格式" : "Formatting"}</h4>
                <dl className="help-dialog__shortcuts">
                  {FORMATTING_ACTIONS.map((action) => (
                    <div key={action}>
                      <dt>{getFormattingActionLabel(action, settings.locale)}</dt>
                      <dd>
                        <kbd>
                          {formatShortcut(settings.shortcuts[action]) ||
                            (zh ? "未设置" : "Not set")}
                        </kbd>
                      </dd>
                    </div>
                  ))}
                </dl>
                <p>
                  {zh
                    ? "标题快捷键作用于所在或选中的段落，不是 Word 字号；普通代码文件和对话框输入框不会触发 Markdown 格式。"
                    : "Heading shortcuts format paragraphs, not font point sizes. Markdown formatting does not run in code files or dialog inputs."}
                </p>
              </>
            )}
          </div>
        </div>
        <footer>
          {zh ? "随应用提供，无需联网" : "Included with the app · Works offline"}
          <span>Esc {zh ? "关闭" : "to close"}</span>
        </footer>
      </section>
    </div>
  );
}
