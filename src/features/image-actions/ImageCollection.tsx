import { restoreDialogFocus } from "../../app/shell/dialogFocus";
import { useRef, useLayoutEffect } from "react";
export interface ImageChoice {
  uris?: readonly string[];
  names: readonly string[];
  directory: string;
  finish: (choice: "link" | "copy" | "cancel") => void;
}
export function ImageCollection({ zh, choice }: { zh: boolean; choice: ImageChoice }) {
  const root = useRef<HTMLElement>(null);
  const title = zh ? "插入本地图片" : "Insert local images";
  useLayoutEffect(() => {
    const previous = document.activeElement;
    root.current?.querySelector("button")?.focus({ preventScroll: true });
    return () => {
      restoreDialogFocus(previous);
    };
  }, []);
  return (
    <div
      className="settings-dialog-layer"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) choice.finish("cancel");
      }}
    >
      <section
        className="settings-dialog confirmation-dialog"
        aria-modal="true"
        role="dialog"
        ref={root}
        aria-label={title}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            choice.finish("cancel");
          }
          if (e.key === "Tab") {
            e.preventDefault();
            const buttons = [
              ...e.currentTarget.querySelectorAll<HTMLButtonElement>(
                "button:not(:disabled)",
              ),
            ];
            buttons[
              (buttons.indexOf(e.target as HTMLButtonElement) +
                (e.shiftKey ? -1 : 1) +
                buttons.length) %
                buttons.length
            ]?.focus();
          }
        }}
      >
        <header className="settings-dialog__titlebar">
          <h2>{title}</h2>
        </header>
        <div className="confirmation-dialog__body">
          <p>
            {choice.uris
              ? zh
                ? "副本位置"
                : "Copy destination"
              : zh
                ? "附件目录不可用，可直接引用原图"
                : "Folder unavailable. You can still link originals."}
          </p>
          <div className="confirmation-dialog__path">{choice.directory}</div>
          {choice.names.map((name, i) => (
            <p key={i}>
              {name}
              {choice.uris && " → " + choice.uris[i]}
            </p>
          ))}
        </div>
        <footer className="settings-dialog__footer confirmation-dialog__footer">
          <button
            className="secondary-button"
            type="button"
            onClick={() => choice.finish("cancel")}
          >
            {zh ? "取消" : "Cancel"}
          </button>
          <button
            className="secondary-button"
            type="button"
            onClick={() => choice.finish("link")}
          >
            {zh ? "引用原图" : "Link originals"}
          </button>
          <button
            className="secondary-button"
            type="button"
            disabled={!choice.uris}
            onClick={() => choice.finish("copy")}
          >
            {zh ? "复制到附件目录" : "Copy to attachments"}
          </button>
        </footer>
      </section>
    </div>
  );
}
