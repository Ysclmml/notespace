// Word often exports lists as styled paragraphs rather than <li>. Only
// consume an explicit marker; ordinary paragraphs beginning with numbers stay intact.
function restoreOfficeLists(root: DocumentFragment) {
  const stack: { level: number; list: HTMLUListElement | HTMLOListElement }[] = [];
  let last: Element | undefined;
  let listId: string | undefined;
  let changed = false;
  for (const p of root.querySelectorAll("p")) {
    const style = p.getAttribute("style") ?? "";
    const marker = p.querySelector<HTMLElement>('span[style*="mso-list" i]');
    const level = Number(/mso-list\s*:[^;]*\blevel(\d+)/i.exec(style)?.[1]);
    if (
      !marker ||
      !level ||
      level > 9 ||
      !/mso-list\s*:\s*ignore/i.test(marker.getAttribute("style") ?? "")
    )
      continue;
    const label = marker.textContent?.trim() ?? "";
    const number = /^(\d{1,8})[.)、]$/.exec(label);
    if (!number && !/^[·•○●▪\uf0b7\uf0a7\-o]$/.test(label)) continue;
    const tag = number ? "ol" : "ul";
    const id = /mso-list\s*:\s*(l\d+)\s+level\d+\s+(lfo\d+)/i.exec(style);
    const currentId = id && id[1] + ":" + id[2];
    if (!last || last !== p.previousElementSibling || (currentId && currentId !== listId))
      stack.length = 0;
    listId = currentId ?? undefined;
    while (stack.length && stack.at(-1)!.level > level) stack.pop();
    if (stack.at(-1)?.level === level && stack.at(-1)?.list.localName !== tag) stack.pop();
    const previous = stack.at(-1);
    if (
      previous?.level === level &&
      number &&
      previous.list.localName === "ol" &&
      (previous.list as HTMLOListElement).start + previous.list.children.length !==
        Number(number[1])
    )
      stack.pop();
    if (stack.at(-1)?.level !== level) {
      const list = document.createElement(tag);
      if (number && number[1] !== "1") list.setAttribute("start", number[1]!);
      const parent = stack.at(-1)?.list.lastElementChild;
      if (parent) parent.append(list);
      else p.before(list);
      stack.push({ level, list });
    }
    marker.remove();
    const li = document.createElement("li");
    while (p.firstChild) li.appendChild(p.firstChild);
    stack.at(-1)!.list.append(li);
    last = stack[0]!.list;
    p.remove();
    changed = true;
  }
  return changed;
}

// Prepare only markup that the editor's schema cannot read as-is. A template
// keeps copied images, scripts and custom elements inert while inspecting it.
export function normalizeRichPaste(html: string, cell: boolean) {
  if (
    !/katex|<img\b|<math\b|<pre\b|mso-list|msoheading|mso-outline-level|<button\b|<script\b|<style\b|<mjx-container\b/i.test(
      html,
    )
  )
    return;
  const root = document.createElement("template");
  root.innerHTML = html;
  const fragment = root.content;
  let changed = !cell && /mso-list/i.test(html) && restoreOfficeLists(fragment);
  if (!cell && /msoheading|mso-outline-level/i.test(html)) {
    for (const p of fragment.querySelectorAll("p")) {
      if (p.closest("th,td,pre,li,[data-pm-slice]")) continue;
      const level =
        /(?:^|\s)MsoHeading([1-6])(?:\s|$)/i.exec(p.className)?.[1] ??
        /(?:^|;)\s*mso-outline-level\s*:\s*([1-6])\s*(?:;|$)/i.exec(
          p.getAttribute("style") ?? "",
        )?.[1];
      if (!level) continue;
      const heading = document.createElement("h" + level);
      heading.append(...Array.from(p.childNodes));
      p.replaceWith(heading);
      changed = true;
    }
  }
  for (const node of fragment.querySelectorAll("script,style,button")) {
    if (
      node.matches("button") &&
      !/^(?:复制(?:代码|文本)?|copy(?: code| text)?|copied)?$/i.test(
        node.textContent?.trim() ?? "",
      )
    )
      node.replaceWith(node.textContent ?? "");
    else node.remove();
    changed = true;
  }
  // Never turn third-party HTML into a background image request. Keep
  // authored Markdown and internal ProseMirror copies on their usual paths.
  if (!fragment.querySelector("[data-pm-slice]")) {
    for (const img of fragment.querySelectorAll("img")) {
      const src = img.getAttribute("src")?.trim();
      if (!src || !/^(?:https?:)?\/\//i.test(src)) continue;
      const label = img.getAttribute("alt")?.trim() || src;
      if (img.closest("a[href]")) img.replaceWith(label);
      else {
        const link = document.createElement("a");
        link.setAttribute("href", src.startsWith("//") ? "https:" + src : src);
        link.textContent = label;
        img.replaceWith(link);
      }
      changed = true;
    }
  }
  for (const pre of fragment.querySelectorAll("pre")) {
    // Browsers use a single BR as a caret placeholder in an otherwise
    // empty line. Let the neighboring line wrappers supply its two breaks.
    const code = pre.querySelector<HTMLElement>(":scope > code") ?? pre;
    const lines = Array.from(code.children);
    if (
      lines.length &&
      lines.every((line) => line.matches("div,span.line,[data-line]")) &&
      Array.from(code.childNodes).every((n) => n.nodeType === 1 || !n.textContent?.trim())
    ) {
      for (const [i, line] of lines.entries()) {
        if (line.childNodes.length === 1 && line.firstElementChild?.matches("br"))
          line.firstElementChild.remove();
        for (const br of line.querySelectorAll("br")) br.replaceWith("\n");
        // A highlighter may supply literal newlines between wrapped lines.
        // Keep those (including indentation and blank lines) exactly once.
        if (
          i &&
          !lines[i - 1]?.textContent?.endsWith("\n") &&
          !line.textContent?.startsWith("\n") &&
          !(
            line.previousSibling?.nodeType === 3 &&
            line.previousSibling.textContent?.includes("\n")
          )
        )
          line.before("\n");
      }
      // Block wrappers in a pre would split it into a fence and inline marks.
      code.replaceChildren(document.createTextNode(code.textContent ?? ""));
      changed = true;
    }
    for (const br of pre.querySelectorAll("br")) {
      br.replaceWith("\n");
      changed = true;
    }
    if (pre.dataset.language) continue;

    const language =
      code?.dataset.language ||
      code?.dataset.lang ||
      pre.dataset.lang ||
      pre.parentElement?.dataset.language ||
      /(?:^|\s)lang(?:uage)?-([^\s]+)/i.exec(
        (code?.className ?? "") + " " + pre.className,
      )?.[1];
    if (language && /^[\w+#.-]{1,48}$/.test(language)) {
      pre.dataset.language = language;
      changed = true;
    }
  }
  for (const element of fragment.querySelectorAll(".katex, mjx-container, math")) {
    if (!fragment.contains(element) || element.closest("pre,code,[data-type=math_inline]"))
      continue;
    const annotations = element.querySelectorAll(
      'annotation[encoding="application/x-tex" i]',
    );
    const tex =
      annotations.length === 1
        ? annotations[0]?.textContent?.trim()
        : element.matches("math") && !annotations.length
          ? element.getAttribute("alttext")?.trim()
          : null;
    if (!tex || /^\s*\$\$\s*$/mu.test(tex)) return null;

    const display = element.parentElement?.classList.contains("katex-display")
      ? element.parentElement
      : null;
    const block =
      display ||
      element.matches('math[display="block"], mjx-container[display="true"]') ||
      element.querySelector('math[display="block"]');
    const target = display ?? element;
    // Preserve adjacent text even if a site wraps several expressions together.
    if (
      display &&
      Array.from(display.childNodes).some(
        (n) => n !== element && (n.nodeType === 1 || n.textContent?.trim()),
      )
    )
      return null;
    if (element.closest("td,th")) {
      // Spreadsheet import reads textContent. Leave just one literal formula.
      target.replaceWith("$" + tex + "$");
    } else if (block && !cell) {
      const pre = document.createElement("pre");
      pre.dataset.language = "LaTeX";
      pre.textContent = tex;
      const p = target.parentElement;
      if (
        p?.matches("p") &&
        p.childElementCount === 1 &&
        p.textContent?.trim() === target.textContent?.trim()
      )
        p.replaceWith(pre);
      else target.replaceWith(pre);
    } else {
      const span = document.createElement("span");
      span.dataset.type = "math_inline";
      span.dataset.value = tex.replace(/\r?\n/g, " ");
      target.replaceWith(span);
    }
    changed = true;
  }
  // Keep an explicit leading Office heading as a separate block even
  // when pasting in the middle of an existing paragraph.
  const first = fragment.firstElementChild;
  if (
    !cell &&
    changed &&
    first?.matches("h1,h2,h3,h4,h5,h6") &&
    /msoheading|mso-outline-level/i.test(html) &&
    !fragment.querySelector("[data-pm-slice]")
  )
    first.setAttribute("data-pm-slice", "0 0 []");
  return changed ? root.innerHTML : undefined;
}
