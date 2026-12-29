// Only live surfaces may accept an excerpt. A background document must
// never get a second, independent history or a direct disk write.
type Append = (value: string, markdown: string) => boolean;
const handlers = new WeakMap<Element, Append>();
export function installAppend(host: Element, append: Append) {
  handlers.set(host, append);
  return () => handlers.delete(host);
}
export function appendExcerpt(
  host: Element,
  mode: "source" | "visual",
  value: string,
  markdown: string,
) {
  const el = host.querySelector(
    mode === "visual" ? ".visual-markdown-editor" : ".markdown-editor__source-host",
  );
  return !!el && !!handlers.get(el)?.(value, markdown);
}
