import { render } from "@testing-library/react";
import { Component } from "react";
import { expect, it, vi } from "vitest";

// React takes its selection snapshot before getSnapshotBeforeUpdate. Simulate
// a focus change during the commit, with the editor subtree managed outside React.
class Panel extends Component<{ update: () => void }> {
  getSnapshotBeforeUpdate() {
    this.props.update();
    return null;
  }

  componentDidUpdate() {
    // Required for getSnapshotBeforeUpdate.
  }

  render() {
    return <button>菜单</button>;
  }
}

it.each([
  ["caret", 2, 2],
  ["forward", 1, 4],
  ["backward", 4, 1],
] as const)(
  "preserves the long editor %s without traversing unrelated content",
  (_, start, end) => {
    const update = vi.fn();
    const { container, rerender } = render(<Panel update={update} />);
    const editor = document.createElement("div");
    editor.contentEditable = "true";
    editor.tabIndex = 0;
    const other = document.createElement("p");
    const text = document.createTextNode("先选细节和要点");
    editor.append(other, text);
    container.append(editor);
    editor.focus();
    const selection = document.getSelection()!;
    selection.setBaseAndExtent(text, start, text, end);
    const visit = vi.spyOn(other, "firstChild", "get");
    rerender(<Panel update={update} />);
    expect(visit).toHaveBeenCalled();
    visit.mockClear();

    editor.dataset.notespaceSelection = "dom";
    update.mockImplementation(() => {
      container.querySelector("button")!.focus();
      selection.removeAllRanges();
    });
    rerender(<Panel update={update} />);
    expect(visit).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(editor);
    expect(selection.anchorNode).toBe(text);
    expect(selection.focusNode).toBe(text);
    expect([selection.anchorOffset, selection.focusOffset]).toEqual([start, end]);
  },
);
