import { parentCaptions } from "../workspace/quickCandidates";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent,
} from "react";
import { createPortal } from "react-dom";

import { CloseIcon, PlusIcon, QuickOpenIcon } from "../../app/shell/icons";
import { ambiguousNoteNames } from "../workspace/workspaceFileName";
import { NoteName } from "../workspace/NoteName";
import type { TabCloseScope } from "./tabClosing";
import "./EditorGroupTabs.css";

export const TAB_DRAG_MIME = "application/x-notespace-tab";

export interface EditorGroupTabsProps {
  readonly groupId: string;
  readonly tabs: readonly {
    readonly id: string;
    readonly path: string;
    readonly dirty: boolean;
    readonly preview: boolean;
    readonly lockAction?: MenuAction;
    readonly locked?: boolean;
    readonly externalWarning?: string;
  }[];
  readonly activeTabId: string | null;
  readonly focused: boolean;
  readonly destinations: readonly { readonly id: string; readonly label: string }[];
  readonly draggedTabId: string | null;
  readonly onDragTabChange: (id: string | null) => void;
  readonly onActivate: (tabId: string) => void;
  readonly onClose: (tabId: string) => void;
  readonly onCloseMultiple: (tabId: string, scope: TabCloseScope) => void;
  readonly onNew?: () => void;
  readonly onListTabs?: () => void;
  readonly listLabel?: string;
  readonly onSplitRight: (tabId: string) => void;
  readonly onMove: (tabId: string, targetGroupId: string, beforeTabId?: string) => void;
  readonly onKeepOpen: (tabId: string) => void;
  readonly fileActions: (path: string) => readonly MenuAction[];
  readonly labels: {
    readonly rail: string;
    readonly start: string;
    readonly newTab: string;
    readonly unsaved: string;
    readonly closeTab: (name: string) => string;
    readonly tabActions: string;
    readonly splitRight: string;
    readonly moveTo: (label: string) => string;
    readonly keepOpen: string;
    readonly previewHint: string;
    readonly close: string;
    readonly closeAll: string;
    readonly closeLeft: string;
    readonly closeRight: string;
  };
}

interface TabMenu {
  readonly tabId: string;
  readonly x: number;
  readonly y: number;
  readonly keyboard: boolean;
  readonly trigger: HTMLButtonElement;
}

interface MenuAction {
  readonly label: string;
  readonly disabled?: boolean;
  readonly run: () => void;
}

function TabContextMenu({
  menu,
  label,
  groups,
  onClose,
}: {
  readonly menu: TabMenu;
  readonly label: string;
  readonly groups: readonly (readonly MenuAction[])[];
  readonly onClose: () => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ x: menu.x, y: menu.y });

  useLayoutEffect(() => {
    const element = menuRef.current;
    if (!element) return;
    const bounds = element.getBoundingClientRect();
    setPosition({
      x: Math.max(8, Math.min(menu.x, window.innerWidth - bounds.width - 8)),
      y: Math.max(8, Math.min(menu.y, window.innerHeight - bounds.height - 8)),
    });
    if (menu.keyboard)
      element.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    else element.focus({ preventScroll: true });
  }, [menu]);

  useEffect(() => {
    const outside = (event: Event) => {
      if (!menuRef.current?.contains(event.target as Node)) onClose();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229 || event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
      if (menu.trigger.isConnected) menu.trigger.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("contextmenu", outside, true);
    document.addEventListener("scroll", outside, true);
    document.addEventListener("keydown", escape);
    window.addEventListener("blur", onClose);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("contextmenu", outside, true);
      document.removeEventListener("scroll", outside, true);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("blur", onClose);
      window.removeEventListener("resize", onClose);
    };
  }, [menu, onClose]);

  return createPortal(
    <div
      aria-label={label}
      className="editor-group-tab-menu"
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === "Tab") {
          onClose();
          return;
        }
        if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        const items = Array.from(
          event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
        );
        const current = items.indexOf(document.activeElement as HTMLButtonElement);
        const next =
          event.key === "Home"
            ? 0
            : event.key === "End"
              ? items.length - 1
              : event.key === "ArrowDown"
                ? (current + 1) % items.length
                : current <= 0
                  ? items.length - 1
                  : current - 1;
        items[next]?.focus();
      }}
      ref={menuRef}
      role="menu"
      style={{ left: position.x, top: position.y }}
      tabIndex={-1}
    >
      {groups
        .filter((group) => group.length > 0)
        .map((group, index) => (
          <div key={index} role="group">
            {index > 0 && (
              <div className="editor-group-tab-menu__separator" role="separator" />
            )}
            {group.map((action) => (
              <button
                disabled={action.disabled}
                key={action.label}
                onClick={() => {
                  onClose();
                  action.run();
                }}
                role="menuitem"
                tabIndex={-1}
                type="button"
              >
                {action.label}
              </button>
            ))}
          </div>
        ))}
    </div>,
    document.body,
  );
}

function fileName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

export function EditorGroupTabs({
  groupId,
  tabs,
  activeTabId,
  focused,
  destinations,
  draggedTabId,
  onDragTabChange,
  onActivate,
  onClose,
  onCloseMultiple,
  onNew,
  onListTabs,
  listLabel,
  onSplitRight,
  onMove,
  onKeepOpen,
  fileActions,
  labels,
}: EditorGroupTabsProps) {
  const [menu, setMenu] = useState<TabMenu | null>(null);
  const [dropTarget, setDropTarget] = useState<
    { tabId: string; side: "before" | "after" } | "append" | null
  >(null);
  const [lastDraggedTabId, setLastDraggedTabId] = useState(draggedTabId);
  const activeItemRef = useRef<HTMLDivElement>(null);
  const activeIndex = tabs.findIndex((tab) => tab.id === activeTabId);
  const views = new Map<string, number>();
  const viewNumber = new Map<string, number>();
  const byName = new Map<string, Set<string>>();
  for (const { id, path } of tabs) {
    const count = (views.get(path) ?? 0) + 1;
    views.set(path, count);
    viewNumber.set(id, count);
    const name = fileName(path);
    const paths = byName.get(name) ?? new Set<string>();
    paths.add(path);
    byName.set(name, paths);
  }
  const captions = parentCaptions(
    [...byName].flatMap(([name, paths]) =>
      paths.size > 1 ? [...paths].map((path) => ({ name, path })) : [],
    ),
  );
  const names = [...byName.keys()];
  const ambiguous = ambiguousNoteNames(names);
  const sharedPrefixes = ambiguousNoteNames(names.map((name) => name.slice(0, 6)));
  const menuTab = menu ? tabs.find((tab) => tab.id === menu.tabId) : undefined;
  const ownsDrag = tabs.some((tab) => tab.id === draggedTabId);

  if (menu && !menuTab) setMenu(null);
  if (lastDraggedTabId !== draggedTabId) {
    setLastDraggedTabId(draggedTabId);
    setDropTarget(null);
  }

  useLayoutEffect(() => {
    const item = activeItemRef.current;
    const list = item?.parentElement;
    if (!item || !list) return;

    // Only reveal the tab inside this group. Never move the document or outer panes.
    const reveal = () => {
      if (list.scrollWidth <= list.clientWidth) return;
      const bounds = list.getBoundingClientRect();
      const tab = item.getBoundingClientRect();
      if (tab.left < bounds.left) list.scrollLeft += tab.left - bounds.left;
      else if (tab.right > bounds.right) list.scrollLeft += tab.right - bounds.right;
    };
    reveal();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(reveal);
    observer.observe(list);
    return () => observer.disconnect();
  }, [activeTabId, activeIndex, tabs.length]);

  useEffect(() => {
    if (!ownsDrag) return;
    const cancel = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDragTabChange(null);
    };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [ownsDrag, onDragTabChange]);

  const internalDrag = (event: DragEvent): boolean =>
    draggedTabId !== null &&
    Array.from(event.dataTransfer.types).includes(TAB_DRAG_MIME) &&
    !Array.from(event.dataTransfer.types).includes("Files");

  const finishDrop = (event: DragEvent, beforeTabId?: string) => {
    if (
      draggedTabId === null ||
      !internalDrag(event) ||
      event.dataTransfer.getData(TAB_DRAG_MIME) !== draggedTabId
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    onMove(draggedTabId, groupId, beforeTabId);
    setDropTarget(null);
    onDragTabChange(null);
  };

  const openMenu = (event: MouseEvent<HTMLElement>, tabId: string) => {
    event.preventDefault();
    event.stopPropagation();
    const trigger = event.currentTarget.querySelector<HTMLButtonElement>(".tab-rail__tab");
    if (!trigger) return;
    const keyboard = event.clientX === 0 && event.clientY === 0;
    const bounds = trigger.getBoundingClientRect();
    setMenu({
      tabId,
      trigger,
      keyboard,
      x: keyboard ? bounds.left + 12 : event.clientX,
      y: keyboard ? bounds.bottom : event.clientY,
    });
  };

  return (
    <nav
      aria-label={labels.rail}
      className={`tab-rail editor-group-tabs${focused ? " editor-group-tabs--focused" : ""}${draggedTabId && dropTarget === "append" ? " editor-group-tabs--drop-append" : ""}`}
      onDragLeave={(event) => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        )
          setDropTarget(null);
      }}
      onDragOver={(event) => {
        if (!internalDrag(event)) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = "move";
        setDropTarget("append");
      }}
      onDrop={(event) => finishDrop(event)}
    >
      <div className="tab-rail__list">
        {tabs.length === 0 && <span className="tab-rail__placeholder">{labels.start}</span>}
        {tabs.map((tab, index) => {
          const active = tab.id === activeTabId;
          const name = fileName(tab.path);
          const hint = captions.get(tab.path);
          const total = views.get(tab.path)!;
          const viewHint = total > 1 ? `${viewNumber.get(tab.id)}/${total}` : "";
          const description = [tab.path, viewHint, tab.preview && labels.previewHint]
            .filter(Boolean)
            .join("\n");
          const indicator =
            draggedTabId &&
            dropTarget &&
            dropTarget !== "append" &&
            dropTarget.tabId === tab.id
              ? ` tab-rail__item--drop-${dropTarget.side}`
              : "";
          const sideAt = (event: DragEvent<HTMLElement>) => {
            const bounds = event.currentTarget.getBoundingClientRect();
            return event.clientX < bounds.left + bounds.width / 2 ? "before" : "after";
          };
          return (
            <div
              className={`tab-rail__item${active ? " tab-rail__item--active" : ""}${tab.preview ? " tab-rail__item--preview" : ""}${draggedTabId === tab.id ? " tab-rail__item--dragging" : ""}${indicator}`}
              data-compact={
                (!active &&
                  !tab.preview &&
                  !tab.dirty &&
                  !tab.externalWarning &&
                  !tab.locked &&
                  !viewHint &&
                  !hint) ||
                undefined
              }
              draggable
              key={tab.id}
              ref={active ? activeItemRef : null}
              onContextMenu={(event) => openMenu(event, tab.id)}
              onDragEnd={() => {
                setDropTarget(null);
                onDragTabChange(null);
              }}
              onDragOver={(event) => {
                if (!internalDrag(event)) return;
                event.preventDefault();
                event.stopPropagation();
                event.dataTransfer.dropEffect = "move";
                setDropTarget({ tabId: tab.id, side: sideAt(event) });
              }}
              onDragStart={(event) => {
                event.dataTransfer.setData(TAB_DRAG_MIME, tab.id);
                event.dataTransfer.effectAllowed = "move";
                setMenu(null);
                onDragTabChange(tab.id);
              }}
              onDrop={(event) =>
                finishDrop(event, sideAt(event) === "before" ? tab.id : tabs[index + 1]?.id)
              }
              onMouseDown={(event) => {
                if (event.button === 2 || event.ctrlKey) event.preventDefault();
              }}
            >
              <button
                aria-current={active ? "page" : undefined}
                className="tab-rail__tab"
                onClick={(event) => {
                  if (event.button === 0 && !event.ctrlKey) onActivate(tab.id);
                }}
                onDoubleClick={(event) => {
                  if (event.button === 0 && !event.ctrlKey) onKeepOpen(tab.id);
                }}
                aria-description={tab.preview ? labels.previewHint : undefined}
                title={tab.path}
                type="button"
              >
                <QuickOpenIcon className="tab-rail__file" />
                <span
                  className="tab-rail__label"
                  aria-label={name}
                  title={tab.preview || viewHint ? description : undefined}
                >
                  {hint ? (
                    name
                  ) : (
                    <NoteName
                      name={name}
                      ambiguous={ambiguous}
                      keepTail={
                        sharedPrefixes.has(name.slice(0, 6).trim().toLowerCase()) ||
                        name.length >= 16
                      }
                    />
                  )}
                </span>
                {tab.locked && (
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 16 16"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    fill="none"
                    aria-label={tab.lockAction?.label}
                  >
                    <rect x="3" y="7" width="10" height="8" rx="2" />
                    <path d="M5 7V5a3 3 0 1 1 6 0v2" />
                  </svg>
                )}
                {hint && <span className="tab-rail__parent">{hint}</span>}
                {viewHint && <span className="tab-rail__view">{viewHint}</span>}
                {tab.externalWarning && (
                  <span
                    className="tab-rail__conflict"
                    role="img"
                    title={tab.externalWarning}
                    aria-label={tab.externalWarning}
                  >
                    !
                  </span>
                )}
                {tab.dirty && (
                  <span aria-label={labels.unsaved} className="tab-rail__dirty" />
                )}
              </button>
              {tab.preview && (
                <button
                  className="tab-rail__pin"
                  type="button"
                  aria-label={labels.keepOpen + " · " + name}
                  title={labels.keepOpen}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={(event) => {
                    if (event.button === 0 && !event.ctrlKey) onKeepOpen(tab.id);
                  }}
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 16 16"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path d="m9 1 6 6m-5-5L6 6 3 6l7 7v-3l4-4M6.5 9.5 2 14" />
                  </svg>
                </button>
              )}
              <button
                aria-label={labels.closeTab(name)}
                className="tab-rail__close"
                onClick={(event) => {
                  if (event.button === 0 && !event.ctrlKey) onClose(tab.id);
                }}
                type="button"
              >
                <CloseIcon width="15" height="15" />
              </button>
            </div>
          );
        })}
      </div>
      <button
        aria-label={labels.newTab}
        className="tab-rail__new"
        disabled={!onNew}
        onClick={(event) => {
          if (event.button === 0 && !event.ctrlKey) onNew?.();
        }}
        type="button"
      >
        <PlusIcon />
      </button>
      {onListTabs && (
        <button
          type="button"
          aria-label={listLabel}
          title={listLabel}
          className="tab-rail__new"
          onClick={onListTabs}
        >
          <svg
            width="16"
            height="16"
            aria-hidden="true"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <path d="m4 6 4 4 4-4" />
          </svg>
        </button>
      )}
      {menu && menuTab && (
        <TabContextMenu
          groups={[
            [
              ...(menuTab.preview
                ? [{ label: labels.keepOpen, run: () => onKeepOpen(menu.tabId) }]
                : []),
              ...(menuTab.lockAction ? [menuTab.lockAction] : []),
              { label: labels.splitRight, run: () => onSplitRight(menu.tabId) },
            ],
            destinations
              .filter((destination) => destination.id !== groupId)
              .map((destination) => ({
                label: labels.moveTo(destination.label),
                run: () => onMove(menu.tabId, destination.id),
              })),
            fileActions(menuTab.path),
            [
              { label: labels.close, run: () => onClose(menu.tabId) },
              {
                label: labels.closeLeft,
                disabled: tabs[0]?.id === menu.tabId,
                run: () => onCloseMultiple(menu.tabId, "left"),
              },
              {
                label: labels.closeRight,
                disabled: tabs.at(-1)?.id === menu.tabId,
                run: () => onCloseMultiple(menu.tabId, "right"),
              },
              { label: labels.closeAll, run: () => onCloseMultiple(menu.tabId, "all") },
            ],
          ]}
          label={labels.tabActions}
          menu={menu}
          onClose={() => setMenu(null)}
        />
      )}
    </nav>
  );
}
