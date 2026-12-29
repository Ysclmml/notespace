import { restoreDialogFocus } from "../../app/shell/dialogFocus";
import { ChoiceMenu } from "../../app/shell/ChoiceMenu";
import {
  lazy,
  Suspense,
  useMemo,
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
} from "react";
import type { AppLocale } from "../../app/settings";
import "./ExportDialog.css";

const Preview = lazy(() =>
  import("./ExportPreview").then((m) => ({ default: m.ExportPreview })),
);
export type ExportFormat = "html" | "pdf";

export function ExportDialog({
  locale,
  initialFormat,
  chapters,
  content,
  path,
  pdfAvailable,
  onClose,
  onExport,
}: {
  readonly locale: AppLocale;
  readonly content?: string;
  readonly chapters?: readonly import("./buildHtmlExport").ExportChapter[];
  readonly path?: string;
  readonly initialFormat: ExportFormat;
  readonly pdfAvailable: boolean;
  readonly onClose: () => void;
  readonly onExport: (
    format: ExportFormat,
    allowRemoteImages: boolean,
    extras?: readonly import("./buildHtmlExport").ExportChapter[],
  ) => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const extras = useMemo(
    () => chapters?.filter((c) => c.documentPath && selected.includes(c.documentPath)),
    [chapters, selected],
  );
  const [preview, setPreview] = useState(false);
  const [format, setFormat] = useState(initialFormat);
  const [allowRemote, setAllowRemote] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const previewButton = useRef<HTMLButtonElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (pageRef.current) pageRef.current.scrollTop = 0;
  }, [preview]);
  const zh = locale === "zh-CN";
  useEffect(() => {
    const previous =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelRef.current
      ?.querySelector<HTMLButtonElement>('[role="combobox"]')
      ?.focus({ preventScroll: true });
    return () => {
      restoreDialogFocus(previous);
    };
  }, []);
  return (
    <div
      className="settings-dialog-layer"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) onClose();
      }}
    >
      <section
        ref={panelRef}
        className="dialog-surface export-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={zh ? "导出可分享文档" : "Export shareable document"}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            if (preview) {
              setPreview(false);
              previewButton.current?.focus({ preventScroll: true });
            } else onClose();
          }
          if (event.key !== "Tab") return;
          const fields = panelRef.current?.querySelectorAll<HTMLElement>(
            'input:enabled, button:enabled:not([tabindex="-1"])',
          );
          const first = fields?.[0],
            last = fields?.[fields.length - 1];
          if (!first || !last) return;
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }}
      >
        <header className="dialog-heading">
          <h2>{zh ? "导出文档" : "Export document"}</h2>
          {content !== undefined && (
            <button
              type="button"
              ref={previewButton}
              className="dialog-button export-dialog__preview"
              onClick={(event) => {
                event.currentTarget.focus({ preventScroll: true });
                setPreview(!preview);
              }}
            >
              {preview
                ? zh
                  ? "返回导出设置"
                  : "Back to options"
                : zh
                  ? "检查图片与分页预览"
                  : "Check images and preview pages"}
            </button>
          )}
        </header>
        <div className="export-dialog__page" ref={pageRef}>
          {preview && content !== undefined ? (
            <Suspense
              fallback={<p role="status">{zh ? "正在准备预览…" : "Preparing preview…"}</p>}
            >
              <Preview zh={zh} text={content} path={path} extras={extras} />
            </Suspense>
          ) : (
            <>
              <div className="export-dialog__format">
                {zh ? "格式" : "Format"}
                <ChoiceMenu
                  label={zh ? "格式" : "Format"}
                  value={format}
                  onChange={(next) => setFormat(next as ExportFormat)}
                  options={[
                    { value: "html", label: "HTML" },
                    {
                      value: "pdf",
                      disabled: !pdfAvailable,
                      label:
                        "PDF" +
                        (pdfAvailable
                          ? ""
                          : zh
                            ? "（目前支持 macOS）"
                            : " (macOS for now)"),
                    },
                  ]}
                />
              </div>
              <p>
                {zh
                  ? "包含当前修改、本地图片和 Mermaid 图表，原文件保持不变。"
                  : "Includes unsaved edits, local images and Mermaid diagrams. Export does not save or change the source file."}
              </p>
              {!!chapters?.length && (
                <section className="export-dialog__chapters">
                  <h3>
                    {zh ? "合并其他已打开的笔记" : "Include other open notes"}
                    <span>
                      {zh ? "含当前文档 " : "Including this note "}
                      {1 + (extras?.length ?? 0)} / 12
                    </span>
                  </h3>
                  <div>
                    {chapters.map(({ documentPath }) => (
                      <label key={documentPath} title={documentPath}>
                        <input
                          className="dialog-choice"
                          type="checkbox"
                          checked={selected.includes(documentPath!)}
                          disabled={
                            selected.length >= 11 && !selected.includes(documentPath!)
                          }
                          onChange={(e) => {
                            setSelected(
                              e.target.checked
                                ? [...selected, documentPath!]
                                : selected.filter((p) => p !== documentPath),
                            );
                          }}
                        />
                        {documentPath?.split(/[/\\]/u).slice(-2).join("/")}
                      </label>
                    ))}
                  </div>
                </section>
              )}
              <label className="export-dialog__remote">
                <input
                  className="dialog-choice"
                  type="checkbox"
                  checked={allowRemote}
                  onChange={(event) => setAllowRemote(event.currentTarget.checked)}
                />
                {zh
                  ? "下载并嵌入联网图片（仅本次导出）"
                  : "Download and embed online images (this export only)"}
              </label>
              <p className="export-dialog__note">
                {zh
                  ? "图片缺失、过大或图表渲染失败时将停止导出。"
                  : "Missing or oversized images and diagram errors stop the export."}
              </p>
            </>
          )}
        </div>
        <footer className="dialog-actions">
          <button className="dialog-button" type="button" onClick={onClose}>
            {zh ? "取消" : "Cancel"}
          </button>
          <button
            className="dialog-button dialog-button--primary"
            type="button"
            onClick={() =>
              extras?.length
                ? onExport(format, allowRemote, extras)
                : onExport(format, allowRemote)
            }
          >
            {zh ? "选择保存位置并导出" : "Choose destination and export"}
          </button>
        </footer>
      </section>
    </div>
  );
}
