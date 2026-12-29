export function tableShortcuts(zh: boolean) {
  return [
    [zh ? "上一列、下一列" : "Previous / next column", ["←", "→"]],
    [zh ? "首列、末列" : "First / last column", ["Home", "End"]],
    [zh ? "升序、降序、原始顺序" : "Ascending / descending / original", ["Enter"]],
  ] as const;
}
