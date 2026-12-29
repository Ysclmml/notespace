import { useCallback, useLayoutEffect, useRef } from "react";
import {
  headingLinks,
  linkFiles,
  type LinkCatalog,
  type LinkQuery,
  type Suggestion,
} from "./linkCompletion";
import { extractOutline } from "../workspace/outlineModel";
import "./LinkSuggestions.css";

interface Context extends LinkQuery {
  rect: () => { left: number; top: number; bottom: number } | null;
  insert: (label: string, href: string) => void;
}
interface Options {
  items: Suggestion[];
  selected: number;
  left: number;
  top: number;
  listHeight: number;
  headings: boolean;
  message?: string;
  file?: string;
}
type Binding = { dom: HTMLElement; read: () => Context | null };
const linkTrigger = /[[(#]/u;
const dismissKeys = new Set([
  "Escape",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "Tab",
  "Enter",
]);

// A React commit saves the selection by walking the focused contenteditable.
// Keep these eight transient rows local to the editor binding, so showing,
// filtering or dismissing them never walks the document or changes its focus.
function showMenu(
  options: Options,
  zh: boolean,
  pick: (index: number, headings?: boolean) => void,
) {
  const popup = document.createElement("div");
  popup.className = "link-suggestions";
  popup.style.left = options.left + "px";
  popup.style.top = options.top + "px";
  popup.onmousedown = (event) => event.preventDefault();
  const list = document.createElement("div");
  list.style.maxHeight = options.listHeight + "px";
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", zh ? "链接补全" : "Link suggestions");
  for (const [i, item] of options.items.entries()) {
    const row = document.createElement("div");
    row.className = "link-suggestions__row";
    row.setAttribute("role", "option");
    row.setAttribute("aria-selected", String(i === 0));
    const text = document.createElement("span");
    const label = document.createElement("strong");
    label.textContent = item.label;
    const detail = document.createElement("small");
    detail.textContent = item.detail;
    if (item.detail.length > 28) row.dataset.hint = item.detail;
    text.append(label, detail);
    row.append(text);
    if (!options.headings) {
      const button = document.createElement("button");
      button.type = "button";
      button.tabIndex = -1;
      button.setAttribute(
        "aria-label",
        (zh ? "选择标题" : "Choose heading") + " · " + item.label,
      );
      button.textContent = "#";
      row.append(button);
    }
    row.onclick = (event) => {
      if (popup.isConnected) pick(i, event.target instanceof HTMLButtonElement);
    };
    list.append(row);
  }
  const footer = document.createElement("footer");
  footer.textContent =
    options.message ??
    (options.headings
      ? zh
        ? "↵ 插入章节链接"
        : "↵ Insert heading"
      : zh
        ? "↵ 插入链接　Tab 选择标题"
        : "↵ Insert link　Tab Choose heading");
  if (options.file) {
    const origin = document.createElement("span");
    origin.textContent = options.file;
    origin.dataset.hint = options.file;
    footer.prepend(origin);
  }
  popup.append(list, footer);
  document.body.append(popup);
  return {
    remove: () => popup.remove(),
    select(index: number) {
      list.children[options.selected]?.setAttribute("aria-selected", "false");
      options.selected = index;
      const row = list.children[index] as HTMLElement;
      row.setAttribute("aria-selected", "true");
      // Only arrow navigation needs layout, and only this list may scroll.
      if (!index) list.scrollTop = 0;
      else if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
      else if (row.offsetTop + row.offsetHeight > list.clientHeight + list.scrollTop)
        list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
    },
  };
}

export function useLinkSuggestions(
  catalog: LinkCatalog | undefined,
  source: string,
  locale: string,
  readOnly: boolean,
) {
  const config = useRef({ catalog, source, readOnly, locale });
  const binding = useRef<Binding | null>(null);
  const dismiss = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    config.current = { catalog, source, readOnly, locale };
    dismiss.current?.();
  }, [catalog, source, readOnly, locale]);
  const install = useCallback((dom: HTMLElement, read: () => Context | null) => {
    let state: Options | null = null,
      context: Context | null = null,
      composing = false;
    let generation = 0,
      frame = 0;
    let headingTarget: Suggestion | undefined;
    let headingItems: Promise<ReturnType<typeof extractOutline> | undefined> | undefined;
    let headingPrefix: string | undefined;
    const current = { dom, read };
    binding.current = current;
    // A valid prefix can outlive its menu. WebKit may finish marked text
    // with an empty compositionend, then deliver the actual commit separately.
    let menu: ReturnType<typeof showMenu> | undefined;
    let loading: number | undefined;
    const hide = () => {
      clearTimeout(loading);
      loading = undefined;
      menu?.remove();
      menu = undefined;
      state = null;
    };
    let tracking = false;
    let checkCaret = false;
    let committedBeforeEnd = false;
    const close = (keepPrefix = false) => {
      tracking = keepPrefix;
      checkCaret = committedBeforeEnd = false;
      generation++;
      cancelAnimationFrame(frame);
      frame = 0;
      headingTarget = undefined;
      headingItems = undefined;
      headingPrefix = undefined;
      context = null;
      hide();
    };
    const valid = () =>
      binding.current === current &&
      dom.isConnected &&
      dom.contains(document.activeElement) &&
      !config.current.readOnly &&
      !composing;
    const present = (items: Suggestion[], headings: boolean, message?: string) => {
      if (!valid() || !context) return close();
      const r = context.rect();
      if (!r) return close();
      const height = Math.min(330, Math.max(items.length, 1) * 42 + 42);
      const left = Math.max(8, Math.min(r.left, innerWidth - 360));
      const below = innerHeight - r.bottom - 12;
      const above = r.top - 12;
      const openBelow = below >= height || below >= above;
      const space = Math.min(height, openBelow ? below : above);
      const top = openBelow ? r.bottom + 6 : Math.max(6, r.top - space - 6);
      hide();
      state = {
        items,
        selected: 0,
        left,
        top,
        headings,
        message,
        file: headings && !message ? headingTarget?.label : undefined,
        listHeight: Math.max(42, space - 42),
      };
      menu = showMenu(state, config.current.locale === "zh-CN", pick);
    };
    const refresh = (forced?: Suggestion) => {
      const { catalog, source, locale } = config.current;
      const zh = locale === "zh-CN";
      if (!catalog || !valid()) return close();
      checkCaret = false;
      const query = read();
      if (!query) return close();
      tracking = true;
      const id = ++generation;
      context = query;
      const hash = query.query.indexOf("#");
      if (forced) headingPrefix = query.query;
      if (headingPrefix !== undefined && !query.query.startsWith(headingPrefix))
        headingPrefix = undefined;
      if (hash < 0 && headingPrefix === undefined) {
        headingTarget = undefined;
        headingItems = undefined;
        const choices = linkFiles(catalog, source, query.query);
        if (!choices.length) return close(true);
        return present(choices, false);
      }
      const key = hash >= 0 ? query.query.slice(0, hash) : "";
      const candidates =
        !forced && headingPrefix === undefined && key
          ? linkFiles(catalog, source, key)
          : [];
      if (
        candidates.length > 1 &&
        candidates.some(
          (entry, i) =>
            i > 0 && entry.label.toLowerCase() === candidates[0]!.label.toLowerCase(),
        )
      ) {
        headingItems = undefined;
        headingTarget = undefined;
        return present(
          candidates,
          false,
          zh ? "有同名笔记，请按路径选择后按 Tab" : "Choose a path, then Tab",
        );
      }
      const target =
        forced ??
        (headingPrefix !== undefined
          ? headingTarget
          : key
            ? candidates[0]
            : {
                href: "",
                path: source,
                label: zh ? "当前文档" : "This note",
                detail: "",
              });
      if (!target) return close(true);
      if (target.path !== headingTarget?.path || !headingItems) {
        headingTarget = target;
        headingItems = catalog
          .read(target.path)
          .then((text) =>
            text === undefined || headingTarget !== target
              ? undefined
              : extractOutline(text),
          )
          .catch(() => undefined);
      }
      // Cached headings settle in a microtask. Avoid measuring the caret
      // twice or briefly presenting stale file actions while we wait.
      hide();
      loading = window.setTimeout(() => {
        if (id === generation && valid())
          present([], true, zh ? "正在读取标题…" : "Loading headings…");
      }, 100);
      const filter = query.query.slice(hash >= 0 ? hash + 1 : (headingPrefix?.length ?? 0));
      void headingItems.then((items) => {
        if (id !== generation || !valid()) return;
        const entries = items === undefined ? [] : headingLinks(target, items, filter);
        present(
          entries,
          true,
          entries.length
            ? undefined
            : items === undefined
              ? zh
                ? "无法读取这篇笔记"
                : "Could not read note"
              : zh
                ? "没有匹配的标题"
                : "No matching headings",
        );
      });
    };
    const pick = (index: number, headings = false) => {
      const item = state?.items[index];
      if (!valid() || !context || !item) return close();
      const now = read();
      if (
        !now ||
        now.from !== context.from ||
        now.to !== context.to ||
        now.query !== context.query ||
        now.label !== context.label
      )
        return close();
      if ((headings || (now.query.includes("#") && state?.message)) && !state?.headings)
        return refresh(item);
      close();
      now.insert(now.label ?? item.label, item.href);
    };
    const flushQuery = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      refresh();
    };
    const keyboard = (event: KeyboardEvent) => {
      if (event.isComposing || composing || event.defaultPrevented) return;
      if (event.keyCode === 229) {
        // Sogou on WebKit sends an empty compositionend, then Escape/229
        // when dismissing just the IME. Re-read the surviving link prefix.
        if (event.key === "Escape" && tracking) queue();
        return;
      }
      // WebKit can deliver Tab after the IME commit but before our queued
      // paint. Resolve that caret now. Never flush on Enter: it may still be
      // the candidate confirmation key, even after compositionend.
      if (
        frame &&
        !headingTarget &&
        event.key === "Tab" &&
        !event.shiftKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      )
        flushQuery();
      if (!state) {
        if (
          (tracking || checkCaret) &&
          (dismissKeys.has(event.key) ||
            event.key === "ArrowUp" ||
            event.key === "ArrowDown")
        )
          close();
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) {
        close();
        return;
      }
      const n = state.items.length;
      if (event.key === "Escape") close();
      else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (!n) return;
        const selected = (state.selected + (event.key === "ArrowDown" ? 1 : -1) + n) % n;
        menu?.select(selected);
      } else if ((event.key === "Enter" || event.key === "Tab") && n && !event.shiftKey)
        pick(state.selected, event.key === "Tab" && !state.headings);
      else {
        if (dismissKeys.has(event.key)) close();
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const queue = () => {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          refresh();
        });
    };
    const releaseChoice = (event: KeyboardEvent) => {
      // The next Enter can beat the animation frame on long notes. Finish
      // the pending filter on release of Space / a candidate number. Never
      // consume that key, insert on release, or force a refresh on Enter.
      if (
        frame &&
        headingTarget &&
        !state &&
        !composing &&
        !event.isComposing &&
        event.keyCode !== 229 &&
        /^(?: |[0-9])$/u.test(event.key)
      )
        flushQuery();
    };
    const input = (e: Event) => {
      if (config.current.readOnly || !config.current.catalog) return;
      const { data, inputType, isComposing } = e as InputEvent;
      if (composing) {
        // Some input methods send the commit before an empty compositionend.
        // Never query the marked range or handle its confirmation key.
        if (
          data &&
          (inputType === "insertFromComposition" ||
            (!isComposing && inputType === "insertText"))
        ) {
          committedBeforeEnd = true;
          if (linkTrigger.test(data)) tracking = true;
        }
        return;
      }
      // WebKit can keep isComposing on the separate final input after
      // an empty compositionend. Only accept an explicit committed value.
      if (isComposing && !(inputType === "insertFromComposition" && data)) return;
      if (data && linkTrigger.test(data)) tracking = true;
      if (tracking || checkCaret || !data) queue();
    };
    const begin = () => {
      composing = true;
      committedBeforeEnd = false;
      // Preserve the file chosen with Tab while the IME composes a heading.
      generation++;
      cancelAnimationFrame(frame);
      frame = 0;
      hide();
    };
    const end = (e: CompositionEvent) => {
      composing = false;
      // The source editor may still select the marked range at this point.
      // Wait for the following input instead of dropping the selected file.
      if (
        (!e.data && !committedBeforeEnd) ||
        config.current.readOnly ||
        !config.current.catalog
      )
        return;
      if (tracking || checkCaret || linkTrigger.test(e.data)) queue();
    };
    const cancel = () => {
      if (frame || tracking || context || checkCaret || committedBeforeEnd) close();
    };
    const moveCaret = () => {
      cancel();
      // Clicking back into an unfinished [[... dismisses stale suggestions.
      // Inspect the new caret once, only after the next committed edit.
      checkCaret = !composing && !config.current.readOnly && !!config.current.catalog;
    };
    const blur = () => {
      composing = false;
      cancel();
    };
    dismiss.current = close;
    dom.addEventListener("keydown", keyboard, true);
    dom.addEventListener("keyup", releaseChoice, true);
    dom.addEventListener("input", input);
    dom.addEventListener("compositionstart", begin);
    dom.addEventListener("compositionend", end);
    dom.addEventListener("blur", blur, true);
    dom.addEventListener("pointerdown", moveCaret, true);
    window.addEventListener("resize", cancel);
    const scroll = dom.closest(".visual-markdown-editor,.cm-scroller");
    scroll?.addEventListener("scroll", cancel, { passive: true });
    return () => {
      close();
      binding.current = null;
      dismiss.current = null;
      dom.removeEventListener("keydown", keyboard, true);
      dom.removeEventListener("keyup", releaseChoice, true);
      dom.removeEventListener("input", input);
      dom.removeEventListener("compositionstart", begin);
      dom.removeEventListener("compositionend", end);
      dom.removeEventListener("blur", blur, true);
      dom.removeEventListener("pointerdown", moveCaret, true);
      scroll?.removeEventListener("scroll", cancel);
      window.removeEventListener("resize", cancel);
    };
  }, []);
  return install;
}
