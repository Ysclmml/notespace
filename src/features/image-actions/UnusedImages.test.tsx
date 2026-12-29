import { render, fireEvent, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { DesktopAdapter } from "../../infrastructure/tauri/desktopAdapter";
import { UnusedImages } from "./UnusedImages";

const files = ["x", "y"].map((n) => ({
  path: "/root/" + n + ".png",
  size: 1024,
  revision: "1",
}));
function setup() {
  const snapshot = { roots: ["/root", "/other"], openTexts: ["before"] };
  const scope = vi.fn(() => ({ ...snapshot, roots: snapshot.roots.slice() }));
  const scanUnusedImages = vi.fn().mockResolvedValue({ files, documents: 3 });
  const trashUnusedImages = vi.fn().mockResolvedValue(1);
  const close = vi.fn();
  const ui = render(
    <UnusedImages
      root="/root"
      zh
      adapter={{ scanUnusedImages, trashUnusedImages } as unknown as DesktopAdapter}
      scope={scope}
      close={close}
    />,
  );
  return { ui, snapshot, scanUnusedImages, trashUnusedImages, close };
}
it("only sends reviewed images with the latest open drafts and blocks duplicate confirms", async () => {
  const { ui, snapshot, trashUnusedImages } = setup();
  const checkbox = await ui.findByRole("checkbox", { name: "y.png" });
  expect(checkbox).not.toBeChecked();
  expect(ui.queryByText(/核对本窗口/u)).toBeNull();
  expect(ui.getByText("/root")).toBeVisible();
  fireEvent.click(ui.getByText("y.png"));
  expect(checkbox).not.toBeChecked();
  expect(ui.getByText("核对所选 (0)")).toBeDisabled();
  fireEvent.click(checkbox);
  expect(checkbox.parentElement).toHaveAttribute("data-checked", "true");
  expect(ui.getByText(/张候选 · 已选 1 张 · /)).toBeVisible();
  fireEvent.click(ui.getByText("核对所选 (1)"));
  expect(ui.getByRole("dialog", { name: "确认移入废纸篓" })).toBeVisible();
  expect(ui.getByText("返回")).toHaveFocus();
  expect(ui.queryByText("x.png")).toBeNull();
  expect(trashUnusedImages).not.toHaveBeenCalled();
  fireEvent.click(ui.getByText("返回"));
  expect(ui.getByText("核对所选 (1)")).toHaveFocus();
  expect(ui.getByRole("checkbox", { name: "y.png" })).toBeChecked();
  fireEvent.click(ui.getByText("核对所选 (1)"));
  snapshot.openTexts = ["draft changed"];
  const confirm = ui.getByText("移入废纸篓");
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  expect(await ui.findByRole("status")).toHaveTextContent("已移入废纸篓 1 张图片");
  expect(trashUnusedImages).toHaveBeenCalledExactlyOnceWith(snapshot, [files[1]]);
});
it("rejects a workspace change and resets selection on refresh", async () => {
  const { ui, snapshot, trashUnusedImages, scanUnusedImages } = setup();
  fireEvent.click(await ui.findByRole("checkbox", { name: "x.png" }));
  fireEvent.click(ui.getByText("核对所选 (1)"));
  snapshot.roots.pop();
  fireEvent.click(ui.getByText("移入废纸篓"));
  expect(ui.getByRole("alert")).toBeVisible();
  expect(trashUnusedImages).not.toHaveBeenCalled();
  fireEvent.click(ui.getByText("重新扫描"));
  expect(await ui.findByRole("checkbox", { name: "x.png" })).not.toBeChecked();
  expect(scanUnusedImages).toHaveBeenCalledTimes(2);
});
it("reports partial progress and never retries the remaining files silently", async () => {
  const { ui, trashUnusedImages } = setup();
  for (const checkbox of await ui.findAllByRole("checkbox")) fireEvent.click(checkbox);
  fireEvent.click(ui.getByText("核对所选 (2)"));
  fireEvent.click(ui.getByText("移入废纸篓"));
  expect(await ui.findByRole("alert")).toHaveTextContent("y.png");
  expect(trashUnusedImages).toHaveBeenCalledOnce();
});
it("does not offer deletion if the scan fails", async () => {
  const adapter = {
    scanUnusedImages: vi.fn().mockRejectedValue(new Error()),
  } as unknown as DesktopAdapter;
  const ui = render(
    <UnusedImages
      root="/root"
      zh
      adapter={adapter}
      scope={() => ({ roots: ["/root"], openTexts: [] })}
      close={vi.fn()}
    />,
  );
  await waitFor(() => expect(ui.getByRole("alert")).toHaveTextContent("扫描未完成"));
  expect(ui.queryByText("移入废纸篓")).toBeNull();
});
