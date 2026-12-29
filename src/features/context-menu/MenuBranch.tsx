import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRightIcon } from "../../app/shell/icons";
import { placeSubmenu } from "./menuPlacement";

const parentSelector = ".more-actions-menu, .workspace-tree__context-menu";
// Menus can live in separate portals. Only siblings share a flyout.
const openBranch = new WeakMap<HTMLElement, () => void>();

export function MenuBranch({
  label,
  detail,
  icon,
  menuLabel = label,
  children,
  disabled = false,
}: {
  label: string;
  detail?: string;
  icon?: ReactNode;
  menuLabel?: string;
  children: ReactNode;
  disabled?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const parentRef = useRef<HTMLButtonElement>(null);
  const submenuRef = useRef<HTMLDivElement>(null);
  const focusFirstRef = useRef(false);
  const hoverTimer = useRef<number | undefined>(undefined);
  const openedByHover = useRef(false);
  const cancelHover = () => {
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = undefined;
  };
  useLayoutEffect(() => cancelHover, [disabled]);
  if (disabled && expanded) setExpanded(false);
  useLayoutEffect(() => {
    if (!expanded) return;
    const trigger = parentRef.current;
    const sub = submenuRef.current;
    const menu = trigger?.closest<HTMLElement>(parentSelector);
    if (!sub || !trigger) return;
    const dismiss = () => {
      cancelHover();
      setExpanded(false);
    };
    if (menu) {
      openBranch.get(menu)?.();
      openBranch.set(menu, dismiss);
    }
    const position = () => {
      if (!menu) return;
      const bounds = menu.getBoundingClientRect();
      const row = trigger.getBoundingClientRect();
      if (bounds.height && (row.bottom <= bounds.top || row.top >= bounds.bottom)) {
        if (sub.contains(document.activeElement)) trigger.focus({ preventScroll: true });
        setExpanded(false);
        return;
      }
      placeSubmenu(sub, bounds, row);
    };
    position();
    if (focusFirstRef.current) {
      focusFirstRef.current = false;
      sub
        .querySelector<HTMLButtonElement>("button:enabled")
        ?.focus({ preventScroll: true });
    }
    const collapse = (event: Event) => {
      if (!trigger.parentElement?.contains(event.target as Node)) dismiss();
    };
    menu?.addEventListener("focusin", collapse);
    menu?.addEventListener("pointerdown", collapse);
    menu?.addEventListener("scroll", position);
    window.addEventListener("resize", position);
    return () => {
      if (menu && openBranch.get(menu) === dismiss) openBranch.delete(menu);
      menu?.removeEventListener("focusin", collapse);
      menu?.removeEventListener("pointerdown", collapse);
      menu?.removeEventListener("scroll", position);
      window.removeEventListener("resize", position);
    };
  }, [expanded]);
  return (
    <div
      className="menu-branch"
      onPointerEnter={(event) => {
        cancelHover();
        if (disabled || expanded || event.pointerType === "touch" || event.buttons) return;
        // Allow a diagonal crossing over a neighbouring row when switching panels.
        const menu = event.currentTarget.closest<HTMLElement>(parentSelector);
        hoverTimer.current = window.setTimeout(
          () => {
            openedByHover.current = true;
            focusFirstRef.current = false;
            setExpanded(true);
          },
          menu && openBranch.has(menu) ? 210 : 140,
        );
      }}
      onPointerLeave={(event) => {
        cancelHover();
        if (!expanded || event.pointerType === "touch") return;
        // Keep the branch alive while crossing to a left- or right-facing panel.
        hoverTimer.current = window.setTimeout(() => {
          if (!submenuRef.current?.contains(document.activeElement)) setExpanded(false);
        }, 220);
      }}
      onPointerDown={cancelHover}
      onKeyDownCapture={cancelHover}
    >
      <button
        ref={parentRef}
        role="menuitem"
        aria-description={detail}
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-controls={expanded ? id : undefined}
        aria-expanded={expanded}
        onClick={(event) => {
          cancelHover();
          const keepOpen = expanded && openedByHover.current && event.detail > 0;
          openedByHover.current = false;
          focusFirstRef.current =
            !expanded && event.detail === 0 && !!parentRef.current?.closest(parentSelector);
          setExpanded(!expanded || keepOpen);
        }}
        onKeyDown={(event) => {
          if (disabled || event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (
            event.key === "ArrowRight" ||
            (event.key === "ArrowLeft" &&
              !expanded &&
              event.currentTarget.closest(".more-actions-menu")) ||
            (event.key === "ArrowDown" && !event.currentTarget.closest(parentSelector))
          ) {
            event.preventDefault();
            event.stopPropagation();
            openedByHover.current = false;
            if (expanded)
              submenuRef.current
                ?.querySelector<HTMLButtonElement>("button:enabled")
                ?.focus({ preventScroll: true });
            else {
              focusFirstRef.current = true;
              setExpanded(true);
            }
          } else if (expanded && event.key === "ArrowLeft") {
            event.preventDefault();
            setExpanded(false);
          }
        }}
      >
        {icon}
        <span>{label}</span>
        {detail && (
          <small aria-hidden="true" className="menu-branch__detail">
            {detail}
          </small>
        )}
        <ArrowRightIcon className="menu-branch__arrow" />
      </button>
      {expanded && (
        <div
          id={id}
          ref={submenuRef}
          className="menu-branch__items"
          role="menu"
          aria-label={menuLabel}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === "Escape" || event.key === "ArrowLeft") {
              event.preventDefault();
              event.stopPropagation();
              setExpanded(false);
              parentRef.current?.focus({ preventScroll: true });
              return;
            }
            if (!["Home", "End", "ArrowUp", "ArrowDown"].includes(event.key)) return;
            event.preventDefault();
            event.stopPropagation();
            const buttons = Array.from(
              event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled"),
            );
            const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
            const next =
              event.key === "Home"
                ? 0
                : event.key === "End"
                  ? buttons.length - 1
                  : (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) %
                    buttons.length;
            buttons[next]?.focus();
          }}
        >
          {children}
        </div>
      )}
    </div>
  );
}
