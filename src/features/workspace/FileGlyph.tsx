import type { CSSProperties } from "react";
import type { WorkspaceNode } from "../../infrastructure/tauri/desktopAdapter";

function fileSymbol(kind: WorkspaceNode["kind"], name: string) {
  if (kind === "markdown" || kind === "image") return kind;
  if (kind === "other")
    return /\.(?:zip|rar|tar|gz|7z)$/iu.test(name) ? "archive" : "other";
  if (kind === "office") {
    if (/\.pdf$/iu.test(name)) return "pdf";
    if (/\.(?:xlsx?|ods)$/iu.test(name)) return "sheet";
    if (/\.(?:pptx?|odp)$/iu.test(name)) return "slides";
    return "document";
  }
  if (/\.(?:csv|tsv)$/iu.test(name)) return "sheet";
  if (/\.(?:txt|log)$/iu.test(name)) return "text";
  if (/\.(?:yaml|yml|jsonc?|toml|properties|conf|cfg|env|ini)$/iu.test(name))
    return "config";
  return "code";
}

// The outline and the interior mark both identify the type at small sizes.
const fileMarks = {
  markdown: "M4.5 12.7V7.3L7 10l2.5-2.7v5.4M14 7.3v5.4m-2-2 2 2 2-2",
  text: "M6.5 8h4m-4 3h7m-7 3h7",
  code: "m8.3 9-3 2.7 3 2.7m3.4-5.4 3 2.7-3 2.7",
  config: "M6 9h2m2.5 0H14M6 13.5h4.5m2.5 0h1M9 7.8v2.4m3 2.1v2.4",
  archive: "M9 3h1M10 5h1M9 7h1M10 9h1M9 11h1m-1 2h2v2H9z",
  pdf: "M6 14c3-1 6-8 4-8s.6 7 4 7c1.6 0 1-2-1-2-5 0-9 3-7 3Z",
  document: "M6 10l1.8 4 2.2-4 2.2 4 1.8-4",
  sheet: "M2.5 7.6h15M2.5 12.4h15M8 4v12.5",
  slides: "M3 4h14v10H3zM1.8 4h16.4M10 14v3m-3 0h6M7 11V9m3 2V7m3 4V8",
  image: "M2.5 13l4-4 3 3 3.5-3.5 4.5 4.5M7.5 7a1.2 1.2 0 1 1-2.4 0 1.2 1.2 0 0 1 2.4 0Z",
  other: "",
};

const languageMarks = {
  java: [
    "#b75233",
    "M3 9h11v2a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5zm11 1h1a2 2 0 1 1 0 4h-2M6.5 6.5c-2-2 3-2 1-5M10 6.5c-1-1 2-2 1-4M3 18h12",
  ],
  xml: ["#a76316", "m6 5-4.5 5L6 15m8-10 4.5 5-4.5 5m-2-12L8 17"],
  json: [
    "#987022",
    "M7 3C2 3 7 10 2 10c5 0 0 7 5 7m6-14c5 0 0 7 5 7-5 0 0 7-5 7M10 8v.2M10 12v.2",
  ],
  sql: [
    "#34749a",
    "M3 5a7 3 0 1 1 14 0 7 3 0 1 1-14 0v10a7 3 0 0 0 14 0V5M3 10a7 3 0 0 0 14 0",
  ],
  yaml: ["#875595", "M3 3v10q0 2 2 2h3M3 7h5m1-2h8v4H9zm0 8h8v4H9z"],
} as const;
const languageLabels: Record<string, string> = {
  py: "Py",
  ts: "TS",
  tsx: "Tx",
  js: "JS",
  jsx: "Jx",
  go: "Go",
  rs: "Rs",
  css: "#",
  vue: "V",
  kt: "Kt",
  c: "C",
  cpp: "C+",
  sh: "$_",
  html: "</>",
  swift: "Sw",
  cs: "C#",
  php: "php",
  rb: "Rb",
  toml: "T",
  properties: "≡",
};
function languageIcon(name: string) {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  const type = ext === "yml" ? "yaml" : ext === "jsonc" ? "json" : ext;
  if (Object.hasOwn(languageMarks, type)) {
    const [color, mark] = languageMarks[type as keyof typeof languageMarks];
    return (
      <svg
        aria-hidden="true"
        data-symbol={type}
        viewBox="0 0 20 20"
        fill="none"
        style={{ "--glyph-ink": color } as CSSProperties}
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={mark} />
      </svg>
    );
  }
  if (!Object.hasOwn(languageLabels, type)) return null;
  return (
    <svg aria-hidden="true" data-symbol={type} viewBox="0 0 20 20">
      <text
        x="10"
        y="14"
        fontWeight="700"
        fontSize={languageLabels[type]?.length === 3 ? 9 : 12}
        textAnchor="middle"
        fill="currentColor"
      >
        {languageLabels[type]}
      </text>
    </svg>
  );
}

export function FileGlyph({
  node,
}: {
  readonly node?: Pick<WorkspaceNode, "name" | "kind">;
}) {
  if (node?.kind === "text") {
    const icon = languageIcon(node.name);
    if (icon) return icon;
  }
  const symbol = node ? fileSymbol(node.kind, node.name) : "markdown";
  const wide = symbol === "sheet" || symbol === "image" || symbol === "markdown";
  return (
    <svg
      aria-hidden="true"
      data-symbol={symbol}
      viewBox="0 0 20 20"
      stroke="currentColor"
      fill="none"
      strokeWidth="1.35"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {wide ? (
        <rect x="1.5" y="3.3" width="17" height="13.4" rx="2.3" />
      ) : (
        symbol !== "slides" && (
          <path d="M5 1.7h6.5l4.8 4.8v10.3q0 1.5-1.5 1.5H5q-1.5 0-1.5-1.5V3.2q0-1.5 1.5-1.5ZM11.5 2v4.5H16" />
        )
      )}
      {fileMarks[symbol] && <path d={fileMarks[symbol]} />}
    </svg>
  );
}
