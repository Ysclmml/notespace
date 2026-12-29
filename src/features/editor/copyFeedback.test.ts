import { afterEach, expect, it, vi } from "vitest";
import { copyPlainText, showCopyResult } from "./copyFeedback";
import { previewLabel } from "./linkPreviewLabel";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("keeps full addresses out of local labels and preserves external hosts", () => {
  expect(previewLabel("../08-设计/曲线%20精度.md#上限")).toBe("曲线 精度.md  ›  上限");
  expect(previewLabel("./images/sample.png?x=3")).toBe("sample.png");
  expect(previewLabel("https://example.org/report?id=123")).toBe("example.org/report");
  expect(previewLabel("a/bad%20%.md")).toBe("bad%20%.md");
});
it("distinguishes rejected writes and clears only the latest notice", async () => {
  vi.useFakeTimers();
  const writeText = vi.fn().mockRejectedValue(new Error("denied"));
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  await expect(copyPlainText("abc")).rejects.toThrow("denied");
  const button = document.createElement("button");
  document.body.append(button);
  showCopyResult(true, true, button);
  expect(button.dataset.copyResult).toBe("已复制");
  vi.advanceTimersByTime(1200);
  showCopyResult(false, true, button);
  vi.advanceTimersByTime(1000);
  expect(button.dataset.copyResult).toBe("复制失败");
  vi.advanceTimersByTime(2100);
  expect(button.dataset.copyResult).toBeUndefined();
  expect(document.querySelector(".copy-feedback")).toBeNull();
  button.remove();
});
it("restores focus and discards the temporary field on failed fallback writes", async () => {
  const input = document.createElement("input");
  document.body.append(input);
  input.focus();
  vi.stubGlobal("navigator", {});
  await expect(copyPlainText("abc")).rejects.toThrow();
  expect(document.activeElement).toBe(input);
  expect(document.querySelector("textarea")).toBeNull();
  input.remove();
});
