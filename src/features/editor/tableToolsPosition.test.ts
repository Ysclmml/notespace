import { afterEach, expect, it, vi } from "vitest";
import { trackTableTools } from "./tableToolsPosition";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function fixture(width: number, gutter: number) {
  const anchor = document.createElement("div");
  const rail = document.createElement("div");
  const panel = document.createElement("div");
  panel.setAttribute("role", "group");
  anchor.append(panel);
  const scroller = document.createElement("div");
  Object.defineProperty(scroller, "clientWidth", { value: width });
  Object.defineProperty(scroller, "clientHeight", { value: 460 });
  vi.spyOn(scroller, "getBoundingClientRect").mockReturnValue(
    new DOMRect(350, 100, width, 460),
  );
  Object.defineProperties(panel, {
    offsetWidth: { value: 218 },
    offsetHeight: { value: 148 },
  });
  const table = document.createElement("div");
  const read = vi
    .spyOn(table, "getBoundingClientRect")
    .mockReturnValue(new DOMRect(380, 320, width - gutter - 30, 400));
  return { anchor, rail, panel, scroller, table, read };
}

it("places tools by the visible table edge and keeps the open panel in the split pane", () => {
  const { anchor, rail, panel, scroller, table } = fixture(292, 24);
  const stop = trackTableTools(anchor, rail, scroller, table, null);
  expect(parseFloat(rail.style.left)).toBeGreaterThan(268);
  expect(parseFloat(rail.style.left) + parseFloat(rail.style.width)).toBeLessThanOrEqual(
    292,
  );
  expect(rail.style.top).toBe("220px");
  expect(rail.style.height).toBe("400px");
  expect(panel.style.left).toBe("50px");
  expect(panel.style.top).toBe("66px");
  stop();
});

it("leaves vertical motion to the browser and measures only when the table reappears", () => {
  let notify: (visible: boolean) => void;
  const disconnect = vi.fn();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(cb: (entries: { isIntersecting: boolean }[]) => void) {
        notify = (visible) => cb([{ isIntersecting: visible }]);
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  const { anchor, rail, panel, scroller, table, read } = fixture(1400, 300);
  const stop = trackTableTools(anchor, rail, scroller, table, null);
  expect(rail.style.left).toBe("1106px");
  expect(panel.style.left).toBe("1140px");
  read.mockClear();
  scroller.scrollTop = 310;
  scroller.dispatchEvent(new Event("scroll"));
  expect(read).not.toHaveBeenCalled();
  notify!(false);
  expect(rail.hidden).toBe(true);
  read.mockReturnValue(new DOMRect(380, 10, 1070, 400));
  notify!(true);
  expect(rail.hidden).toBe(false);
  expect(rail.style.top).toBe("220px");
  expect(read).toHaveBeenCalledTimes(1);
  stop();
  expect(disconnect).toHaveBeenCalledOnce();
});

it("moves tools below the current cell when the header is clipped", () => {
  const { anchor, rail, panel, scroller, table, read } = fixture(340, 28);
  read.mockReturnValue(new DOMRect(380, 50, 282, 550));
  const stop = trackTableTools(
    anchor,
    rail,
    scroller,
    table,
    null,
    () => new DOMRect(525, 140, 120, 70),
  );
  expect(parseFloat(panel.style.top)).toBe(116);
  expect(scroller.scrollTop).toBe(0);
  stop();
});
