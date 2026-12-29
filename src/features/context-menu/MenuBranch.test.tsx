import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MenuBranch } from "./MenuBranch";

function menus() {
  return (
    <div role="menu" className="more-actions-menu">
      <MenuBranch label="新建">
        <button>Markdown</button>
      </MenuBranch>
      <MenuBranch label="导出">
        <button>HTML</button>
      </MenuBranch>
      <MenuBranch label="不可用" disabled>
        <button>禁用项</button>
      </MenuBranch>
    </div>
  );
}

const wait = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
const trigger = (name: string) => screen.getByRole("menuitem", { name });
const pointer = (el: Element, type = "mouse", relatedTarget: Element | null = null) =>
  fireEvent(
    el,
    Object.assign(new MouseEvent("pointerover", { bubbles: true, relatedTarget }), {
      pointerType: type,
    }),
  );

describe("MenuBranch", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not steal focus or close the panel on crossing or a follow-up click", () => {
    render(menus());
    const create = trigger("新建"),
      exp = trigger("导出");
    exp.focus();
    pointer(create);
    wait(80);
    expect(create).toHaveAttribute("aria-expanded", "false");
    wait(90);
    expect(exp).toHaveFocus();
    fireEvent.click(create, { detail: 1 });
    const item = screen.getByText("Markdown");
    fireEvent.pointerLeave(create);
    pointer(exp);
    wait(160);
    fireEvent.pointerLeave(exp);
    pointer(item);
    wait(250);
    expect(item).toBeInTheDocument();
    expect(screen.queryByText("HTML")).toBeNull();
    fireEvent.pointerLeave(item);
    pointer(exp);
    wait(240);
    expect(screen.getByText("HTML")).toBeInTheDocument();
    expect(screen.queryByText("Markdown")).toBeNull();
    fireEvent.pointerLeave(exp);
    wait(250);
    expect(screen.queryByText("HTML")).toBeNull();
  });

  it("ignores fly-bys, touch and disabled rows and preserves keyboard focus and Escape", () => {
    render(menus());
    const exp = trigger("导出");
    pointer(exp);
    wait(50);
    fireEvent.pointerLeave(exp);
    pointer(trigger("不可用"));
    pointer(trigger("新建"), "touch");
    wait(260);
    expect(screen.getAllByRole("menu")).toHaveLength(1);
    fireEvent.click(trigger("新建"), { detail: 1 });
    expect(screen.getByText("Markdown")).toBeVisible();
    fireEvent.keyDown(exp, { key: "ArrowLeft" });
    const html = screen.getByText("HTML");
    expect(html).toHaveFocus();
    fireEvent.keyDown(html, { key: "Escape" });
    expect(exp).toHaveFocus();
    expect(screen.getAllByRole("menu")).toHaveLength(1);
  });
});
