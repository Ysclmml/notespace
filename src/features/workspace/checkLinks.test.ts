import { expect, it, vi } from "vitest";
import { DemoDesktopAdapter } from "../../infrastructure/tauri/desktopAdapter";
import { checkLinks } from "./checkLinks";

it("checks local Markdown and images without probing examples, remote URLs or YAML", async () => {
  const adapter = new DemoDesktopAdapter();
  const inspect = vi.spyOn(adapter, "inspectDocuments").mockImplementation(async (paths) =>
    paths.map((path) => ({
      path,
      status: path.endsWith("a b.md") ? "present" : "missing",
    })),
  );
  const text = [
    "---",
    "key: '[ignore](i.md)'",
    "---",
    "# First",
    "[good](a%20b.md#anchor)",
    "\x60[code](a.md)\x60",
    "$[math](m.md)$",
    "~~~",
    "![](fake.jpg)",
    "~~~",
    "[web](https://example.org/test.md)",
    "![](img/missing.png)",
    "[skip](file://host/a.md)",
    "[gone](../b.md)",
  ].join("\n");
  const result = await checkLinks(
    adapter,
    "/notes/chapter/start.md",
    text,
    true,
    "/notes",
    [],
    new AbortController().signal,
  );
  expect(inspect).toHaveBeenCalledExactlyOnceWith([
    "/notes/chapter/a b.md",
    "/notes/chapter/img/missing.png",
    "/notes/b.md",
  ]);
  expect(result.links.map((l) => [l.line, l.column, l.dirty])).toEqual([
    [12, 5, true],
    [14, 8, true],
  ]);
  expect(result.checked).toBe(3);
});
