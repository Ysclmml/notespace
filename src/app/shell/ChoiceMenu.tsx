import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import "./ChoiceMenu.css";

interface Choice {
  value: string;
  label: string;
  icon?: ReactNode;
  accessibleName?: string;
  disabled?: boolean;
}

// Keep options inside their dialog (including native <dialog> top layers).
// Only the list scrolls when the highlighted option changes.
export function ChoiceMenu({
  label,
  value,
  options,
  onChange,
  disabled,
  caption,
  triggerIcon,
  maxListHeight = 300,
  title,
  className,
}: {
  label: string;
  value: string;
  options: readonly Choice[];
  onChange: (value: string) => void;
  disabled?: boolean;
  caption?: string;
  triggerIcon?: ReactNode;
  maxListHeight?: number;
  title?: string;
  className?: string;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<number | null>(null);
  const current = options.findIndex((o) => o.value === value);
  const open =
    !disabled && active !== null && !!options[active] && !options[active]?.disabled;
  const close = () => setActive(null);
  const cancel = () => {
    close();
    trigger.current?.focus({ preventScroll: true });
  };
  const choose = (option: Choice) => {
    if (option.disabled) return;
    cancel();
    onChange(option.value);
  };
  function move(start: number, step: number) {
    for (let i = 0; i < options.length; i++) {
      const n = (start + i * step + options.length) % options.length;
      if (!options[n]?.disabled) {
        setActive(n);
        return;
      }
    }
  }

  useLayoutEffect(() => {
    const menu = list.current,
      button = trigger.current;
    if (!open || !button || !menu) return;
    const rect = button.getBoundingClientRect();
    const below = innerHeight - rect.bottom - 12,
      above = rect.top - 12;
    const right = button.closest(".sidebar")?.getBoundingClientRect().right || innerWidth;
    if (right < innerWidth) menu.style.maxWidth = right - 16 + "px";
    menu.style.minWidth = rect.width + "px";
    menu.style.setProperty("--trigger-width", rect.width + "px");
    const up = below < Math.min(maxListHeight, menu.scrollHeight + 2) && above > below;
    menu.style.maxHeight = Math.min(maxListHeight, up ? above : below) + "px";
    menu.style.left = Math.max(8, Math.min(rect.left, right - menu.offsetWidth - 8)) + "px";
    menu.style.top = (up ? rect.top - 5 - menu.offsetHeight : rect.bottom + 5) + "px";
  }, [open, options.length, maxListHeight]);

  useLayoutEffect(() => {
    if (!open || active === null) return;
    const menu = list.current!;
    const item = menu.children[active] as HTMLElement;
    item.focus({ preventScroll: true });
    const y = item.offsetTop;
    if (y < menu.scrollTop) menu.scrollTop = y;
    else if (y + item.offsetHeight > menu.scrollTop + menu.clientHeight)
      menu.scrollTop = y + item.offsetHeight - menu.clientHeight;
  }, [open, active]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (!(event.target instanceof Node) || !root.current?.contains(event.target)) close();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("mousedown", outside, true);
    document.addEventListener("scroll", outside, true);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("mousedown", outside, true);
      document.removeEventListener("scroll", outside, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  }, [open]);

  return (
    <div
      className={"choice-menu " + (className ?? "")}
      ref={root}
      onPointerDownCapture={(event) => {
        event.currentTarget.dataset.pointer = "";
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          delete event.currentTarget.dataset.pointer;
          close();
        }
      }}
      onKeyDown={(event) => {
        delete event.currentTarget.dataset.pointer;
        if (
          event.nativeEvent.isComposing ||
          event.keyCode === 229 ||
          event.altKey ||
          event.metaKey ||
          event.ctrlKey
        )
          return;
        const key = event.key;
        if (key === "Tab" && open) {
          cancel();
          return;
        }
        if (key === "Escape" && open) cancel();
        else if (key === "ArrowDown" || key === "ArrowUp") {
          const step = key === "ArrowDown" ? 1 : -1;
          move((active ?? (current < 0 ? (step === 1 ? -1 : 0) : current)) + step, step);
        } else if (key === "Home" || key === "End")
          move(key === "Home" ? 0 : options.length - 1, key === "Home" ? 1 : -1);
        else if (key === "Enter" || key === " ") {
          if (event.repeat) {
            event.preventDefault();
            return;
          }
          if (open) choose(options[active]!);
          else move(Math.max(0, current), 1);
        } else return;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="choice-menu__trigger"
        role="combobox"
        aria-label={label}
        aria-description={
          options[current]?.accessibleName ??
          (triggerIcon ? options[current]?.label : undefined)
        }
        title={title}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? id : undefined}
        disabled={disabled}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => (open ? cancel() : move(Math.max(0, current), 1))}
      >
        {triggerIcon ?? (
          <>
            {options[current]?.icon}
            <span>{caption ?? options[current]?.label}</span>
            <svg
              aria-hidden="true"
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m4 6 4 4 4-4" />
            </svg>
          </>
        )}
      </button>
      {open && (
        <div
          ref={list}
          className="choice-menu__list"
          role="listbox"
          id={id}
          aria-label={label}
        >
          {options.map((option, i) => (
            <button
              type="button"
              role="option"
              aria-label={option.accessibleName}
              key={option.value}
              disabled={option.disabled}
              aria-selected={current === i}
              tabIndex={-1}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(option)}
            >
              <svg
                aria-hidden="true"
                width="14"
                height="14"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                {current === i && <path d="m3 8 3 3 7-7" />}
              </svg>
              {option.icon}
              <span>{option.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
