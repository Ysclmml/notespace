import { restoreDialogFocus } from "../../app/shell/dialogFocus";
import { CloseIcon, MenuIcon } from "../../app/shell/icons";
import { useLayoutEffect, useRef, useState } from "react";
import {
  readLayouts,
  writeLayouts,
  MAX_LAYOUTS,
  MAX_LAYOUT_TABS,
  type Layout,
} from "./layouts";
import type { SessionSnapshot } from "./sessionSnapshot";
import "./LayoutDialog.css";
export function LayoutDialog({
  zh,
  capture,
  isOpen,
  onClose,
  onOpen,
}: {
  zh: boolean;
  capture: () => SessionSnapshot | null;
  onClose: () => void;
  isOpen: (snapshot: SessionSnapshot) => boolean;
  onOpen: (
    snapshot: SessionSnapshot,
    mode: "open" | "locate" | "append",
  ) => Promise<string | null>;
}) {
  const [layouts, setLayouts] = useState(readLayouts);
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [opening, setOpening] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const previous = document.activeElement;
    el.showModal?.();
    return () => restoreDialogFocus(previous, { close: () => el.close?.() });
  }, []);
  const update = (next: Layout[]) => {
    if (!writeLayouts(next)) {
      setMessage(zh ? "本机存储空间不足或不可用" : "Cannot write local storage");
      return;
    }
    setLayouts(next);
    setName("");
    setMessage("");
  };
  async function open(snapshot: SessionSnapshot, mode: "open" | "locate" | "append") {
    setOpening(true);
    setMessage("");
    try {
      const problem = await onOpen(snapshot, mode);
      if (problem) setMessage(problem);
      else onClose();
    } catch {
      setMessage(zh ? "打开失败" : "Could not open layout");
    } finally {
      setOpening(false);
    }
  }
  function save() {
    const snapshot = capture();
    const count = snapshot?.groups.reduce((n, g) => n + g.tabs.length, 0) ?? 0;
    if (!snapshot || !count || count > MAX_LAYOUT_TABS) {
      setMessage(
        zh
          ? "请打开 1 至 24 个已有文件，先另存未命名标签。"
          : "Open 1–24 saved files. Save untitled tabs first.",
      );
      return;
    }
    if (layouts.some((item) => item.name === name.trim())) {
      setMessage(zh ? "名称已使用" : "Name already taken");
      return;
    }
    update([...layouts, { name: name.trim(), snapshot }]);
  }
  return (
    <dialog
      className="dialog-surface layout-dialog"
      aria-modal="true"
      aria-labelledby="layout-heading"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <header className="dialog-heading">
        <h2 id="layout-heading">{zh ? "常用分屏" : "Saved layouts"}</h2>
        <button
          type="button"
          className="dialog-close"
          aria-label={zh ? "关闭" : "Close"}
          onClick={onClose}
        >
          <CloseIcon />
        </button>
      </header>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!opening && name.trim() && layouts.length < MAX_LAYOUTS) save();
        }}
      >
        <input
          className="dialog-field"
          aria-label={zh ? "分屏名称" : "Layout name"}
          placeholder={zh ? "分屏名称" : "Layout name"}
          value={name}
          maxLength={40}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing && e.key === "Enter") e.stopPropagation();
          }}
          onChange={(e) => {
            setMessage("");
            setName(e.target.value);
          }}
        />
        <button
          className="dialog-button dialog-button--primary"
          type="submit"
          disabled={opening || !name.trim() || layouts.length >= MAX_LAYOUTS}
        >
          {zh ? "保存当前分屏" : "Save layout"} · {layouts.length}/{MAX_LAYOUTS}
        </button>
      </form>
      {message && <p role="alert">{message}</p>}
      {layouts.map((item) => {
        const files = item.snapshot.groups.flatMap((g) => g.tabs);
        const alreadyOpen = isOpen(item.snapshot);
        const count = item.snapshot.groups.length;
        return (
          <div className="layout-dialog__item" key={item.name}>
            <div className="layout-dialog__info">
              <div className="layout-dialog__name">
                <MenuIcon name="split" />
                <strong>{item.name}</strong>
                <span>
                  {item.snapshot.groups.length}
                  {zh ? " 组" : " groups"} · {files.length}
                  {zh ? " 篇" : " files"}
                </span>
              </div>
              {item.snapshot.groups.map((g, i) => (
                <div className="layout-dialog__files" key={i}>
                  {g.tabs
                    .map((t) => t.path.split(/[/\\]/u).slice(-2).join("/"))
                    .join(" · ")}
                </div>
              ))}
            </div>
            <button
              className="dialog-button"
              type="button"
              disabled={opening}
              onClick={() => void open(item.snapshot, alreadyOpen ? "locate" : "open")}
            >
              {alreadyOpen ? (zh ? "定位" : "Locate") : zh ? "打开" : "Open"}
            </button>
            {alreadyOpen && (
              <button
                type="button"
                className="dialog-button"
                disabled={opening}
                onClick={() => void open(item.snapshot, "append")}
              >
                {zh
                  ? `追加 ${count} 组`
                  : `Add ${count} ${count === 1 ? "group" : "groups"}`}
              </button>
            )}
            <button
              className="dialog-button dialog-button--danger"
              type="button"
              disabled={opening}
              onClick={() => update(layouts.filter((l) => l !== item))}
            >
              {zh ? "移除" : "Remove"}
            </button>
          </div>
        );
      })}
    </dialog>
  );
}
