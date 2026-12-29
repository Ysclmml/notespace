import { afterEach, expect, it } from "vitest";
import { enable, enabled, rememberPrevious, retain } from "./versions";

afterEach(() => enable(false));

it("enforces version retention by age, file, total count and bytes", () => {
  const now = 20000000000;
  const rows = Array.from({ length: 220 }, (_, id) => ({
    id,
    date: now - id,
    path: id + ".md",
    bytes: 200,
  }));
  expect(retain(rows, now)).toEqual(rows.slice(0, 200));
  expect(
    retain(
      rows.map((r) => ({ ...r, path: "a.md" })),
      now,
    ).map((r) => r.id),
  ).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  expect(
    retain(
      rows.map((r) => ({ ...r, bytes: 4 * 1024 * 1024 })),
      now,
    ),
  ).toHaveLength(8);
  expect(retain(rows, now + 30 * 86400000)).toEqual(rows.slice(0, 1));
});
it("leaves drafts, clean files, code and opted-out users outside version storage", async () => {
  const data = { kind: "markdown" as const, path: "/a.md", dirty: true, savedText: "旧稿" };
  expect(enabled()).toBe(false);
  await rememberPrevious(data);
  enable(true);
  await rememberPrevious({ ...data, path: "untitled://a.md" });
  await rememberPrevious({ ...data, dirty: false });
  await rememberPrevious({ ...data, kind: "text" });
  await expect(
    rememberPrevious({ ...data, savedText: "中".repeat(2 * 1024 * 1024 + 1) }),
  ).rejects.toThrow("limit");
});
