import { restoreDialogFocus } from "../../app/shell/dialogFocus";
import { CloseIcon } from "../../app/shell/icons";
import { compareLines } from "../external-changes/compare";
import { useMemo, useState, useEffect, useRef } from "react";
import {
  versions,
  restore,
  clearVersions,
  enabled,
  enable,
  type Version,
} from "./versions";
import "./VersionDialog.css";
export function VersionDialog({
  path,
  current,
  zh,
  onClose,
  onRestore,
}: {
  path?: string;
  current?: string;
  zh: boolean;
  onClose: () => void;
  onRestore: (value: string) => void;
}) {
  const [on, setOn] = useState(enabled);
  const [all, setAll] = useState(!path);
  const [rows, setRows] = useState<Version[]>([]);
  const [armed, setArmed] = useState(false);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<{ id: number; text: string }>();
  const [compare, setCompare] = useState(false);
  const same =
    selected &&
    path &&
    current !== undefined &&
    rows.some((row) => row.id === selected.id && row.path === path);
  const diff = useMemo(
    () =>
      compare && same && current !== undefined && selected
        ? compareLines(selected.text, current)
        : null,
    [compare, same, selected, current],
  );
  const counter = useRef(0);
  const root = useRef<HTMLElement>(null);
  const title = zh ? "本机历史版本" : "Local versions";
  useEffect(() => {
    const previous = document.activeElement;
    let alive = true;
    root.current?.querySelector("button")?.focus({ preventScroll: true });
    void versions().then(
      (r) => {
        if (alive) setRows(r);
      },
      () => {
        if (alive) setFailed(true);
      },
    );
    return () => {
      alive = false;
      restoreDialogFocus(previous);
    };
  }, []);
  const list = all ? rows : rows.filter((r) => r.path === path);
  return (
    <div
      className="settings-dialog-layer"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        ref={root}
        className="dialog-surface version-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          }
          if (e.key === "Tab") {
            const items = [
              ...e.currentTarget.querySelectorAll<HTMLElement>(
                "button:not(:disabled),input,pre",
              ),
            ];
            const i = items.indexOf(e.target as HTMLElement);
            e.preventDefault();
            items[(i + (e.shiftKey ? -1 : 1) + items.length) % items.length]?.focus();
          }
        }}
      >
        <header className="dialog-heading">
          <h2>{title}</h2>
          <button
            type="button"
            className="dialog-close"
            aria-label={zh ? "关闭" : "Close"}
            onClick={onClose}
          >
            <CloseIcon />
          </button>
        </header>
        <label className="version-dialog__toggle">
          <input
            className="dialog-choice"
            type="checkbox"
            checked={on}
            onChange={(e) => {
              try {
                enable(e.currentTarget.checked);
                setOn(e.currentTarget.checked);
              } catch {
                setFailed(true);
              }
            }}
          />
          {zh ? "保留 Markdown 保存前的版本" : "Keep previous Markdown versions on save"}
        </label>
        <p className="version-dialog__note">
          {zh
            ? "仅在本机明文保存。关闭后保留已有版本，访问或写入时清理超过 30 天的记录。每篇最近 10 份，单份 4 MiB，共 200 份或 32 MiB。恢复会新建草稿。"
            : "Plain text on this device. Turning off keeps existing copies. Versions older than 30 days are pruned on access or write. Up to 10 per file, 4 MiB each, 200 copies or 32 MiB total. Restore opens a draft."}
        </p>
        {path && (
          <button
            className="dialog-button"
            type="button"
            onClick={() => {
              counter.current++;
              setSelected(undefined);
              setAll(!all);
            }}
          >
            {all
              ? zh
                ? "仅当前文件"
                : "Current file only"
              : zh
                ? "查看所有文件"
                : "All files"}
          </button>
        )}
        {failed && (
          <p role="alert">{zh ? "本机版本不可用" : "Local versions unavailable"}</p>
        )}
        <div className="version-list">
          {!list.length && <p>{zh ? "暂无历史版本" : "No versions yet"}</p>}
          {list.map((row) => (
            <button
              key={row.id}
              title={row.path}
              type="button"
              aria-pressed={row.id === selected?.id}
              onClick={async () => {
                setCompare(false);
                const n = ++counter.current;
                setSelected(undefined);
                try {
                  const text = await restore(row.id);
                  if (n !== counter.current) return;
                  if (text === undefined) throw Error();
                  setSelected({ id: row.id, text });
                } catch {
                  setFailed(true);
                }
              }}
            >
              {new Date(row.date).toLocaleString()} ·{" "}
              {row.path.split(/[/\\]/u).slice(-2).join("/")}
            </button>
          ))}
        </div>
        {same && (
          <button
            type="button"
            className="dialog-button"
            aria-pressed={compare}
            onClick={() => setCompare(!compare)}
          >
            {compare
              ? zh
                ? "查看历史原文"
                : "Show version"
              : zh
                ? "与当前正文对比"
                : "Compare with current"}
          </button>
        )}
        {diff && (
          <pre tabIndex={0} aria-label={zh ? "版本差异" : "Version differences"}>
            {diff.truncated || diff.ranges
              ? zh
                ? "仅展示可用的部分差异，完整内容请恢复为草稿。"
                : "Partial comparison. Restore a draft for the complete text."
              : !diff.changes.length
                ? zh
                  ? "内容相同"
                  : "Identical"
                : ""}
            {diff.changes.map((row) => (
              <span
                className="version-difference"
                key={row.kind + row.line}
                data-side={row.kind}
              >
                {row.kind === "disk" ? (zh ? "− 旧" : "− Old") : zh ? "+ 当前" : "+ Now"} L
                {row.line} {row.text}
              </span>
            ))}
          </pre>
        )}
        {selected && !diff && (
          <pre tabIndex={0}>
            {selected.text.slice(0, 5000)}
            {selected.text.length > 5000 ? "…" : ""}
          </pre>
        )}
        <footer className="dialog-actions">
          <button
            type="button"
            className="dialog-button dialog-button--danger"
            disabled={!rows.length}
            onBlur={() => setArmed(false)}
            onMouseDown={(event) => {
              if (armed && event.button === 0) event.preventDefault();
            }}
            onClick={async (event) => {
              if (!armed) {
                event.currentTarget.focus({ preventScroll: true });
                setArmed(true);
                return;
              }
              ++counter.current;
              try {
                await clearVersions();
                setRows([]);
                setSelected(undefined);
                setArmed(false);
              } catch {
                setFailed(true);
              }
            }}
          >
            {armed
              ? zh
                ? "确认清除全部"
                : "Confirm clear all"
              : zh
                ? "清除所有版本"
                : "Clear all versions"}
          </button>
          <button
            type="button"
            className="dialog-button dialog-button--primary"
            disabled={!selected}
            onClick={() => {
              if (selected) onRestore(selected.text);
            }}
          >
            {zh ? "恢复为新草稿" : "Restore as new draft"}
          </button>
        </footer>
      </section>
    </div>
  );
}
