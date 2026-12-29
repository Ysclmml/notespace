import { EditorView } from "@codemirror/view";
import { expect, it } from "vitest";

it("reuses the shared stylesheet for repeated blocks and installs new styles", () => {
  const parent = document.body.appendChild(document.createElement("div"));
  const theme = EditorView.theme({ ".notespace-first-theme": { color: "red" } });
  const views: EditorView[] = [];
  try {
    views.push(new EditorView({ parent, extensions: theme }));
    const sheet = Array.from(document.head.querySelectorAll("style")).find((style) =>
      style.textContent?.includes(".notespace-first-theme"),
    );
    const text = sheet?.firstChild;
    expect(text).toBeTruthy();
    views.push(new EditorView({ parent, extensions: theme }));
    expect(sheet?.firstChild).toBe(text);

    const other = EditorView.theme({ ".notespace-second-theme": { color: "blue" } });
    views.push(new EditorView({ parent, extensions: other }));
    expect(sheet?.textContent).toContain(".notespace-second-theme");
    expect(sheet?.textContent).toContain(".notespace-first-theme");
  } finally {
    for (const view of views) view.destroy();
    parent.remove();
  }
});
