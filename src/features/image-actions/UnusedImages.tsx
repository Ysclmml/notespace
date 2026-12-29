import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { restoreDialogFocus } from "../../app/shell/dialogFocus";
import { CloseIcon } from "../../app/shell/icons";
import type {
  DesktopAdapter,
  ImageScan,
  ImageScope,
} from "../../infrastructure/tauri/desktopAdapter";
import { ImageSample } from "./NoteImages";
import "./UnusedImages.css";

const name = (path: string) => path.split(/[/\\]/u).at(-1)!;
const bytes = (size: number) =>
  size >= 1048576 ? (size / 1048576).toFixed(1) + " MB" : Math.ceil(size / 1024) + " KB";

export function UnusedImages({
  root,
  workspaceName,
  adapter,
  zh,
  close,
  scope,
}: {
  root: string;
  workspaceName?: string;
  adapter: DesktopAdapter;
  zh: boolean;
  close: () => void;
  scope: () => ImageScope | undefined;
}) {
  const titleId = useId();
  const back = useRef<HTMLButtonElement>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const wasReview = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const [report, setReport] = useState<ImageScan>();
  const [checked, setChecked] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const [review, setReview] = useState(false);
  const [version, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [page, setPage] = useState(0);
  const moving = useRef(false);
  const current = useRef(scope);
  const scanned = useRef<string[]>([]);
  const target = workspaceName ?? name(root);
  const title = zh ? "清理未引用图片" : "Clean up unused images";
  const retry = zh
    ? "工作区或文件已变化，请重新扫描。"
    : "Files or workspaces changed. Scan again.";
  const wait = zh
    ? "请等待输入、插图或保存完成，再重新扫描。"
    : "Finish typing, inserting or saving, then scan again.";
  useLayoutEffect(() => {
    current.current = scope;
  }, [scope]);
  useLayoutEffect(() => {
    const previous = document.activeElement;
    const el = dialog.current!;
    if (el.showModal) el.showModal();
    else el.open = true;
    return () => restoreDialogFocus(previous, { close: () => el.close?.() });
  }, []);
  useEffect(() => {
    let live = true;
    const snapshot = current.current();
    if (!snapshot) {
      setError(wait);
      return;
    }
    scanned.current = snapshot.roots;
    void adapter.scanUnusedImages!(snapshot).then(
      (result) => {
        if (live) setReport(result);
      },
      () => {
        if (live)
          setError(
            zh
              ? "扫描未完成，未移动图片。请检查 Markdown 编码、文件权限和工作区大小。"
              : "Incomplete scan. Check encoding, access and workspace size. No images moved.",
          );
      },
    );
    return () => {
      live = false;
    };
  }, [adapter, version, wait, zh]);
  const rescan = () => {
    setMessage("");
    setError("");
    setChecked([]);
    setReport(undefined);
    setIndex(0);
    setReview(false);
    setPage(0);
    refresh((n) => n + 1);
  };
  const list = report?.files ?? [];
  const chosen = list.filter((f) => checked.includes(f.path));
  const active = list[index];
  const relative = (path: string) =>
    path.startsWith(root) ? path.slice(root.replace(/[/\\]+$/u, "").length + 1) : path;
  const cancel = () => {
    if (!moving.current) {
      if (review) setReview(false);
      else close();
    }
  };
  const confirm = async () => {
    if (!review || !chosen.length || moving.current || error) return;
    const snapshot = current.current();
    if (
      !snapshot ||
      snapshot.roots.length !== scanned.current.length ||
      scanned.current.some((p) => !snapshot.roots.includes(p))
    ) {
      setError(snapshot ? retry : wait);
      return;
    }
    moving.current = true;
    setBusy(true);
    try {
      const count = await adapter.trashUnusedImages!(snapshot, chosen);
      setReport(undefined);
      setChecked([]);
      setReview(false);
      setMessage(
        zh ? "已移入废纸篓 " + count + " 张图片" : count + " images moved to Trash",
      );
      if (count < chosen.length)
        setError(
          (zh
            ? "移入失败，已停止。请检查文件后重新扫描。"
            : "Stopped moving files. Check the file and scan again. ") +
            relative(chosen[count]!.path),
        );
    } catch {
      setError(retry);
    } finally {
      moving.current = false;
      setBusy(false);
    }
  };
  useLayoutEffect(() => {
    if (busy) return;
    if (review && (!wasReview.current || error))
      back.current?.focus({ preventScroll: true });
    if (!review && wasReview.current) {
      const button = reviewButton.current;
      (button && !button.disabled ? button : back.current)?.focus({ preventScroll: true });
    }
    wasReview.current = review;
  }, [review, busy, error]);
  const pageSize = 80;
  return (
    <dialog
      ref={dialog}
      aria-modal="true"
      aria-labelledby={titleId}
      className="dialog-surface note-images unused-images"
      onCancel={(e) => {
        e.preventDefault();
        cancel();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header>
        <h2 id={titleId}>
          {review ? (zh ? "确认移入废纸篓" : "Review before moving to Trash") : title}
        </h2>
        <span title={root}>{target}</span>
        <button
          className="dialog-close"
          type="button"
          aria-label={zh ? "关闭" : "Close"}
          disabled={busy}
          onClick={close}
        >
          <CloseIcon />
        </button>
      </header>
      {!review && (
        <div className="unused-images__path" title={root}>
          <bdi>{root}</bdi>
        </div>
      )}
      {review ? (
        <div className="note-images__plan">
          <strong>
            {zh ? "仅清理以下目录" : "Only this folder"} · {root}
          </strong>
          {chosen.map((file) => (
            <div key={file.path}>
              <span>{relative(file.path)}</span>
              <span>{bytes(file.size)}</span>
            </div>
          ))}
          <p>
            {zh
              ? "其他窗口、代码、历史版本或撤销记录可能仍需这些图片。移入后请从系统废纸篓恢复。"
              : "Other projects, code, versions and undo history may still refer to these images. Restore them from system Trash if needed."}
          </p>
        </div>
      ) : report && active ? (
        <div className="note-images__body">
          <div className="note-images__list" key={page}>
            {list.slice(page * pageSize, (page + 1) * pageSize).map((file, n) => {
              const checkedNow = checked.includes(file.path);
              const path = relative(file.path);
              return (
                <div
                  key={file.path}
                  data-active={active.path === file.path}
                  data-checked={checkedNow}
                >
                  <input
                    type="checkbox"
                    aria-label={path}
                    checked={checkedNow}
                    disabled={!checkedNow && checked.length >= 32}
                    onChange={() => {
                      setIndex(page * pageSize + n);
                      setChecked(
                        checkedNow
                          ? checked.filter((p) => p !== file.path)
                          : [...checked, file.path],
                      );
                    }}
                  />
                  <button
                    type="button"
                    title={path}
                    aria-current={active.path === file.path || undefined}
                    onClick={() => setIndex(page * pageSize + n)}
                  >
                    <strong>{name(path)}</strong>
                    <span>{path.slice(0, -name(path).length) || "./"}</span>
                  </button>
                </div>
              );
            })}
          </div>
          <aside>
            <ImageSample key={active.path} path={active.path} zh={zh} />
            <strong>{relative(active.path)}</strong>
            <span>{bytes(active.size)}</span>
            {list.length > pageSize && (
              <div>
                <button
                  type="button"
                  disabled={!page}
                  onClick={() => {
                    setPage(page - 1);
                    setIndex((page - 1) * pageSize);
                  }}
                >
                  ‹ {zh ? "上页" : "Previous"}
                </button>
                {page + 1} / {Math.ceil(list.length / pageSize)}
                <button
                  type="button"
                  disabled={(page + 1) * pageSize >= list.length}
                  onClick={() => {
                    setPage(page + 1);
                    setIndex((page + 1) * pageSize);
                  }}
                >
                  {zh ? "下页" : "Next"} ›
                </button>
              </div>
            )}
          </aside>
        </div>
      ) : (
        <div role="status" className="note-images__plan">
          {message ||
            (error
              ? ""
              : report
                ? zh
                  ? "未发现可清理的图片"
                  : "No unused images found"
                : zh
                  ? "正在核对图片引用…"
                  : "Checking image references…")}
        </div>
      )}
      {error && (
        <p role="alert" className="note-images__error">
          {error}
        </p>
      )}
      <footer>
        <span>
          {review
            ? zh
              ? "已选 " + chosen.length + " 张"
              : chosen.length + " selected"
            : report &&
              (zh
                ? report.documents + " 篇文档 · " + list.length + " 张候选"
                : report.documents + " notes · " + list.length + " candidates")}
          {!review &&
            chosen.length > 0 &&
            (zh ? " · 已选 " + chosen.length + " 张" : " · " + chosen.length + " selected")}
          {chosen.length >= 32 && !review && (zh ? " · 已达 32 张上限" : " (limit)")}
          {chosen.length > 0 && " · " + bytes(chosen.reduce((sum, f) => sum + f.size, 0))}
        </span>
        {!busy && (error || !review) && (
          <button type="button" disabled={!report && !error && !message} onClick={rescan}>
            {zh ? "重新扫描" : "Rescan"}
          </button>
        )}
        <button ref={back} type="button" disabled={busy} onClick={cancel}>
          {review ? (zh ? "返回" : "Back") : zh ? "关闭" : "Close"}
        </button>
        {!!list.length &&
          (review ? (
            <button
              key="confirm"
              type="button"
              className="primary-button"
              disabled={!!error || busy}
              onClick={() => void confirm()}
            >
              {busy
                ? zh
                  ? "正在复核…"
                  : "Checking…"
                : zh
                  ? "移入废纸篓"
                  : "Move to Trash"}
            </button>
          ) : (
            <button
              ref={reviewButton}
              key="review"
              type="button"
              className="primary-button"
              disabled={!chosen.length || !!error}
              onClick={() => setReview(true)}
            >
              {zh ? "核对所选" : "Review"}
              {" (" + chosen.length + ")"}
            </button>
          ))}
      </footer>
    </dialog>
  );
}
