import { expect, it, vi } from "vitest";
import { DemoDesktopAdapter } from "../../infrastructure/tauri/desktopAdapter";
import { inspectImages, canCollect, collectionPlan } from "./imageInventory";

function create() {
  const inspectDocuments = vi.fn(async (paths: readonly string[]) =>
    paths.map((path) => ({
      path,
      status: path.includes("lost") ? ("missing" as const) : ("present" as const),
    })),
  );
  const adapter = Object.assign(new DemoDesktopAdapter(), { inspectDocuments });
  return { adapter, inspectDocuments };
}

it("groups local targets, preserves links and definitions, skips code, front matter and remote destinations", async () => {
  const { adapter, inspectDocuments } = create();
  const text = [
    "---",
    "desc: ![a](skip.jpg)",
    "---",
    "",
    '![甲](img/a%20b.png "title") [普通](img/a%20b.png)',
    "![乙](./img/a%20b.png?size=3#part) ![缺失](lost.jpg)",
    "![引用][id] ![外链](https://example.org/img.png) `![c](skip.jpg)`",
    "",
    "[id]: img/a%20b.png",
    "",
  ].join("\r\n");
  const note = { path: "/w/a.md", text };
  const others = [
    { path: "/w/dir/b.md", text: "![共享](../img/a%20b.png) [图](../img/a%20b.png)" },
  ];
  const { images } = await inspectImages(
    note,
    others,
    adapter,
    new AbortController().signal,
  );
  expect(inspectDocuments).toHaveBeenCalledExactlyOnceWith([
    "/w/img/a b.png",
    "/w/lost.jpg",
  ]);
  expect(images[0]?.shared).toEqual(["/w/dir/b.md"]);
  expect(images[0]?.links.map((l) => l.role)).toEqual([
    "image",
    "link",
    "image",
    "definition",
  ]);
  expect(canCollect(images[0]!, "/w/img/")).toBe(false);
  expect(canCollect(images[1]!, "/w/img")).toBe(false);
  expect(canCollect(images[0]!, "/w/other")).toBe(true);
  expect(collectionPlan(note, [images[0]!], ["new.png"]).after).toBe(
    text.replace("](img/a%20b.png ", "](new.png ").replace("./img/a%20b.png?", "new.png?"),
  );
  expect(() => collectionPlan(note, [images[0]!], [])).toThrow();
  expect(() => collectionPlan(note, [images[0]!], ["https://example.org/a.png"])).toThrow();
  expect(() =>
    collectionPlan({ ...note, text: "changed" }, [images[0]!], ["new.png"]),
  ).toThrow();
});

it("bounds open note scans, file inspection batches and cancellation", async () => {
  const { adapter, inspectDocuments } = create();
  const note = {
    path: "/w/main.md",
    text: Array.from({ length: 129 }, (_, i) => "![a](" + i + ".png)").join("\n"),
  };
  const others = Array.from({ length: 22 }, (_, i) => ({
    path: "/w/" + i + ".md",
    text: "![a](1.png)",
  }));
  const abort = new AbortController();
  const report = await inspectImages(note, others, adapter, abort.signal);
  expect(report.images[1]?.shared).toHaveLength(20);
  expect(report.skipped).toBe(2);
  expect(inspectDocuments.mock.calls.map(([paths]) => paths.length)).toEqual([128, 1]);
  abort.abort();
  await expect(inspectImages(note, [], adapter, abort.signal)).rejects.toThrow();
  expect(inspectDocuments).toHaveBeenCalledTimes(2);
});
