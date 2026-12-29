import { fireEvent, render, screen } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import { ExportDialog } from "./ExportDialog";

it("focuses format, skips unavailable PDF and closes only the selector on Escape", () => {
  const close = vi.fn();
  render(
    <ExportDialog
      initialFormat="html"
      pdfAvailable={false}
      locale="en-US"
      onClose={close}
      onExport={vi.fn()}
    />,
  );
  const trigger = screen.getByRole("combobox", { name: "Format" });
  expect(trigger).toHaveFocus();
  fireEvent.keyDown(trigger, { key: "ArrowDown" });
  expect(screen.getByRole("option", { name: /PDF/ })).toBeDisabled();
  const html = screen.getByRole("option", { name: "HTML" });
  expect(html).toHaveFocus();
  fireEvent.keyDown(html, { key: "Escape" });
  expect(trigger).toHaveFocus();
  expect(close).not.toHaveBeenCalled();
  fireEvent.keyDown(trigger, { key: "Escape" });
  expect(close).toHaveBeenCalledOnce();
});

it("returns from preview to the same selection and enforces the twelve-note limit", () => {
  const onClose = vi.fn(),
    onExport = vi.fn();
  const chapters = Array.from({ length: 12 }, (_, i) => ({
    title: String(i),
    documentPath: "/draft/" + i + ".md",
    content: "草稿",
  }));
  render(
    <ExportDialog
      locale="zh-CN"
      content="正文"
      chapters={chapters}
      initialFormat="pdf"
      pdfAvailable
      onClose={onClose}
      onExport={onExport}
    />,
  );
  const inputs = screen.getAllByRole("checkbox");
  for (const box of inputs.slice(0, 11)) fireEvent.click(box);
  expect(inputs[11]).toBeDisabled();
  fireEvent.click(inputs[12]!);
  const preview = screen.getByRole("button", { name: /检查图片/ });
  fireEvent.click(preview);
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(preview).toHaveAccessibleName("返回导出设置");
  fireEvent.keyDown(preview, { key: "Escape" });
  expect(onClose).not.toHaveBeenCalled();
  expect(preview).toHaveFocus();
  expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(12);
  fireEvent.click(screen.getByRole("button", { name: /选择保存/ }));
  expect(onExport).toHaveBeenCalledExactlyOnceWith("pdf", true, chapters.slice(0, 11));
});
