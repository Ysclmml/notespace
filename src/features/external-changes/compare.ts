export interface Difference {
  readonly kind: "disk" | "draft";
  readonly line: number;
  readonly text: string;
}

// Trim the common ends before alignment. Bound both work and rendered text for
// large rewrites. When alignment is too expensive, show the two changed ranges.
export function compareLines(disk: string, draft: string) {
  const changes: Difference[] = [];
  if (disk === draft) return { changes, truncated: false, ranges: false };
  if (Math.max(disk.length, draft.length) > 2 * 1024 * 1024)
    return { changes, truncated: true, ranges: true };
  const a = disk.split("\n"),
    b = draft.split("\n");
  let i = 0,
    m = a.length,
    n = b.length;
  while (i < m && i < n && a[i] === b[i]) i++;
  while (m > i && n > i && a[m - 1] === b[n - 1]) {
    m--;
    n--;
  }
  const start = i,
    width = n - i + 1,
    cells = (m - i + 1) * width;
  let j = i,
    truncated = false;
  const add = (kind: Difference["kind"], line: number, value: string) => {
    if (value.length > 800) truncated = true;
    changes.push({
      kind,
      line: line + 1,
      text: (value.length > 800 ? value.slice(0, 800) + "…" : value).replace(/\r$/u, "␍"),
    });
  };
  if (cells > 400000) {
    for (; i < Math.min(m, start + 100); i++) add("disk", i, a[i]!);
    for (; j < Math.min(n, start + 100); j++) add("draft", j, b[j]!);
    return { changes, truncated: truncated || i < m || j < n, ranges: true };
  }
  const lcs = new Uint32Array(cells);
  for (let x = m - 1; x >= start; x--)
    for (let y = n - 1; y >= start; y--) {
      const k = (x - start) * width + y - start;
      lcs[k] =
        a[x] === b[y] ? 1 + lcs[k + width + 1]! : Math.max(lcs[k + 1]!, lcs[k + width]!);
    }
  while ((i < m || j < n) && changes.length < 200) {
    const k = (i - start) * width + j - start;
    if (i < m && j < n && a[i] === b[j]) {
      i++;
      j++;
    } else if (i < m && (j === n || lcs[k + width]! >= lcs[k + 1]!)) {
      add("disk", i, a[i]!);
      i++;
    } else {
      add("draft", j, b[j]!);
      j++;
    }
  }
  return { changes, truncated: truncated || i < m || j < n, ranges: false };
}
