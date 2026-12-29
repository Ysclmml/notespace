// One bubble for desktop controls, including portals. Never attach listeners to
// every tree row or observe the document being edited.
const targets =
  "[data-hint], [title], button[aria-label], .milkdown-link-preview .button, .milkdown-link-edit .confirm";
const gap = 8;

function actionName(target: HTMLElement, zh: boolean) {
  if (target.dataset.hint || target.title) return target.dataset.hint || target.title;
  if (target.matches("button[aria-label]")) {
    const text = target.textContent?.trim();
    if (!text || text === "×") return target.getAttribute("aria-label");
  }
  if (target.classList.contains("link-icon")) return zh ? "复制链接" : "Copy link";
  if (target.classList.contains("link-edit-button")) return zh ? "编辑链接" : "Edit link";
  if (target.classList.contains("link-remove-button"))
    return zh ? "移除链接" : "Remove link";
  if (target.matches(".milkdown-link-edit .confirm")) return zh ? "确认链接" : "Apply link";
  return null;
}

function positionHint(hint: HTMLElement, target: HTMLElement) {
  const box = target.getBoundingClientRect();
  const { width, height } = hint.getBoundingClientRect();
  const clamp = (n: number, max: number) => Math.max(gap, Math.min(n, max - gap));
  let x = box.left + (box.width - width) / 2;
  let y = box.top - height - gap;
  if (y < gap) y = box.bottom + gap;
  // Keep the next row and the active selection clear while scanning the sidebar.
  const sidebar = target.closest(".sidebar");
  const toolbar = target.closest(".milkdown-toolbar");
  if (toolbar) {
    // Crepe can flip below the text without exposing its placement. Measure
    // only the first caret, never the rectangles of a multi-page selection.
    const bounds = toolbar.getBoundingClientRect();
    const selection = window.getSelection();
    y = bounds.top - height - gap;
    if (selection?.rangeCount && !selection.isCollapsed) {
      const start = selection.getRangeAt(0).cloneRange();
      start.collapse(true);
      const caret = start.getBoundingClientRect?.();
      if (caret?.height && caret.top < bounds.top) y = bounds.bottom + gap;
    }
    if (y < gap || y + height + gap > window.innerHeight) {
      const after = bounds.right + gap;
      const before = bounds.left - width - gap;
      if (after + width + gap <= window.innerWidth || before >= gap) {
        x = after + width + gap <= window.innerWidth ? after : before;
        y = bounds.top + (bounds.height - height) / 2;
      } else
        y =
          bounds.top > window.innerHeight - bounds.bottom
            ? bounds.top - height - gap
            : bounds.bottom + gap;
    }
  } else if (target.closest(".sidebar__mode-tab")) {
    y = box.bottom + gap;
  } else if (sidebar) {
    const right = sidebar.getBoundingClientRect().right + gap;
    if (right + width + gap <= window.innerWidth) {
      x = right;
      y = box.top + (box.height - height) / 2;
    }
  }
  hint.style.left = Math.round(clamp(x, window.innerWidth - width)) + "px";
  hint.style.top = Math.round(clamp(y, window.innerHeight - height)) + "px";
}

export function installControlHints(locale: "zh-CN" | "en-US" = "zh-CN") {
  const hint = document.createElement("div");
  hint.className = "control-hint";
  hint.id = "notespace-control-hint";
  hint.setAttribute("role", "tooltip");
  let active: HTMLElement | undefined;
  let nativeTitle: string | null | undefined;
  const resized =
    typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(() => {
          if (active && !active.getClientRects().length) clear();
        });
  const titleChanges = new MutationObserver(() => {
    if (!active || active.getAttribute("title") === "") return;
    const target = active;
    const visible = hint.isConnected;
    clear();
    if (target.title) {
      if (visible) show(target, true);
      else suppressTitle(target);
    }
  });

  function hide() {
    if (active?.getAttribute("aria-describedby") === hint.id) {
      active.removeAttribute("aria-describedby");
    }
    hint.remove();
  }

  function clear() {
    resized?.disconnect();
    titleChanges.disconnect();
    hide();
    if (active && nativeTitle !== undefined && active.getAttribute("title") === "") {
      if (nativeTitle === null) active.removeAttribute("title");
      else active.setAttribute("title", nativeTitle);
    }
    nativeTitle = undefined;
    active = undefined;
  }

  function suppressTitle(target: HTMLElement) {
    active = target;
    nativeTitle = target.getAttribute("title");
    target.title = "";
    titleChanges.observe(target, { attributes: true, attributeFilter: ["title"] });
    resized?.observe(target);
  }

  function show(target: HTMLElement, pointer: boolean) {
    if (target === active) return;
    clear();
    // Keep navigation lists quiet while scanning with a mouse or keyboard.
    if (
      target.closest(
        ".quick-open, .quick-shortcut, .workspace-identity-host, .workspace-search__scope-picker, .table-preview",
      ) ||
      target.matches(".sidebar__mode-tab:lang(zh)")
    )
      return;
    const label = actionName(target, locale === "zh-CN");
    if (!label) return;
    active = target;
    // Empty title also blocks inheritance from a titled parent. Keep it
    // suppressed after Escape/click until the pointer actually leaves.
    if (
      pointer &&
      (target.hasAttribute("title") || target.parentElement?.closest("[title]"))
    ) {
      suppressTitle(target);
    } else resized?.observe(target);
    const key = target.dataset.hintKey;
    hint.textContent = label;
    if (key) {
      const kbd = document.createElement("kbd");
      kbd.textContent = key;
      hint.append(kbd);
    }
    if (
      label !== target.getAttribute("aria-label") &&
      !target.hasAttribute("aria-describedby")
    ) {
      target.setAttribute("aria-describedby", hint.id);
    }
    (target.closest("dialog[open]") ?? document.body).append(hint);
    positionHint(hint, target);
  }

  const enter = (event: PointerEvent | FocusEvent) => {
    if (!(event.target instanceof Element)) return;
    const pointer = event.type === "pointerover";
    if ("pointerType" in event && (event.pointerType === "touch" || event.buttons)) return;
    if (
      !pointer &&
      (!event.target.matches(":focus-visible") || event.target.matches("input,textarea"))
    )
      return;
    const target = event.target.closest<HTMLElement>(targets);
    if (
      !(target instanceof HTMLElement) ||
      target.closest(".ProseMirror, .cm-content, .visual-viewer img")
    )
      return;
    if (pointer && active === target && target.title) clear();
    show(target, pointer);
  };
  const leave = (event: PointerEvent | FocusEvent) => {
    if (!active || !(event.target instanceof Node) || !active.contains(event.target))
      return;
    if (event.relatedTarget instanceof Node && active.contains(event.relatedTarget)) return;
    clear();
  };

  const controller = new AbortController();
  const opts = { capture: true, signal: controller.signal };
  document.addEventListener("pointerover", enter, opts);
  document.addEventListener("pointerout", leave, opts);
  document.addEventListener("focusin", enter, opts);
  document.addEventListener("focusout", leave, opts);
  for (const event of ["pointerdown", "keydown", "scroll", "compositionstart"]) {
    document.addEventListener(
      event,
      () => {
        if (hint.isConnected) hide();
      },
      opts,
    );
  }
  document.addEventListener("visibilitychange", clear, opts);
  window.addEventListener("blur", clear, { signal: controller.signal });
  window.addEventListener("resize", hide, { signal: controller.signal });
  return () => {
    controller.abort();
    clear();
  };
}
