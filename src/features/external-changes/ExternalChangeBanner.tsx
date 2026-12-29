import type { DesktopAdapter } from "../../infrastructure/tauri/desktopAdapter";
import { compareLines } from "./compare";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../app/i18n";
import type { DocumentSession } from "../../app/state";
import "./ExternalChangeBanner.css";

export function ExternalChangeBanner({
  adapter,
  session,
  onReload,
  onOverwrite,
  onSaveAs,
}: {
  adapter: DesktopAdapter;
  session: DocumentSession;
  onReload: () => Promise<void>;
  onOverwrite: () => Promise<void>;
  onSaveAs: () => void;
}) {
  const { t, locale } = useI18n();
  const zh = locale === "zh-CN";
  const [compare, setCompare] = useState(false);
  const [confirmation, setConfirmation] = useState<"reload" | "overwrite" | null>(null);
  const [busy, setBusy] = useState(false);
  if (!session.externalChange) return null;
  const run = async (action: "reload" | "overwrite") => {
    setConfirmation(null);
    setBusy(true);
    try {
      await (action === "reload" ? onReload() : onOverwrite());
    } finally {
      setBusy(false);
    }
  };
  return (
    <aside className="external-change-banner" aria-label={t("external.title")}>
      <p role="status">
        {t(
          confirmation
            ? `external.confirm${confirmation === "reload" ? "Reload" : "Overwrite"}`
            : `external.${session.externalChange.status}`,
        )}
      </p>
      <div className="external-change-banner__actions">
        {compare && (
          <ChangePreview
            key={JSON.stringify([session.path, session.externalChange.revision])}
            adapter={adapter}
            session={session}
            zh={zh}
            close={() => setCompare(false)}
          />
        )}
        {confirmation ? (
          <>
            <button disabled={busy} onClick={() => setConfirmation(null)} type="button">
              {t("common.cancel")}
            </button>
            <button disabled={busy} onClick={() => void run(confirmation)} type="button">
              {t("common.confirm")}
            </button>
          </>
        ) : (
          <>
            {session.externalChange.status === "modified" && (
              <button type="button" disabled={busy} onClick={() => setCompare(true)}>
                {zh ? "对比差异" : "Compare"}
              </button>
            )}
            {session.externalChange.status !== "missing" && (
              <button
                disabled={busy}
                onClick={() =>
                  session.dirty ? setConfirmation("reload") : void run("reload")
                }
                type="button"
              >
                {t("external.reload")}
              </button>
            )}
            {session.externalChange.status === "modified" &&
              session.externalChange.revision && (
                <button
                  disabled={busy}
                  onClick={() => setConfirmation("overwrite")}
                  type="button"
                >
                  {t("external.overwrite")}
                </button>
              )}
            <button disabled={busy} onClick={onSaveAs} type="button">
              {t("menu.saveAs")}
            </button>
          </>
        )}
      </div>
    </aside>
  );
}

function ChangePreview({
  adapter,
  session,
  zh,
  close,
}: {
  adapter: DesktopAdapter;
  session: DocumentSession;
  zh: boolean;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [result, setResult] = useState<ReturnType<typeof compareLines> | "failed" | null>(
    null,
  );
  const revision = session.externalChange?.revision;
  const { text, path } = session;
  useEffect(() => {
    const el = dialog.current!;
    if (el.showModal) el.showModal();
    else el.open = true;
    return () => el.close?.();
  }, []);
  useEffect(() => {
    let alive = true;
    void adapter
      .openDocument(path)
      .then((file) => {
        if (!alive) return;
        if (
          file.status !== "editable" ||
          file.path !== path ||
          (revision && file.diskRevision !== revision)
        ) {
          setResult("failed");
          return;
        }
        setResult(compareLines(file.content, text));
      })
      .catch(() => {
        if (alive) setResult("failed");
      });
    return () => {
      alive = false;
    };
  }, [adapter, path, text, revision]);
  return (
    <dialog
      ref={dialog}
      className="change-preview"
      aria-modal="true"
      aria-label={zh ? "磁盘与草稿对比" : "Compare disk and draft"}
      onCancel={close}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          close();
        }
      }}
    >
      <header>
        <strong>{zh ? "磁盘与草稿对比" : "Compare disk and draft"}</strong>
        <button type="button" onClick={close}>
          {zh ? "关闭" : "Close"}
        </button>
      </header>
      <p>{path}</p>
      <div className="change-preview__lines" tabIndex={0}>
        {!result ? (
          zh ? (
            "读取中…"
          ) : (
            "Loading…"
          )
        ) : result === "failed" ? (
          zh ? (
            "文件已变化或不可读，请关闭后重试。"
          ) : (
            "File changed or unavailable. Close and retry."
          )
        ) : (
          <>
            {result.ranges && !!result.changes.length && (
              <p>{zh ? "差异较多，显示变动范围。" : "Showing changed ranges."}</p>
            )}
            {result.truncated && (
              <p>
                {zh
                  ? result.changes.length
                    ? "仅显示部分差异。"
                    : "内容过大，无法预览。请先另存草稿。"
                  : "Preview size limit reached."}
              </p>
            )}
            {!result.truncated &&
              !result.changes.length &&
              (zh ? "两份内容相同" : "Contents identical")}
            {result.changes.map((row) => (
              <div key={row.kind + row.line} data-side={row.kind}>
                <span>
                  {row.kind === "disk"
                    ? zh
                      ? "− 磁盘"
                      : "− Disk"
                    : zh
                      ? "+ 草稿"
                      : "+ Draft"}{" "}
                  {row.line}
                </span>
                <code>{row.text || "↵"}</code>
              </div>
            ))}
          </>
        )}
      </div>
    </dialog>
  );
}
