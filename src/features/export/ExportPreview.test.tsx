import { ExportDialog } from "./ExportDialog";
import { vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { ExportPreview } from "./ExportPreview";

it("checks the active buffer without loading remote images or enabling navigation", async () => {
  const { container, unmount } = render(
    <ExportPreview
      zh
      path="/fixture/a.md"
      text={
        "[跳转](https://example.invalid)\n\n![插图](https://example.invalid/a.png)\n\n|A|B|C|D|E|F|\n|-|-|-|-|-|-|\n|1|2|3|4|5|6|\n"
      }
    />,
  );
  await waitFor(() =>
    expect(screen.getByRole("status")).toHaveTextContent("未加载联网图 1"),
  );
  expect(screen.getByRole("status")).toHaveTextContent("宽表（6 列及以上）1");
  expect(screen.getByRole("status")).toHaveTextContent("图片 1 · 链接 1");
  const root = container.querySelector(".preview-sheet")!.shadowRoot!;
  expect(root.querySelector("main")!.textContent).toContain("跳转");
  expect(root.querySelector("a[href],img[src],iframe,script")).toBeNull();
  unmount();
  expect(root.childElementCount).toBe(0);
});

it("exports only the explicitly checked open files in tab order, with no network default", () => {
  const onExport = vi.fn();
  const chapters = ["甲", "乙"].map((title) => ({
    title,
    documentPath: "/夹/" + title + ".md",
    content: "未保存 " + title,
  }));
  render(
    <ExportDialog
      locale="zh-CN"
      content="主篇"
      chapters={chapters}
      initialFormat="html"
      pdfAvailable
      onClose={vi.fn()}
      onExport={onExport}
    />,
  );
  expect(screen.getByText(/合并其他/)).toBeVisible();
  fireEvent.click(screen.getByText("夹/乙.md"));
  fireEvent.click(screen.getByText("选择保存位置并导出"));
  expect(onExport).toHaveBeenCalledExactlyOnceWith("html", false, [chapters[1]]);
});
