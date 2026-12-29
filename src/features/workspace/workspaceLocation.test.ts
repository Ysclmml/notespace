import { expect, it } from "vitest";
import { containingFolder } from "./workspaceLocation";

it.each([
  ["/学习 笔记/100% #1\\2.md", "/学习 笔记", "学习 笔记"],
  ["/note.md", "/", "/"],
  ["C:\\note.md", "C:\\", "C:\\"],
  ["D:/notes/example.rs", "D:/notes", "notes"],
  ["\\\\?\\C:\\notes\\draft.md", "\\\\?\\C:\\notes", "notes"],
  ["\\\\server\\share\\test.md", "\\\\server\\share", "share"],
])("preserves the native parent of %s", (path, folder, name) => {
  expect(containingFolder(path)).toEqual({ path: folder, name });
});

it.each(["untitled://1/new.md", "demo://example/guide.md", "relative/file.md"])(
  "does not expose desktop file actions for %s",
  (path) => expect(containingFolder(path)).toBeNull(),
);
