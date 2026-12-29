import { expect, it } from "vitest";
import { emptyWorkspaceHistory } from "./workspaceHistory";
import { pathAfterRename, renamedHistory, renamedNodes } from "./renameEntry";

it("updates recent items, image directories and nested relative paths after a folder rename", () => {
  const from = "/notes/doc",
    to = "/notes/资料";
  const file = { path: from + "/a.md", name: "a.md", lastOpenedAt: 2 };
  const root = {
    path: "/notes",
    name: "notes",
    lastOpenedAt: 2,
    imageDirectoryPath: from + "/images",
  };
  const history = renamedHistory(
    {
      ...emptyWorkspaceHistory,
      openWorkspaces: [root],
      recentWorkspaces: [{ ...file, path: from, name: "doc" }],
      recentFiles: [file, { ...file, path: to + "/a.md", lastOpenedAt: 1 }],
    },
    from,
    to,
  );
  expect(history.openWorkspaces[0]?.imageDirectoryPath).toBe(to + "/images");
  expect(history.recentFiles).toEqual([{ ...file, path: to + "/a.md" }]);
  expect(history.recentWorkspaces[0]?.name).toBe("资料");
  expect(
    renamedNodes(
      [
        {
          kind: "directory",
          path: from,
          name: "doc",
          relativePath: "doc",
          children: [{ kind: "markdown", ...file, relativePath: "doc/a.md" }],
        },
      ],
      from,
      to,
    )[0]?.children?.[0],
  ).toMatchObject({ path: to + "/a.md", relativePath: "资料/a.md" });
  expect(pathAfterRename("/notes/doc2/x", from, to)).toBe("/notes/doc2/x");
  expect(pathAfterRename("C:\\docs\\a", "C:\\docs", "C:\\study")).toBe("C:\\study\\a");
});
