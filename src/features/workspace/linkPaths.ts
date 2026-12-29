export function relative(source: string, target: string) {
  const a = source.split("/").slice(0, -1);
  const b = target.split("/");
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  return "../".repeat(a.length - i) + b.slice(i).join("/");
}

// Encode delimiters that would change a Markdown destination or its fragment.
// Keep non-ASCII names readable unless the original used encoded Unicode.
export function encodePath(path: string, encoded: boolean) {
  return path
    .split("/")
    .map((part, i) => {
      if (i === 0 && /^[a-z]:$/iu.test(part)) return part;
      const escape = (s: string) =>
        encodeURIComponent(s).replace(
          /[!'()*]/gu,
          (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase(),
        );
      return encoded
        ? escape(part)
        : part.replace(/[\s"#$%&'()*<>?[\\\]^\x60{|}]/gu, escape);
    })
    .join("/");
}

export function relativeLink(source: string, target: string) {
  const from = source.replaceAll("\\", "/"),
    to = target.replaceAll("\\", "/");
  if (
    /^[a-z]:\//iu.test(to) &&
    from.slice(0, 2).toLowerCase() !== to.slice(0, 2).toLowerCase()
  )
    return "file:///" + encodePath(to, true);
  const result = relative(from, to);
  return (/^[^/]+:/u.test(result) ? "./" : "") + encodePath(result, false);
}
