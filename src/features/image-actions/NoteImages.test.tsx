import { expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { DemoDesktopAdapter } from "../../infrastructure/tauri/desktopAdapter";
import { NoteImages } from "./NoteImages";

function setup(readonly = false) {
  const collect = vi.fn(async () => ["img/one-1.png"]);
  const adapter = Object.assign(new DemoDesktopAdapter(), {
    inspectDocuments: async (paths: string[]) =>
      paths.map((path) => ({
        path,
        status: path.endsWith("one.png") ? ("present" as const) : ("missing" as const),
      })),
    collectLocalImages: collect,
  });
  const update = vi.fn<NonNullable<import("./NoteImages").ImageInventoryRequest["update"]>>(
    () => true,
  );
  const close = vi.fn();
  const dialog = render(
    <NoteImages
      request={{
        note: { path: "/w/n.md", text: "![1](one.png) ![2](missing.png)" },
        directory: "/w/img",
        others: [],
        update: readonly ? undefined : update,
      }}
      zh
      close={close}
      adapter={adapter}
      copy={vi.fn()}
      reveal={vi.fn()}
    />,
  );
  return { collect, update, close, ...dialog };
}
async function preview() {
  fireEvent.click(await screen.findByRole("checkbox", { name: "归集 /w/one.png" }));
  fireEvent.click(screen.getByRole("button", { name: /预览归集/ }));
  return screen.findByRole("button", { name: "复制并更新链接" });
}
it("shows missing images in read-only mode and never offers a write", async () => {
  const { collect } = setup(true);
  const first = await screen.findByRole("button", { name: /one.png/ });
  fireEvent.keyDown(first, { key: "ArrowDown" });
  expect(screen.getByRole("button", { name: /missing.png/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  fireEvent.click(screen.getByRole("button", { name: "异常 1" }));
  expect(screen.queryByRole("button", { name: /one.png/ })).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(collect).not.toHaveBeenCalled();
});
it("rechecks the surface before copy and refuses a stale preview", async () => {
  const { collect, update } = setup();
  const apply = await preview();
  update.mockReturnValue(false);
  fireEvent.click(apply);
  expect(await screen.findByRole("alert")).toHaveTextContent("正文已变化");
  expect(collect).toHaveBeenCalledOnce();
  expect(update.mock.calls.every((call) => call[1] === false)).toBe(true);
});
it("leaves the buffer alone when a destination changes or the copy fails", async () => {
  const { collect, update } = setup();
  const apply = await preview();
  collect.mockRejectedValueOnce({ code: "imageConflict" });
  fireEvent.click(apply);
  expect(await screen.findByRole("alert")).toHaveTextContent("链接未改动");
  expect(collect).toHaveBeenLastCalledWith(
    "/w/n.md",
    "/w/img",
    ["/w/one.png"],
    ["img/one-1.png"],
  );
  expect(update.mock.calls.every((call) => call[1] === false)).toBe(true);
});
it("commits only after copy and preserves copies on a late change", async () => {
  const { collect, update, close } = setup();
  const apply = await preview();
  let done!: (result: string[]) => void;
  collect.mockImplementationOnce(
    () =>
      new Promise<string[]>((r) => {
        done = r;
      }),
  );
  fireEvent.click(apply);
  expect(update.mock.calls.every((call) => call[1] === false)).toBe(true);
  update.mockReturnValue(false);
  done(["img/one-1.png"]);
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("已保留副本"));
  expect(close).not.toHaveBeenCalled();
});
