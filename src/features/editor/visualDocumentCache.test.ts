import { Blob as NodeBlob } from "node:buffer";
import { Schema } from "@milkdown/kit/prose/model";
import { expect, it, vi } from "vitest";
import { VisualDocumentCache } from "./visualDocumentCache";

function schema() {
  return new Schema({ nodes: { doc: { content: "text*" }, text: {} } });
}

function documentFor(text: string) {
  const source = schema();
  return source.node("doc", null, source.text(text));
}

it("rehydrates with a new schema only for the same session and exact text", async () => {
  const cache = new VisualDocumentCache();
  const first = documentFor("正文");
  cache.remember("a", "正文", first);
  expect(await cache.get("b", "正文")).toBeUndefined();
  expect(await cache.get("a", "正文 ")).toBeUndefined();
  const second = schema().nodeFromJSON((await cache.get("a", "正文"))!.parsed.value);
  expect(second.type.schema).not.toBe(first.type.schema);
  expect(second.textContent).toBe("正文");
  cache.retain({ a: { text: "修改" } });
  expect(await cache.get("a", "正文")).toBeUndefined();
  cache.remember("a", "正文", first);
  cache.retain({});
  expect(await cache.get("a", "正文")).toBeUndefined();
});

it("evicts equation metrics with the exact source snapshot", async () => {
  const cache = new VisualDocumentCache();
  cache.remember("a", "正文", documentFor("正文"), [], undefined, {
    layout: "layout",
    heights: [["x_{0}", 3.5]],
  });
  const hit = await cache.get("a", "正文");
  expect(hit?.equations?.heights).toEqual([["x_{0}", 3.5]]);
  expect(hit?.references).toBeUndefined();
  cache.retain({ a: { text: "修改" } });
  expect(await cache.get("a", "正文")).toBeUndefined();
});

it("evicts the least recently reused tree and budgets for structure as well as text", async () => {
  const capacity = 4 * JSON.stringify([documentFor("a").toJSON(), []]).length;
  const cache = new VisualDocumentCache(2, capacity);
  for (const id of ["a", "b"]) cache.remember(id, id, documentFor(id));
  expect(await cache.get("a", "a")).toBeDefined();
  cache.remember("c", "c", documentFor("c"));
  expect(await cache.get("b", "b")).toBeUndefined();
  expect(await cache.get("a", "a")).toBeDefined();
  const larger = "x".repeat(32);
  cache.remember("d", larger, documentFor(larger));
  expect(await cache.get("a", "a")).toBeUndefined();
  expect(await cache.get("c", "c")).toBeUndefined();
  expect(await cache.get("d", larger)).toBeDefined();
  const tooLarge = "x".repeat(capacity);
  cache.remember("d", tooLarge, documentFor(tooLarge));
  expect(await cache.get("d", larger)).toBeUndefined();
  expect(await cache.get("d", tooLarge)).toBeUndefined();
});

it("keeps 16 compressed notes, rejects stale reads and releases closed entries", async () => {
  vi.stubGlobal("Blob", NodeBlob);
  const compress = vi.spyOn(Response.prototype, "arrayBuffer");
  try {
    const cache = new VisualDocumentCache(20, 150_000);
    const note = "公式与代码".repeat(8000);
    for (let i = 0; i < 16; i++) {
      const text = note + i;
      cache.remember(String(i), text, documentFor(text), [["x_0", [1, 2, 0.25]]]);
      await compress.mock.results[i]!.value;
    }
    const restored = await cache.get("0", note + "0");
    expect(restored?.sizes).toEqual([["x_0", [1, 2, 0.25]]]);
    expect(schema().nodeFromJSON(restored!.parsed.value).textContent).toBe(note + "0");
    const late = cache.get("15", note + "15");
    cache.retain({});
    expect(await late).toBeUndefined();
    expect(await cache.get("0", note + "0")).toBeUndefined();
  } finally {
    vi.unstubAllGlobals();
  }
});
