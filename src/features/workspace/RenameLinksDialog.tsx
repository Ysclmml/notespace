import { useLayoutEffect, useRef, useState } from "react";
import { useI18n } from "../../app/i18n";
import type { ReferencePlan, ReferenceFile } from "./renameReferences";
import "./RenameLinksDialog.css";

export type RenamePrompt =
  | { phase: "scanning"; cancel: () => void }
  | {
      phase: "review";
      moveFrom?: string;
      name: string;
      plan: ReferencePlan;
      resolve: (files: ReferenceFile[] | null) => void;
    }
  | { phase: "saving"; moved?: boolean; rebasing?: ReferenceFile }
  | { phase: "failed"; moved?: boolean; paths: string[]; close: () => void };

function readablePath(path: string) {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
}

function Changes({ edits }: { edits: ReferenceFile["edits"] }) {
  const { locale } = useI18n();
  const zh = locale === "zh-CN";
  const row = (edit: ReferenceFile["edits"][number]) => (
    <span className="rename-links__change" key={edit.start}>
      <span title={edit.before}>{readablePath(edit.before)}</span> →{" "}
      <span title={edit.after}>{readablePath(edit.after)}</span>
    </span>
  );
  const [page, setPage] = useState(0);
  // Keep the preview bounded even when one file has thousands of links.
  const pageSize = 5;
  const start = page * pageSize;
  return (
    <>
      {edits.slice(start, start + pageSize).map(row)}
      {edits.length > pageSize && (
        <div className="rename-links__pages">
          <span aria-live="polite">
            {start + 1}–{Math.min(start + pageSize, edits.length)} / {edits.length}
          </span>
          <button type="button" disabled={!page} onClick={() => setPage(page - 1)}>
            {zh ? "上一页" : "Previous"}
          </button>
          <button
            type="button"
            disabled={start + pageSize >= edits.length}
            onClick={() => setPage(page + 1)}
          >
            {zh ? "下一页" : "Next"}
          </button>
        </div>
      )}
    </>
  );
}

export function RenameLinksDialog({ prompt }: { prompt: RenamePrompt }) {
  const { t, locale } = useI18n();
  const zh = locale === "zh-CN";
  const dialog = useRef<HTMLElement>(null);
  const [excluded, setExcluded] = useState(new Set<string>());
  const review = prompt.phase === "review" ? prompt : null;
  const files = review?.plan.files ?? [];
  const assets = review?.plan.attachments ?? [];
  const uncertain =
    assets.filter((a) => a.status !== "present").length + (review?.plan.uninspected ?? 0);
  const selected = files.filter((file) => !excluded.has(file.path));
  const count = files.reduce((sum, file) => sum + file.edits.length, 0);
  const cancel = () => {
    if (prompt.phase === "review") prompt.resolve(null);
    if (prompt.phase === "scanning") prompt.cancel();
    if (prompt.phase === "failed") prompt.close();
  };
  useLayoutEffect(() => {
    const el = dialog.current!;
    (el.querySelector<HTMLButtonElement>("footer button") ?? el).focus({
      preventScroll: true,
    });
  }, [prompt.phase]);
  const title = review?.moveFrom
    ? zh
      ? "确认移动"
      : "Confirm move"
    : prompt.phase === "failed" && prompt.moved
      ? zh
        ? "已移动，部分链接未更新"
        : "Moved with some links unchanged"
      : prompt.phase === "scanning"
        ? t("refs.scanning")
        : prompt.phase === "saving"
          ? prompt.moved
            ? zh
              ? "正在移动并更新链接…"
              : "Moving and updating links…"
            : t("refs.saving")
          : prompt.phase === "failed"
            ? t("refs.failed")
            : files.length
              ? t("refs.title")
              : t("refs.incomplete");
  return (
    <div
      className="settings-dialog-layer"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) cancel();
      }}
    >
      <section
        className="settings-dialog confirmation-dialog rename-links"
        aria-modal="true"
        aria-label={title}
        role="dialog"
        tabIndex={-1}
        ref={dialog}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") {
            event.stopPropagation();
            event.preventDefault();
            cancel();
          }
          if (event.key !== "Tab") return;
          const controls = event.currentTarget.querySelectorAll<HTMLElement>(
            "button:enabled,input:enabled",
          );
          const first = controls[0],
            last = controls[controls.length - 1];
          if (!first || !last) {
            event.preventDefault();
            return;
          }
          if (event.shiftKey && event.target === first) {
            event.preventDefault();
            last.focus();
          }
          if (!event.shiftKey && event.target === last) {
            event.preventDefault();
            first.focus();
          }
        }}
      >
        <header className="settings-dialog__titlebar">
          <h2>{title}</h2>
        </header>
        <div className="confirmation-dialog__body">
          {review && (
            <>
              {review.moveFrom ? (
                <>
                  <p>
                    {review.moveFrom} → {review.name}
                  </p>
                  {(assets.length > 0 || uncertain > 0) && (
                    <section className="rename-links__assets">
                      <h3>
                        {zh
                          ? `附件 ${assets.length + (review.plan.uninspected ?? 0)} · 需核对 ${uncertain} · 原件留在原处`
                          : `Attachments ${assets.length + (review.plan.uninspected ?? 0)} · Check ${uncertain} · Originals stay in place`}
                      </h3>
                      {assets.map((a) => (
                        <div
                          key={a.path}
                          className={
                            a.status === "present"
                              ? "rename-links__change"
                              : "rename-links__warning"
                          }
                        >
                          {zh
                            ? {
                                present: "可读",
                                missing: "缺失",
                                unreadable: "不可读",
                                unchecked: "未检查",
                              }[a.status]
                            : a.status}{" "}
                          · {a.path}
                        </div>
                      ))}
                      {!!review.plan.uninspected && (
                        <div>
                          {zh ? "超出检查上限" : "Over limit"} · {review.plan.uninspected}
                        </div>
                      )}
                    </section>
                  )}
                  {count > 0 && (
                    <p>
                      {zh
                        ? `${files.length} 篇文档，${count} 处链接或图片。未更新的相对路径可能失效。`
                        : `${count} links or images in ${files.length} files. Unchanged relative paths may break.`}
                    </p>
                  )}
                </>
              ) : (
                <p>
                  {t("refs.summary", { name: review.name, files: files.length, count })}
                </p>
              )}
              {files.length > 0 && <p className="rename-links__hint">{t("refs.hint")}</p>}
              {review.plan.skipped > 0 && (
                <p className="rename-links__warning">
                  {t("refs.skipped", { count: review.plan.skipped })}
                </p>
              )}
              {files.map((file) => (
                <div key={file.path} className="rename-links__file">
                  <label>
                    <input
                      className="dialog-choice"
                      type="checkbox"
                      checked={!excluded.has(file.path)}
                      aria-label={file.label}
                      onChange={(e) => {
                        const next = new Set(excluded);
                        if (e.target.checked) next.delete(file.path);
                        else next.add(file.path);
                        setExcluded(next);
                      }}
                    />
                    <span>
                      <strong>{file.label}</strong>
                      {file.dirty && <small>{t("refs.draft")}</small>}
                    </span>
                  </label>
                  <Changes edits={file.edits} />
                </div>
              ))}
            </>
          )}
          {prompt.phase === "failed" && (
            <>
              <p>{t("refs.retry")}</p>
              <ul>
                {prompt.paths.map((path, i) => (
                  <li key={i}>{path}</li>
                ))}
              </ul>
            </>
          )}
        </div>
        {prompt.phase !== "saving" && (
          <footer className="settings-dialog__footer confirmation-dialog__footer">
            <button type="button" className="settings-reset-button" onClick={cancel}>
              {t(prompt.phase === "failed" ? "common.close" : "common.cancel")}
            </button>
            {review && (
              <button
                type="button"
                className="settings-reset-button"
                onClick={() => review.resolve([])}
              >
                {review.moveFrom ? (zh ? "仅移动" : "Move only") : t("refs.only")}
              </button>
            )}
            {review && files.length > 0 && (
              <button
                type="button"
                disabled={!selected.length}
                className="primary-button"
                onClick={() => review.resolve(selected)}
              >
                {review.moveFrom
                  ? zh
                    ? "移动并更新"
                    : "Move and update"
                  : t("refs.update", { count: selected.length })}
              </button>
            )}
          </footer>
        )}
      </section>
    </div>
  );
}
