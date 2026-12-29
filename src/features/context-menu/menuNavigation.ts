// Keep focus in the originating editor. Blurring and refocusing it can collapse
// a directed selection or scroll CodeMirror back to an offscreen caret.
function rows(panel: HTMLElement) {
  return Array.from(
    panel.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:enabled'),
  ).filter((b) => b.closest('[role="menu"]') === panel);
}

export function selectRow(menu: HTMLElement, button?: HTMLButtonElement) {
  menu.querySelector("[data-current]")?.removeAttribute("data-current");
  menu.toggleAttribute("data-keyboard", !!button);
  const announcement = menu.querySelector(".editor-context-menu__announcement");
  if (announcement) announcement.textContent = button?.textContent ?? "";
  const panel = button?.closest<HTMLElement>('[role="menu"]');
  if (!button || !panel) return;
  button.dataset.current = "true";
  const bounds = panel.getBoundingClientRect();
  const row = button.getBoundingClientRect();
  if (row.bottom > bounds.bottom - 5) panel.scrollTop += row.bottom - bounds.bottom + 5;
  else if (row.top < bounds.top + 5) panel.scrollTop += row.top - bounds.top - 5;
}

export function menuNavigation(menu: HTMLElement, close: () => void, back: () => void) {
  return (event: KeyboardEvent) => {
    if (event.isComposing || event.keyCode === 229 || !menu.isConnected) return;
    const key = event.key;
    if (["Meta", "Shift", "Control", "Alt", "CapsLock"].includes(key)) return;
    if (event.metaKey || event.ctrlKey) {
      close();
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    const sub = menu.querySelector<HTMLElement>('[role="menu"]');
    if (key === "Escape" || key === "ArrowLeft") {
      if (sub) {
        selectRow(menu, sub.previousElementSibling as HTMLButtonElement);
        back();
      } else if (key === "Escape") close();
      return;
    }
    if (key === "Tab") {
      close();
      return;
    }
    const buttons = rows(sub ?? menu);
    if (!buttons.length) return;
    const index = buttons.findIndex((b) => b.hasAttribute("data-current"));
    if (key === "ArrowRight" || key === "Enter" || key === " ") {
      if (event.repeat) return;
      const button = buttons[index] ?? buttons.find((b) => b.matches(":hover"));
      if (button?.hasAttribute("aria-haspopup")) {
        selectRow(menu, button);
        button.click();
      } else if (button && key !== "ArrowRight") button.click();
      else if (index < 0) selectRow(menu, buttons[0]);
      return;
    }
    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(key)) return;
    const next =
      key === "Home"
        ? 0
        : key === "End"
          ? buttons.length - 1
          : key === "ArrowUp"
            ? index <= 0
              ? buttons.length - 1
              : index - 1
            : (index + 1) % buttons.length;
    selectRow(menu, buttons[next]);
  };
}
