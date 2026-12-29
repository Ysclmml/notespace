import { createTimer } from "@milkdown/kit/ctx";
import { expect, it, vi } from "vitest";

it("releases resolved Milkdown startup timers without silencing real timeouts", async () => {
  vi.useFakeTimers();
  try {
    const type = createTimer("EditorStartup", 3000);
    const opened = type.create(new Map());
    const pending = type.create(new Map());
    const ready = opened.start();
    const failed = expect(pending.start()).rejects.toThrow("Timing EditorStartup timeout");
    expect(vi.getTimerCount()).toBe(2);
    opened.done();
    await ready;
    expect(opened.start()).toBe(ready);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(3000);
    await failed;
    expect(pending.status).toBe("rejected");
    expect(opened.status).toBe("resolved");
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});
