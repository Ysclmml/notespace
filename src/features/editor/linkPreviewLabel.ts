function readable(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Keep the full destination for copy, navigation, hover and assistive tech. */
export function previewLabel(raw: string) {
  if (/^https?:\/\//iu.test(raw)) {
    try {
      const url = new URL(raw);
      return (
        url.host + (url.pathname === "/" ? "" : readable(url.pathname)) + readable(url.hash)
      );
    } catch {
      return raw;
    }
  }
  if (/^(?!file:)[a-z][\w+.-]*:/iu.test(raw)) return raw;
  const [file, ...hash] = raw.split("#");
  const leaf = file?.split("?")[0]?.split(/[\\/]/u).filter(Boolean).at(-1);
  const anchor = readable(hash.join("#"));
  if (!leaf) return anchor ? "#" + anchor : raw;
  return readable(leaf) + (anchor ? "  ›  " + anchor : "");
}

export function labelLinkPreview(parent: HTMLElement, zh: boolean) {
  const preview = parent.querySelector<HTMLElement>(".milkdown-link-preview");
  const anchor = preview?.querySelector<HTMLAnchorElement>("a.link-display");
  if (!preview || !anchor) return;
  const update = () => {
    const raw = anchor.textContent ?? "";
    anchor.title = raw;
    anchor.dataset.label = previewLabel(raw);
  };
  update();
  // On the first line after a heading the default top placement can cover
  // the heading. Only measure the hovered link, never the document tree.
  let frame = 0;
  const place = () => {
    cancelAnimationFrame(frame);
    preview.style.translate = "";
    if (preview.dataset.show !== "true") return;
    frame = requestAnimationFrame(() => {
      const target = hover;
      if (!target?.isConnected || preview.dataset.show !== "true") return;
      const box = target.getBoundingClientRect();
      const card = preview.getBoundingClientRect();
      const viewport = parent.getBoundingClientRect();
      if (
        card.bottom <= box.top + 3 &&
        box.top - viewport.top < 134 &&
        box.bottom + card.height + 5 < viewport.bottom
      )
        preview.style.translate = "0 " + Math.round(box.bottom - card.top + 1) + "px";
    });
  };
  let hover: HTMLAnchorElement | undefined;
  const remember = (event: MouseEvent) => {
    if (event.target instanceof Element) {
      const link = event.target.closest<HTMLAnchorElement>(".ProseMirror a[href]");
      if (link) hover = link;
    }
  };
  parent.addEventListener("mouseover", remember);
  const placement = new MutationObserver(place);
  placement.observe(preview, { attributes: true, attributeFilter: ["data-show"] });
  // Milkdown updates a single persistent text node outside contenteditable.
  const observer = new MutationObserver(update);
  observer.observe(anchor, { childList: true, characterData: true, subtree: true });
  for (const [selector, label] of [
    [".link-icon", zh ? "复制链接" : "Copy link"],
    [".link-edit-button", zh ? "编辑链接" : "Edit link"],
    [".link-remove-button", zh ? "移除链接" : "Remove link"],
  ] as const) {
    const item = preview.querySelector<HTMLElement>(selector);
    if (item) {
      item.title = label;
      item.setAttribute("aria-label", label);
    }
  }
  return () => {
    observer.disconnect();
    placement.disconnect();
    cancelAnimationFrame(frame);
    parent.removeEventListener("mouseover", remember);
  };
}
