import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ExportMenu } from "../../features/export/ExportMenu";
import { exportOptions } from "../../features/export/exportOptions";
import { MenuBranch } from "../../features/context-menu/MenuBranch";
import { formatShortcut, getPlatform } from "../../features/shortcuts/shortcuts";
import { useI18n } from "../i18n";
import { CloseIcon, MenuIcon, SearchIcon } from "./icons";

export type MenuAction = {
  label: string;
  icon?: ReactNode;
  keywords?: string;
  shortcut?: string;
  hint?: string;
  disabled?: boolean;
  qualified?: boolean;
  path?: string;
  run: () => void;
};
type Action = MenuAction;
type Branch = {
  label: string;
  icon: ReactNode;
  detail?: string;
  items: Action[];
  disabled?: boolean;
};
type Entry =
  | false
  | undefined
  | Action
  | Branch
  | { save: [Action, Action] }
  | { export: Parameters<typeof ExportMenu>[0] }
  | null;
type Match = Action & { group?: string };

function matches(entries: Entry[], query: string) {
  const terms = query.toLowerCase().split(/\s+/u);
  const result: Match[] = [];
  function check(item: Action, branch?: Branch) {
    const text = [(branch?.label ?? "") + item.label, item.hint, item.keywords]
      .join(" ")
      .toLowerCase();
    if (terms.every((term) => text.includes(term))) {
      result.push({
        ...item,
        group: branch?.label,
        icon: item.icon ?? branch?.icon,
        disabled: branch?.disabled || item.disabled,
      });
    }
  }
  for (const entry of entries) {
    if (!entry) continue;
    if ("export" in entry) {
      const { locale, pdfAvailable, disabled, onSelect } = entry.export;
      const branch = {
        label: locale === "zh-CN" ? "导出" : "Export",
        disabled,
        icon: <MenuIcon name="export" />,
        items: exportOptions(locale, pdfAvailable, onSelect),
      };
      branch.items.forEach((item) => check(item, branch));
    } else if ("items" in entry) entry.items.forEach((item) => check(item, entry));
    else if ("save" in entry) entry.save.forEach((item) => check(item));
    else check(entry);
  }
  return result;
}

export function MoreActions({
  entries,
  searchOnly = [],
  onChoose,
}: {
  entries: Entry[];
  searchOnly?: MenuAction[];
  onChoose: () => void;
}) {
  const { t, locale } = useI18n();
  const zh = locale === "zh-CN";
  const [query, setQuery] = useState("");
  const [selection, setSelection] = useState(0);
  const pointerSelection = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const filtering = !!query.trim();
  const term = query.trim();
  const options = filtering ? matches(entries, term) : [];
  // Keep the ordinary Save command distinct from settings such as auto save.
  if (filtering && !/^(保存|save)$/iu.test(term))
    options.push(...matches(searchOnly, term));
  const enabled = options.filter((option) => !option.disabled);
  const current = enabled[selection] ?? enabled[0];
  const index = current ? options.indexOf(current) : -1;

  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true });
  }, []);
  useLayoutEffect(() => {
    const panel = list.current;
    if (!panel || pointerSelection.current) return;
    if (!filtering || !selection) panel.scrollTop = 0;
    const row = panel.children[index] as HTMLElement | undefined;
    if (!row) return;
    const bounds = panel.getBoundingClientRect();
    const item = row.getBoundingClientRect();
    if (item.top < bounds.top) panel.scrollTop += item.top - bounds.top;
    if (item.bottom > bounds.bottom) panel.scrollTop += item.bottom - bounds.bottom;
  }, [index, selection, filtering, query]);

  function choose(item: Action) {
    if (item.disabled) return;
    onChoose();
    item.run();
  }
  function change(value: string) {
    pointerSelection.current = false;
    setQuery(value);
    setSelection(0);
  }
  function clear() {
    change("");
    input.current?.focus({ preventScroll: true });
  }
  function command(item: Action, nested = false) {
    return (
      <button
        key={item.label}
        type="button"
        className={item.path ? "workspace-cleanup" : undefined}
        data-qualified={item.qualified || undefined}
        role="menuitem"
        disabled={item.disabled}
        onClick={() => choose(item)}
      >
        {!nested && item.icon}
        <span>{item.label}</span>
        {item.hint && <small aria-description={item.path}>{item.hint}</small>}
        {item.shortcut && <kbd>{formatShortcut(item.shortcut)}</kbd>}
      </button>
    );
  }
  function render(entry: Entry, position: number) {
    if (entry === null) return <hr key={position} role="separator" />;
    if (!entry) return null;
    if ("export" in entry) return <ExportMenu key="export" {...entry.export} />;
    if ("items" in entry)
      return (
        <MenuBranch
          key={entry.label}
          label={entry.label}
          icon={entry.icon}
          detail={entry.detail}
          disabled={entry.disabled}
        >
          {entry.items.map((item) => command(item, true))}
        </MenuBranch>
      );
    if ("save" in entry)
      return (
        <div
          key="save"
          className="more-actions-menu__save"
          role="group"
          aria-label={t("menu.save")}
          onKeyDown={(event) => {
            if (
              event.nativeEvent.isComposing ||
              event.keyCode === 229 ||
              event.metaKey ||
              event.ctrlKey ||
              event.altKey ||
              event.shiftKey ||
              getPlatform() !== "mac"
            )
              return;
            if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
              event.preventDefault();
              event.stopPropagation();
              const buttons = event.currentTarget.querySelectorAll("button");
              buttons[event.key === "ArrowRight" ? 1 : 0]?.focus({ preventScroll: true });
            }
          }}
        >
          {entry.save.map((item) => command(item))}
        </div>
      );

    return command(entry);
  }
  const prompt = zh ? "搜索操作" : "Search actions";
  return (
    <div
      className="more-actions-panel"
      onKeyDown={(event) => {
        if (
          event.target !== input.current &&
          event.key === "/" &&
          !event.altKey &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.nativeEvent.isComposing &&
          event.keyCode !== 229
        ) {
          event.preventDefault();
          input.current?.focus({ preventScroll: true });
        }
      }}
    >
      <div className="more-filter">
        <SearchIcon width={16} height={16} />
        <input
          ref={input}
          aria-label={prompt}
          placeholder={prompt}
          role="combobox"
          aria-expanded={filtering}
          aria-controls={filtering ? id : undefined}
          aria-autocomplete="list"
          aria-activedescendant={index >= 0 ? id + "-" + index : undefined}
          value={query}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.nativeEvent.isComposing ||
              e.keyCode === 229 ||
              e.ctrlKey ||
              e.metaKey ||
              e.altKey
            )
              return;
            if (e.key === "Escape" && query) {
              e.preventDefault();
              e.stopPropagation();
              clear();
              return;
            }
            if (e.key === "Home" || e.key === "End") e.stopPropagation();
            if (!filtering) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              e.stopPropagation();
              pointerSelection.current = false;
              if (current)
                setSelection(
                  (enabled.indexOf(current) +
                    (e.key === "ArrowDown" ? 1 : -1) +
                    enabled.length) %
                    enabled.length,
                );
            } else if (e.key === "Enter") {
              e.preventDefault();
              e.stopPropagation();
              if (!e.repeat && current) choose(current);
            }
          }}
        />
        {query && (
          <button
            type="button"
            aria-label={zh ? "清空操作搜索" : "Clear action search"}
            tabIndex={-1}
            onMouseDown={(e) => e.preventDefault()}
            onClick={clear}
          >
            <CloseIcon width={14} height={14} />
          </button>
        )}
      </div>
      {filtering ? (
        <div
          ref={list}
          className="more-actions-menu more-results"
          role="listbox"
          id={id}
          aria-label={prompt}
        >
          {options.map((item, i) => (
            <button
              key={item.label}
              type="button"
              role="option"
              tabIndex={-1}
              id={id + "-" + i}
              aria-selected={i === index}
              disabled={item.disabled}
              aria-disabled={item.disabled}
              onPointerMove={(e) => {
                if (
                  e.pointerType === "mouse" &&
                  !item.disabled &&
                  i !== index &&
                  (e.movementX || e.movementY)
                ) {
                  pointerSelection.current = true;
                  setSelection(enabled.indexOf(item));
                }
              }}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(item)}
            >
              {item.icon}
              <span>
                {item.label}
                {item.hint && <small aria-description={item.path}>{item.hint}</small>}
              </span>
              {item.shortcut && <kbd>{formatShortcut(item.shortcut)}</kbd>}
              {item.group && !item.shortcut && !item.hint && (
                <small className="more-results__group">{item.group}</small>
              )}
            </button>
          ))}
          {!options.length && (
            <div role="status">{zh ? "未找到相关操作" : "No matching actions"}</div>
          )}
        </div>
      ) : (
        <div
          className="more-actions-menu"
          ref={list}
          aria-label={t("toolbar.moreActions")}
          role="menu"
        >
          {entries.map(render)}
        </div>
      )}
    </div>
  );
}
