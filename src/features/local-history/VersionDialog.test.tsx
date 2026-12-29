import { it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { VersionDialog } from "./VersionDialog";
vi.mock("./versions", () => ({
  enabled: () => false,
  versions: async () => [{ id: 1, date: 1, path: "/r/a.md" }],
  restore: async () => "共同\n旧内容\n",
}));
it("compares without modifying the selected saved text", async () => {
  const onRestore = vi.fn();
  render(
    <VersionDialog
      path="/r/a.md"
      current={"共同\n最新\n"}
      zh
      onClose={vi.fn()}
      onRestore={onRestore}
    />,
  );
  fireEvent.click(await screen.findByTitle("/r/a.md"));
  fireEvent.click(await screen.findByText("与当前正文对比"));
  expect(screen.getByLabelText("版本差异")).toHaveTextContent("− 旧 L2 旧内容");
  expect(screen.getByLabelText("版本差异")).toHaveTextContent("+ 当前 L2 最新");
  expect(onRestore).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("查看历史原文"));
  expect(screen.getByText(/共同/)).toHaveTextContent("旧内容");
});
