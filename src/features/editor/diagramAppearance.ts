import type { AppSettings } from "../../app/settings/model";

export type DiagramStyle = AppSettings["diagramStyle"];
export const engineeringHeader =
  "---\nconfig:\n  flowchart:\n    curve: step\n    padding: 11\n    nodeSpacing: 38\n    rankSpacing: 48\n---\n";
export const sketchHeader = `---
config:
  look: handDrawn
  handDrawnSeed: 32
  flowchart:
    nodeSpacing: 46
    rankSpacing: 60
---
`;

// Supply the configuration to this render only, so the original Markdown,
// export and non-flowchart cache entries keep their own identity.
export function flowchartPreview(source: string, style: DiagramStyle) {
  if (
    !/^\s*(?:flowchart|graph)\s/iu.test(source) ||
    /%%\{|\b(?:classDef|style|linkStyle|click|stroke)\b|\bcurve\s*:/iu.test(source)
  )
    return source;
  return (style === "sketch" ? sketchHeader : engineeringHeader) + source;
}

// Apply to the display copy only. Cached, exported and user-styled SVGs
// retain their original stylesheet. CSS variables cross the preview shadow
// boundary, so changing appearance never queues another Mermaid layout.
const flowColors: Record<string, string> = {
  "#edf4ff": "--diagram-node",
  "#7293bf": "--diagram-border",
  "#1c4273": "--diagram-text",
  "#586b83": "--diagram-edge",
  "#f6f7f9": "--diagram-label",
  "#ffffff": "--diagram-group",
  "#000000": "--diagram-text",
  "#0b0b0b": "--diagram-edge",
  "hsl(0, 0%, 90%)": "--diagram-group-border",
  "rgba(246, 247, 249, 0.5)": "--diagram-label",
};

const sequenceColors: Record<string, string> = {
  ...flowColors,
  "#f6f7f9": "--diagram-activation",
  "hsl(220, 20%, 87.0588235294%)": "--diagram-border",
  "#fff5ad": "--diagram-note",
  "hsl(52.6829268293, 60%, 73.9215686275%)": "--diagram-note-border",
  "#333": "--diagram-note-text",
  "#a7947c": "--diagram-label",
};

const paperPaint: Record<string, string> = {
  "#edf4ff": "var(--sketch-node, #fffbef)",
  "#7293bf": "var(--sketch-line, #655945)",
  "#1c4273": "var(--sketch-ink, #332a20)",
  "#586b83": "var(--sketch-line, #655945)",
  "#f6f7f9": "var(--sketch-paper, #fffdf6)",
};

export function diagramForDisplay(source: string, svg: string, style?: DiagramStyle) {
  if (style === "sketch" && flowchartPreview(source, style) !== source) {
    // Mermaid's rough shapes bake paint into attributes as well as styles.
    return svg
      .replace("<svg ", '<svg data-sketch="true" ')
      .replace(
        /<style\b[^>]*>[\s\S]*?<\/style>|<(?:path|rect|polygon|circle)\b[^>]*>/giu,
        (tag) =>
          tag.replace(
            /(\b(?:fill|stroke|color)(?::\s*|="))(#[\da-f]{6})(?=[";!}])/giu,
            (paint: string, prefix: string, color: string) =>
              paperPaint[color.toLowerCase()]
                ? prefix + paperPaint[color.toLowerCase()]
                : paint,
          ),
      );
  }
  const sequence = /^\s*sequenceDiagram\s/iu.test(source);
  if (
    (!sequence && !/^\s*(?:flowchart|graph)\s/iu.test(source)) ||
    /%%\{|\b(?:classDef|style|linkStyle)\s/iu.test(source) ||
    // These blocks can paint a custom background behind default text.
    (sequence && /^\s*(?:rect|box)\s/imu.test(source))
  )
    return svg;
  const colors = sequence ? sequenceColors : flowColors;
  // Replace only built-in CSS paint values, never text or attributes. Use
  // the generated light value as the fallback on hosts without a dark palette.
  const themed = svg.replace(/<style\b[^>]*>[\s\S]*?<\/style>/iu, (style) =>
    style.replace(
      /(\b(?:fill|stroke|color):)(#[\da-f]{3,6}|(?:hsl|rgba)\([^)]*\))(?=[;!}])/giu,
      (paint: string, prefix: string, color: string) => {
        const token = colors[color.toLowerCase()];
        return token ? prefix + "var(" + token + ", " + color + ")" : paint;
      },
    ),
  );
  return themed === svg ? svg : themed.replace("<svg ", '<svg data-paper="adaptive" ');
}
