import { fireEvent, render, screen } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import { AppSettingsProvider } from "../../app/settings";
import { RenameLinksDialog } from "./RenameLinksDialog";

it("pages long previews without changing which files or edits are confirmed", () => {
  const resolve = vi.fn();
  const files = ["甲", "乙"].map((label, i) => ({
    label,
    path: "/" + label + ".md",
    dirty: false,
    edits: Array.from({ length: i ? 1 : 8 }, (_, j) => ({
      before: label + j + ".md",
      after: "目录/" + label + j + ".md",
      start: j * 10,
      end: j * 10 + 5,
    })),
  }));
  render(
    <AppSettingsProvider initialSettings={{ locale: "zh-CN" }} storage={null}>
      <RenameLinksDialog
        prompt={{ phase: "review", name: "新.md", resolve, plan: { files, skipped: 0 } }}
      />
    </AppSettingsProvider>,
  );
  expect(screen.getByText("甲4.md")).toBeVisible();
  expect(screen.queryByText("甲5.md")).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: "乙" }));
  fireEvent.click(screen.getByRole("button", { name: "下一页" }));
  expect(screen.getByText("甲7.md")).toBeVisible();
  expect(screen.queryByText("甲4.md")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "上一页" }));
  expect(screen.getByRole("checkbox", { name: "乙" })).not.toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: /重命名并更新/ }));
  expect(resolve).toHaveBeenCalledExactlyOnceWith([files[0]]);
});
