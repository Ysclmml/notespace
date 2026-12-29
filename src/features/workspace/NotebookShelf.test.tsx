import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { NotebookShelf } from "./NotebookShelf";

it("keeps recent Markdown notes distinct and opens only the clicked path", () => {
  const files = ["代码.ts", "例子.md", "例子.markdown", "随笔.MD", "旧稿.md"].map(
    (name, i) => ({ path: "/notes/" + name, name, lastOpenedAt: 10 - i }),
  );
  const onOpen = vi.fn();
  const { rerender } = render(
    <NotebookShelf label="最近笔记" files={files.slice(0, 1)} onOpen={onOpen} />,
  );
  expect(screen.queryByRole("region")).toBeNull();
  rerender(<NotebookShelf label="最近笔记" files={files} onOpen={onOpen} />);
  expect(screen.getAllByRole("button")).toHaveLength(3);
  expect(screen.getByText("例子.md")).toBeVisible();
  const note = screen.getByRole("button", { name: "例子.markdown" });
  const cover = note.querySelector("svg")?.outerHTML;
  expect(onOpen).not.toHaveBeenCalled();
  fireEvent.click(note);
  expect(onOpen).toHaveBeenCalledExactlyOnceWith("/notes/例子.markdown");
  rerender(
    <NotebookShelf label="最近笔记" files={files.slice(0, 4).reverse()} onOpen={onOpen} />,
  );
  expect(
    screen.getByRole("button", { name: "例子.markdown" }).querySelector("svg")?.outerHTML,
  ).toBe(cover);
});

it("shows the folder for duplicate titles and identifies only the current note", () => {
  const files = ["接口", "调度"].map((dir) => ({
    path: "/notes/" + dir + "/设计.md",
    name: "设计.md",
    lastOpenedAt: 1,
  }));
  const onOpen = vi.fn();
  render(
    <NotebookShelf
      label="最近笔记"
      files={files}
      activePath={files[1]!.path}
      onOpen={onOpen}
    />,
  );
  const current = screen.getByRole("button", { current: "page" });
  expect(current).toHaveTextContent("调度");
  fireEvent.click(screen.getByText("接口"));
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(files[0]!.path);
});
