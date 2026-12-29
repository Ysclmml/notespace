import { copiedMarkdown } from "../workspace/renameLinks";

// No source paths on the system clipboard. Match only the latest local selection
// with both an opaque marker and its exact Markdown, even for identical filenames.
let recent: { id: string; text: string; source: string } | undefined;
const marker = "data-notespace-copy";

export function markCopiedLinks(
  source: string | undefined,
  text: string,
  html?: HTMLElement,
) {
  if (
    !source ||
    source.startsWith("untitled://") ||
    text.length > 512 * 1024 ||
    !text.includes("]")
  )
    return "";
  const id = Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
  recent = { id, text, source };
  if (html) {
    html.setAttribute(marker, id);
    return "";
  }
  const pre = document.createElement("pre");
  pre.setAttribute(marker, id);
  pre.textContent = text;
  return pre.outerHTML;
}

export function rebaseClipboard(text: string, html: string, target: string | undefined) {
  if (
    !target ||
    !recent ||
    !html.includes(marker) ||
    text.replace(/\r\n/g, "\n") !== recent.text.replace(/\r\n/g, "\n")
  )
    return;
  const template = document.createElement("template");
  template.innerHTML = html;
  if (
    template.content.querySelector("[" + marker + "]")?.getAttribute(marker) !== recent.id
  )
    return;
  if (target === recent.source && !template.content.querySelector("pre[" + marker + "]"))
    return;
  return copiedMarkdown(recent.source, target, text);
}

export async function writeClipboardSelection(text: string, html: string) {
  try {
    if (html && navigator.clipboard?.write && typeof ClipboardItem === "function") {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/plain": new Blob([text], { type: "text/plain" }),
          "text/html": new Blob([html], { type: "text/html" }),
        }),
      ]);
    } else await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
