import { expect, it } from "vitest";
import { diagramForDisplay } from "./diagramAppearance";

const svg =
  '<svg viewBox="0 0 20 20"><style>#a .node{fill:#edf4ff;stroke:#7293bf;}</style><text>fill:#edf4ff;</text></svg>';
it("keeps hand-drawn paint themeable without changing code or explicit styling", () => {
  const rough =
    '<svg viewBox="0 0 8 8"><path stroke="#655945" fill="#edf4ff"/><text>#edf4ff</text></svg>';
  const display = diagramForDisplay("graph LR\nA-->B", rough, "sketch");
  expect(display).toContain('fill="var(--sketch-node, #fffbef)"');
  expect(display).toContain("<text>#edf4ff</text>");
  expect(diagramForDisplay("graph LR\nstyle A fill:red", rough, "sketch")).toBe(rough);
});
it("adapts only default flowchart styles in the display copy and keeps authored labels and colors", () => {
  const displayed = diagramForDisplay("flowchart LR\nA-->B", svg);
  expect(displayed).toContain("fill:var(--diagram-node, #edf4ff)");
  expect(displayed).toContain("<text>fill:#edf4ff;</text>");
  for (const source of [
    "graph LR\nstyle A fill:#fff",
    "graph TD\nclassDef note fill:red",
    "graph LR\nlinkStyle 0 stroke:red",
    "%%{init: {}}%%\nflowchart LR",
    "sequenceDiagram",
    "sequenceDiagram\n  rect rgb(0, 95, 100)\nA->>B: Text\nend",
    "sequenceDiagram\nbox LightYellow Team\nparticipant A\nend",
    "sequenceDiagram\n%%{init: {}}%%\nA->>B: Text",
    "mindmap",
  ]) {
    expect(diagramForDisplay(source, svg)).toBe(svg);
  }
});
