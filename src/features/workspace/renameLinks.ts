import { frontMatter } from "../editor/frontMatter";
import { parse, postprocess, preprocess } from "micromark";
import { gfm } from "micromark-extension-gfm";
import { math } from "micromark-extension-math";
import { decodeString } from "micromark-util-decode-string";
import type { LinkEdit } from "./linkEdits";
import { applyLinkEdits } from "./linkEdits";
import { encodePath, relative, relativeLink } from "./linkPaths";

export interface RenameTarget {
  from: string;
  /** Inspect local file destinations without changing any text. */
  inspectOnly?: boolean;
  classifyImages?: boolean;
  mention?: string;
  /** Omit the destination for read-only incoming reference lookups. */
  to?: string;
  directory: boolean;
  markdown: readonly string[];
}

const slash = (path: string) => path.replaceAll("\\", "/");
const md = /\.(?:md|markdown)$/iu;
const drive = /^[a-z]:\//iu;
const key = (path: string) => (drive.test(path) ? path.toLowerCase() : path);

function normalize(path: string) {
  const prefix = /^(?:demo:\/\/[^/]+|[a-z]:)/iu.exec(path)?.[0] ?? "";
  const parts: string[] = [];
  for (const part of path.slice(prefix.length).split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return prefix + "/" + parts.join("/");
}

export function linkRewriter(target: RenameTarget) {
  const from = slash(target.from),
    to = slash(target.to ?? target.from);
  const moved = (path: string) =>
    key(path) === key(from) || (target.directory && key(path).startsWith(key(from) + "/"))
      ? to + path.slice(from.length)
      : path;
  const markdown = new Map(target.markdown.map((p) => [key(slash(p)), slash(p)]));
  const lookup = (p: string) => {
    if (md.test(p)) return markdown.get(key(p));
    if (/\.[^/]+$/u.test(p)) return;
    return markdown.get(key(p + ".md")) ?? markdown.get(key(p + "/index.md"));
  };

  function replace(source: string, root: string, raw: string) {
    const pathPart = raw.split(/[?#]/u, 1)[0]!;
    if (!pathPart) return;
    const literal = decodeString(pathPart);
    if (literal.includes("#") || literal.includes("?")) return;
    let decoded: string;
    const uri = /^file:/iu.test(literal);
    try {
      if (uri) {
        const url = new URL(literal);
        if (url.hostname && url.hostname !== "localhost") return;
        decoded = decodeURIComponent(url.pathname).replace(/^\/([a-z]:\/)/iu, "$1");
      } else decoded = decodeURIComponent(literal);
    } catch {
      return;
    }
    const path = slash(decoded);
    if (
      !path ||
      path.startsWith("//") ||
      (/^[a-z][a-z\d+.-]*:/iu.test(path) && !drive.test(path))
    )
      return;
    const absolute = uri || path.startsWith("/") || drive.test(path);
    const direct = normalize(
      absolute ? path : source.slice(0, source.lastIndexOf("/") + 1) + path,
    );
    if (target.inspectOnly) {
      if (uri || /\.[^/]+$/u.test(path.split("/").at(-1) ?? "")) return direct;
      return (
        lookup(direct) ?? (absolute ? lookup(normalize(root + "/" + path)) : undefined)
      );
    }
    const found = lookup(direct);
    const rooted =
      !found && !uri && path.startsWith("/")
        ? lookup(normalize(root + "/" + path))
        : undefined;
    const old = found ?? rooted ?? direct;
    if (target.to === undefined) return key(old) === key(from) ? raw : undefined;
    const next = moved(old);
    const newSource = moved(source);
    const relocating =
      !target.directory &&
      source !== newSource &&
      source.slice(0, source.lastIndexOf("/")) !==
        newSource.slice(0, newSource.lastIndexOf("/"));
    if (old === next && (absolute || !relocating)) return;
    // A sibling relative reference inside the same renamed subtree stays valid.
    if (!absolute) {
      const rebased = normalize(newSource.slice(0, newSource.lastIndexOf("/") + 1) + path);
      if (
        rebased === next ||
        (!md.test(path) &&
          (rebased + ".md" === next ||
            (rebased + "/index.md" === next && !markdown.has(key(rebased + ".md")))))
      )
        return;
    }
    let result: string;
    if (uri) result = "file://" + (drive.test(next) ? "/" : "") + encodePath(next, true);
    else {
      const rel = absolute
        ? rooted
          ? next.slice(root.replace(/\/$/u, "").length)
          : next
        : relative(newSource, next);
      const prefix =
        !absolute && path.startsWith("./") && !rel.startsWith("../") ? "./" : "";
      result = prefix + encodePath(rel, /%[c-f][\da-f]/iu.test(pathPart));
      if (relocating && path.endsWith("/") && !found && !result.endsWith("/"))
        result += "/";
    }
    const out = result + raw.slice(pathPart.length);
    return out === raw ? undefined : out;
  }

  if (target.mention) {
    const name = target.mention;
    return (_source: string, _root: string, text: string) => plainMentions(text, name);
  }
  return (source: string, root: string, text: string) =>
    destinationEdits(
      text,
      (raw) => replace(slash(source), slash(root), raw),
      target.classifyImages,
    );
}

export function copiedMarkdown(source: string, destination: string, text: string) {
  const from = slash(source);
  const to = slash(destination);
  if (from === to || from.startsWith("untitled://") || to.startsWith("untitled://"))
    return text;
  const dir = from.slice(0, from.lastIndexOf("/") + 1);
  const edits = destinationEdits(text, (raw) => {
    const path = raw.split(/[?#]/u, 1)[0]!;
    if (/^(?:[a-z][a-z\d+.-]*:|[/\\])/iu.test(path)) return;
    let target = from;
    if (path) {
      if (dir === to.slice(0, to.lastIndexOf("/") + 1)) return;
      try {
        const decoded = slash(decodeURIComponent(decodeString(path)));
        if (!decoded || decoded.startsWith("/") || /^[a-z][a-z\d+.-]*:/iu.test(decoded))
          return;
        target = normalize(dir + decoded);
      } catch {
        return;
      }
    }
    const link = relativeLink(to, target);
    return (
      (link || "./") +
      (path.endsWith("/") && !link.endsWith("/") ? "/" : "") +
      raw.slice(path.length)
    );
  });
  return edits.length ? applyLinkEdits(text, edits) : text;
}

function destinationEdits(
  text: string,
  replace: (raw: string) => string | undefined,
  classifyImages = false,
): LinkEdit[] {
  if (!text.includes("]") && !text.includes("<")) return [];
  // micromark strips a leading BOM from its offset coordinates.
  const bom = frontMatter(text).length || (text.charCodeAt(0) === 0xfeff ? 1 : 0);
  const events = postprocess(
    parse({ extensions: [gfm(), math()] })
      .document()
      .write(preprocess()(text.slice(bom), "utf8", true)),
  );
  const edits: LinkEdit[] = [];
  let imageDepth = 0;
  for (const [event, token] of events) {
    if (classifyImages && token.type === "image") imageDepth += event === "enter" ? 1 : -1;
    if (
      event !== "enter" ||
      ![
        "resourceDestinationString",
        "definitionDestinationString",
        "autolinkProtocol",
      ].includes(token.type)
    )
      continue;
    const start = token.start.offset + bom,
      end = token.end.offset + bom;
    const before = text.slice(start, end);
    const after = replace(before);
    if (after !== undefined) {
      const role =
        token.type === "definitionDestinationString"
          ? "definition"
          : imageDepth && token.type === "resourceDestinationString"
            ? "image"
            : "link";
      edits.push(
        classifyImages
          ? { start, end, before, after, role }
          : { start, end, before, after },
      );
    }
  }
  return edits;
}

// Worker-only, explicitly requested. Mentions are never fed to rename writes.
function plainMentions(text: string, name: string): LinkEdit[] {
  const offset = frontMatter(text).length || (text.charCodeAt(0) === 0xfeff ? 1 : 0);
  const events = postprocess(
    parse({ extensions: [gfm(), math()] })
      .document()
      .write(preprocess()(text.slice(offset), "utf8", true)),
  );
  const matches: LinkEdit[] = [];
  const needle = new RegExp(name.replace(/[.*+?^$(){}|[\]\\]/gu, "\\$&"), "giu");
  const skip = new Set([
    "link",
    "image",
    "autolink",
    "literalAutolink",
    "atxHeading",
    "setextHeading",
    "definition",
    "codeText",
    "htmlFlow",
    "mathText",
    "codeFenced",
    "codeIndented",
  ]);
  let depth = 0;
  for (const [kind, token] of events) {
    if (skip.has(token.type)) depth += kind === "enter" ? 1 : -1;
    if (depth || kind !== "enter" || token.type !== "data") continue;
    const base = offset + token.start.offset;
    const data = text.slice(base, offset + token.end.offset);
    for (const hit of data.matchAll(needle)) {
      const start = base + hit.index,
        end = start + hit[0].length;
      if (
        (/^\w/u.test(name) && /\w/u.test(text[start - 1] ?? "")) ||
        (/\w$/u.test(name) && /\w/u.test(text[end] ?? ""))
      )
        continue;
      matches.push({ start, end, before: hit[0], after: hit[0] });
      if (matches.length === 201) return matches;
    }
  }
  return matches;
}
