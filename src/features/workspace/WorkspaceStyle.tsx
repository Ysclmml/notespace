import { useLayoutEffect, useRef, useState } from "react";
import { NOTEBOOK_MARKS, type NotebookMark } from "../../app/settings/model";
import { WorkspaceMark, CloseIcon } from "../../app/shell/icons";
import {
  workspaceColors,
  type WorkspaceAppearance,
  type WorkspaceColor,
} from "./workspaceHistory";
import "./WorkspaceStyle.css";

const marks = { orbit: "星轨", mountain: "远山", sun: "日出", petal: "花瓣", moon: "月亮" };
const colors = {
  blue: "湖蓝",
  teal: "青绿",
  moss: "草木",
  amber: "琥珀",
  red: "朱红",
  rose: "玫红",
  plum: "紫藤",
  slate: "岩灰",
};

export function WorkspaceBadge({
  appearance,
  fallback,
  className,
}: {
  appearance?: WorkspaceAppearance;
  fallback: NotebookMark;
  className?: string;
}) {
  return (
    <WorkspaceMark
      className={className}
      mark={appearance?.mark ?? fallback}
      cover={appearance && workspaceColors[appearance.color]}
    />
  );
}

export function WorkspaceStyle({
  zh,
  name,
  parent,
  initial,
  onApply,
  onClose,
}: {
  zh: boolean;
  name: string;
  parent?: string;
  initial: WorkspaceAppearance;
  onApply: (value?: WorkspaceAppearance) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current!;
    if (node.showModal) node.showModal();
    else node.open = true;
    node.focus({ preventScroll: true });
    return () => node.close?.();
  }, []);
  const title = zh ? "工作区图标与颜色" : "Workspace icon and color";
  return (
    <dialog
      tabIndex={-1}
      ref={dialog}
      aria-label={title}
      className="workspace-style"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <section>
        <header>
          <WorkspaceBadge appearance={draft} fallback={initial.mark} />
          <strong>{name}</strong>
          {parent && <small>{parent}</small>}
          <button type="button" aria-label={zh ? "关闭" : "Close"} onClick={onClose}>
            <CloseIcon />
          </button>
        </header>
        <fieldset>
          <legend>{zh ? "图标" : "Icon"}</legend>
          {NOTEBOOK_MARKS.map((mark) => (
            <button
              type="button"
              key={mark}
              aria-label={zh ? marks[mark] : mark}
              aria-pressed={draft.mark === mark}
              onClick={() => setDraft({ ...draft, mark })}
            >
              <WorkspaceMark mark={mark} cover={workspaceColors[draft.color]} />
            </button>
          ))}
        </fieldset>
        <fieldset>
          <legend>{zh ? "颜色" : "Color"}</legend>
          {(Object.keys(workspaceColors) as WorkspaceColor[]).map((color) => (
            <button
              key={color}
              type="button"
              aria-label={zh ? colors[color] : color}
              aria-pressed={draft.color === color}
              onClick={() => setDraft({ ...draft, color })}
            >
              <span style={{ backgroundColor: workspaceColors[color] }}>
                {draft.color === color ? "✓" : ""}
              </span>
            </button>
          ))}
        </fieldset>
        <footer>
          <button type="button" onClick={() => onApply()}>
            {zh ? "恢复默认" : "Reset"}
          </button>
          <button type="button" onClick={onClose}>
            {zh ? "取消" : "Cancel"}
          </button>
          <button type="button" onClick={() => onApply(draft)}>
            {zh ? "完成" : "Done"}
          </button>
        </footer>
      </section>
    </dialog>
  );
}
