import { engineeringHeader, sketchHeader } from "./diagramAppearance";

let initialized = false;
let renderCounter = 1;
// Bound both the number and size of retained SVGs across tab switches.
const maxCachedDiagrams = 48;
const maxDiagramChars = 128 * 1024;
const maxCacheChars = 1024 * 1024;
const svgCache = new Map<string, { render: Promise<string>; chars: number }>();
let cacheChars = 0;

function forget(source: string) {
  const entry = svgCache.get(source);
  if (!entry) return;
  cacheChars -= entry.chars;
  svgCache.delete(source);
}

function trimCache() {
  while (svgCache.size > maxCachedDiagrams || cacheChars > maxCacheChars) {
    const oldest = svgCache.keys().next().value;
    if (oldest === undefined) break;
    forget(oldest);
  }
}

// Mermaid measures HTML labels in a temporary container, then the same SVG
// is mounted inside ProseMirror or the viewer. Keep text metrics identical in
// both places: prose rules must not enlarge the fixed foreignObject bounds.
// Mermaid scopes themeCSS to the generated SVG ID, including during measurement.
const labelStyles = `
  foreignObject { overflow-wrap: normal; word-break: normal; }
  foreignObject p { margin: 0; padding: 0; font-size: inherit; line-height: inherit; }
  foreignObject a { padding: 0; font-weight: inherit; }
  foreignObject code { padding: 0; font-family: monospace; font-size: 1em; line-height: inherit; }
`;

interface Point {
  readonly x: number;
  readonly y: number;
}

function translation(element: Element): Point | undefined {
  const transform = element.getAttribute("transform");
  if (!transform) return { x: 0, y: 0 };
  const match = /^translate\(\s*([-+.\deE]+)[ ,]+([-+.\deE]+)\s*\)$/u.exec(transform);
  if (!match) return undefined;
  const x = Number(match[1]);
  const y = Number(match[2]);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : undefined;
}

/**
 * Dagre reserves the middle routing point for an edge's label. Mermaid's final
 * clipped/curved-path pass can move it away from that slot and pile parallel
 * labels together. Restore the reserved positions, without rerouting any edge
 * or changing diagram source. Unrecognised renderer output is left untouched.
 */
export function restoreFlowchartLabelSlots(markup: string, engineering = false): string {
  const document = new DOMParser().parseFromString(markup, "image/svg+xml");
  const svg = document.documentElement;
  if (svg.localName !== "svg" || !svg.classList.contains("flowchart")) return markup;
  const viewBox = (svg.getAttribute("viewBox") ?? "").split(/[ ,]+/u).map(Number);
  if (viewBox.length !== 4 || !viewBox.every(Number.isFinite)) return markup;
  let [left, top, width, height] = viewBox as [number, number, number, number];
  let right = left + width;
  let bottom = top + height;
  let changed = false;
  if (engineering) {
    const nodes = new Map<string, Element>();
    for (const node of svg.querySelectorAll("g.node")) {
      const key = /(?:^|-)flowchart-(.+)-\d+$/u.exec(node.id)?.[1];
      if (key) nodes.set(key, node);
      for (const rect of node.querySelectorAll("rect.label-container")) {
        if (!Number(rect.getAttribute("rx"))) {
          rect.setAttribute("rx", "8");
          rect.setAttribute("ry", "8");
        }
      }
    }
    for (const label of svg.querySelectorAll("g.edgeLabels g.label[data-id]")) {
      const target = /^L_[^_]+_([^_]+)_\d+$/u.exec(
        label.getAttribute("data-id") ?? "",
      )?.[1];
      const value = label.textContent?.trim() ?? "";
      const branch = /^(是|yes|通过|成功|true|合格)$/iu.test(value)
        ? "yes"
        : /^(否|no|失败|false|不合格)$/iu.test(value)
          ? "no"
          : null;
      if (target && branch) nodes.get(target)?.setAttribute("data-branch", branch);
    }
    // Scope these overrides too: the enlarged viewer shares the app document.
    svg.setAttribute("data-engineering", "true");
    const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
    style.textContent = `
      svg[data-engineering] .node rect { stroke-width:1.25px!important }
      svg[data-engineering] .node polygon { fill:var(--flow-choice,#fcf0dc)!important;stroke:var(--flow-choice-line,#bd8b48)!important }
      svg[data-engineering] [data-branch=yes] rect { fill:var(--flow-yes,#eaf1ff)!important;stroke:#618bdc!important }
      svg[data-engineering] [data-branch=no] rect { fill:var(--flow-no,#f3effd)!important;stroke:#9882cc!important }
      svg[data-engineering] .flowchart-link { stroke-width:1.45px!important;stroke-linejoin:round!important }
      svg[data-engineering] .edgeLabel foreignObject { overflow:visible }
      svg[data-engineering] .edgeLabel .labelBkg { background:transparent!important }
      svg[data-engineering] .edgeLabel p {background:var(--diagram-label,#fff)!important;border-radius:3px;box-shadow:0 0 0 3px var(--diagram-label,#fff)}
    `;
    svg.append(style);
    changed = true;
  }

  for (const layer of svg.querySelectorAll("g.edgeLabels")) {
    const paths = layer.parentElement?.querySelector(":scope > g.edgePaths");
    if (!paths) continue;
    for (const label of layer.children) {
      const inner = label.querySelector("g.label[data-id]");
      const bounds = inner?.querySelector("foreignObject");
      if (!inner || !bounds || !inner.textContent?.trim()) continue;
      const path = [...paths.children].find(
        (candidate) =>
          candidate.classList.contains("flowchart-link") &&
          candidate.getAttribute("data-id") === inner.getAttribute("data-id"),
      );
      const encoded = path?.getAttribute("data-points");
      if (!encoded) continue;
      let points: unknown;
      try {
        points = JSON.parse(atob(encoded));
      } catch {
        continue;
      }
      if (!Array.isArray(points) || points.length < 3 || points.length % 2 === 0) continue;
      const point: unknown = points[Math.floor(points.length / 2)];
      if (
        !point ||
        typeof point !== "object" ||
        !("x" in point) ||
        !("y" in point) ||
        typeof point.x !== "number" ||
        typeof point.y !== "number" ||
        !Number.isFinite(point.x) ||
        !Number.isFinite(point.y)
      )
        continue;
      const offset = translation(inner);
      const labelWidth = Number(bounds.getAttribute("width"));
      const labelHeight = Number(bounds.getAttribute("height"));
      if (
        !offset ||
        !(labelWidth > 0) ||
        !(labelHeight > 0) ||
        !Number.isFinite(labelWidth) ||
        !Number.isFinite(labelHeight)
      )
        continue;
      let ancestor: Element | null = layer;
      let x = point.x + offset.x;
      let y = point.y + offset.y;
      while (ancestor && ancestor !== svg) {
        const transform = translation(ancestor);
        if (!transform) break;
        x += transform.x;
        y += transform.y;
        ancestor = ancestor.parentElement;
      }
      if (ancestor !== svg) continue;

      const prev = points[Math.floor(points.length / 2) - 1];
      const next = points[Math.floor(points.length / 2) + 1];
      // A short branch name reads above a horizontal segment. Keep the
      // renderer's reserved slot for vertical edges or multi-line labels.
      const lift =
        engineering &&
        labelHeight <= 26 &&
        prev?.y === next?.y &&
        Math.abs(prev?.x - next?.x) > labelWidth + 16
          ? labelHeight / 2 + 2
          : 0;
      y -= lift;
      label.setAttribute("transform", `translate(${point.x}, ${point.y - lift})`);
      left = Math.min(left, x - 8);
      top = Math.min(top, y - 8);
      right = Math.max(right, x + labelWidth + 8);
      bottom = Math.max(bottom, y + labelHeight + 8);
      changed = true;
    }
  }
  if (!changed) return markup;
  width = right - left;
  height = bottom - top;
  svg.setAttribute("viewBox", `${left} ${top} ${width} ${height}`);
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  return new XMLSerializer().serializeToString(svg);
}

async function mermaidApi() {
  const module = await import("mermaid");
  const mermaid = module.default;
  if (!initialized) {
    mermaid.initialize({
      startOnLoad: false,
      // Base derives participant/node colors from our palette. Neutral keeps
      // independent grayscale defaults even when primaryColor is overridden.
      theme: "base",
      securityLevel: "strict",
      flowchart: { htmlLabels: true, useMaxWidth: false },
      themeCSS: labelStyles,
      themeVariables: {
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif',
        primaryColor: "#edf4ff",
        primaryBorderColor: "#7293bf",
        primaryTextColor: "#1c4273",
        lineColor: "#586b83",
        secondaryColor: "#f6f7f9",
        tertiaryColor: "#ffffff",
      },
    });
    initialized = true;
  }
  return mermaid;
}

export function hasMermaidRender(source: string): boolean {
  return svgCache.has(source);
}

// Mermaid injects and removes a stylesheet during measurement. Inside a
// long note this can force WebKit to restyle tens of thousands of nodes.
// The pinned getDiagramElement patch lets the default Dagre renderer find
// its SVG inside the measurement root. Custom markers, directives and other
// renderers may use document-wide ID lookups and keep the normal path.
function createFlowchartHost(id: string, input: string) {
  const source = input.startsWith(engineeringHeader)
    ? input.slice(engineeringHeader.length)
    : input.startsWith(sketchHeader)
      ? input.slice(sketchHeader.length)
      : input;
  if (
    !/^\s*(?:flowchart|graph)\s/u.test(source) ||
    /%%\{|\b(?:classDef|style|linkStyle|click|stroke)\b/iu.test(source)
  )
    return;
  const host = document.createElement("div");
  host.id = "measure-" + id;
  host.style.cssText =
    "position:fixed;inset:0;visibility:hidden;pointer-events:none;contain:strict";
  const container = document.createElement("div");
  host.attachShadow({ mode: "open" }).append(container);
  document.body.append(host);
  return { host, container };
}

export function renderMermaidSvg(
  source: string,
  options?: { isolateFlowchart: boolean },
): Promise<string> {
  const cached = svgCache.get(source);
  if (cached) {
    svgCache.delete(source);
    svgCache.set(source, cached);
    return cached.render;
  }

  const rendered = mermaidApi().then(async (mermaid) => {
    // Measure only after the browser has settled its font metrics. Environments
    // without the Font Loading API (including DOM tests) need no extra barrier.
    await document.fonts?.ready;
    const id = `markdown-workspace-mermaid-${renderCounter++}`;
    const measurement = options?.isolateFlowchart
      ? createFlowchartHost(id, source)
      : undefined;
    let result;
    try {
      result = measurement
        ? await mermaid.render(id, source, measurement.container)
        : await mermaid.render(id, source);
    } finally {
      measurement?.host.remove();
    }
    // User-selected layout engines own their label placement. Do not apply
    // the default Dagre workaround to explicit frontmatter/init overrides.
    if (/\b(?:layout|defaultRenderer)["']?\s*:/u.test(source)) return result.svg;
    return restoreFlowchartLabelSlots(result.svg, source.startsWith(engineeringHeader));
  });

  if (source.length > maxDiagramChars) return rendered;
  const entry = { render: rendered, chars: source.length };
  svgCache.set(source, entry);
  cacheChars += entry.chars;
  trimCache();
  // Clearing or evicting an in-flight request also drops its budget. Its
  // completion must not charge (or evict) a newer render of the same source.
  void rendered.then(
    (svg) => {
      if (svgCache.get(source) !== entry) return;
      if (entry.chars + svg.length > maxDiagramChars) return forget(source);
      entry.chars += svg.length;
      cacheChars += svg.length;
      trimCache();
    },
    () => {
      if (svgCache.get(source) === entry) forget(source);
    },
  );
  return rendered;
}

export function clearMermaidRenderCache(): void {
  svgCache.clear();
  cacheChars = 0;
}
