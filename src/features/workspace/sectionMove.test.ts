import { expect, it } from "vitest";
import { sectionMove, planSectionMove } from "./sectionMove";
it("swaps siblings only, including child sections, without disturbing the front matter, fences or EOF", () => {
  const a = "## A\r\n\r\n### detail\r\n\r\n~~~js\r\n## fake\r\n~~~",
    b = "## B\r\n\r\nend";
  const head = "\ufeff---\r\nx: 5\r\n---\r\n\r\n# 文档\r\n\r\n";
  const text = head + a + "\r\n\r\n" + b;
  expect(sectionMove(text, 1, 1)?.after).toBe(head + b + "\r\n\r\n" + a);
  expect(sectionMove(text, 3, -1)?.after).toBe(head + b + "\r\n\r\n" + a);
  expect(sectionMove(text, 2, 1)).toBeUndefined();
  expect(sectionMove(text, 1, -1)).toBeUndefined();
  expect(sectionMove("## A\n\n## A", 0, 1)).toBeUndefined();
  expect(sectionMove("# A\n\n## Nested\n\n# B\n\n[a]: url", 0, 1)).toBeUndefined();
  expect(sectionMove("# A\n\n- list\n  # Nested\n\n# B", 0, 1)).toBeUndefined();
});

it("supports a different parent and unaffected definitions, but does not move definitions or change unrelated hierarchy", () => {
  const text =
    "# 项目\n\n## 甲\n\n### A\n\n### B\n\n## 乙\n\n### C\n\n## 附录\n\n[ref]: ./other.md\n\n[^1]: 注释";
  const plan = planSectionMove(text, 2, 5, true);
  if (typeof plan === "string") throw Error(plan);
  expect(plan.after).toBe(
    text.replace("### A\n\n", "").replace("## 附录", "### A\n\n## 附录"),
  );
  expect(plan.after.slice(plan.position(text.indexOf("### A")))).toMatch(/^### A/);
  expect(planSectionMove(text, 4, 6, true)).toBe("definition");
  expect(planSectionMove(text, 4, 2, false)).toBe("boundary");
  expect(planSectionMove(text, 5, 2, false)).toMatchObject({ first: 2, second: 5 });
  expect(planSectionMove(text.replace("### C", "### A"), 2, 5, true)).toBe("duplicate");
});
