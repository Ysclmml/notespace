import { expect, it, vi } from "vitest";
import { restoreDialogFocus } from "./dialogFocus";

it.each(["visual-markdown-editor", "cm-scroller"])(
  "protects %s when dialog.close restores focus before cleanup",
  async (className) => {
    const viewport = document.body.appendChild(document.createElement("div"));
    const input = viewport.appendChild(document.createElement("button"));
    viewport.className = className;
    try {
      viewport.scrollTop = 320;
      viewport.scrollLeft = 19;
      input.onfocus = () => {
        viewport.scrollTop = 0;
        viewport.scrollLeft = 0;
      };
      restoreDialogFocus(input, { close: () => input.focus() });
      expect(input).toHaveFocus();
      expect([viewport.scrollTop, viewport.scrollLeft]).toEqual([320, 19]);
      viewport.scrollTop = 455;
      await new Promise(requestAnimationFrame);
      expect(viewport.scrollTop).toBe(455);
    } finally {
      viewport.remove();
    }
  },
);
it("lets an editor restore its own selection but never focuses a parked or detached view", () => {
  const viewport = document.body.appendChild(document.createElement("div"));
  viewport.className = "visual-markdown-editor";
  const input = viewport.appendChild(document.createElement("button"));
  const focus = vi.fn(() => {
    viewport.scrollTop = 0;
  });
  try {
    viewport.scrollTop = 109;
    restoreDialogFocus(input, { focus });
    expect(viewport.scrollTop).toBe(109);
    viewport.dataset.parkedVisual = "";
    restoreDialogFocus(input, { focus });
    viewport.remove();
    restoreDialogFocus(input, { focus });
    expect(focus).toHaveBeenCalledOnce();
  } finally {
    viewport.remove();
  }
});
