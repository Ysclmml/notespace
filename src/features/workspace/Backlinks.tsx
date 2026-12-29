import { restoreDialogFocus } from "../../app/shell/dialogFocus";
import { CloseIcon, SearchIcon } from "../../app/shell/icons";
import { useEffect, useRef, useState } from "react";
import type { findBacklinks, IncomingLink, ReferenceSkipReasons } from "./renameReferences";
import "./Backlinks.css";

const skipLabels: Record<keyof ReferenceSkipReasons, [string, string]> = {
  budget: ["本次扫描达到上限", "Scan limit reached"],
  oversized: ["单篇过大", "Too large"],
  unsupported: ["文件类型或路径不支持", "Unsupported type or path"],
  unreadable: ["无法读取", "Could not read"],
  blocked: ["文件预检未通过", "Preflight blocked"],
  conflict: ["存在外部更改", "External changes"],
  parse: ["解析失败或超时", "Parse failure or timeout"],
  unknown: ["原因未记录", "Reason unavailable"],
};

function skipSummary(reasons: ReferenceSkipReasons, zh: boolean) {
  return (Object.keys(skipLabels) as (keyof ReferenceSkipReasons)[])
    .filter((k) => reasons[k])
    .map((k) => skipLabels[k][zh ? 0 : 1] + " " + reasons[k])
    .join(" · ");
}

type Report = Awaited<ReturnType<typeof findBacklinks>> & {
  checked?: number;
  tooLarge?: boolean;
};
export function Backlinks({
  name,
  inspect = false,
  locale,
  scan,
  onOpen,
  onClose,
}: {
  name: string;
  inspect?: boolean;
  locale: string;
  scan: (signal: AbortSignal, mentions?: boolean, alias?: string) => Promise<Report>;
  onOpen: (link: IncomingLink) => void;
  onClose: () => void;
}) {
  const [report, setReport] = useState<Report | null>(null);
  const [alias, setAlias] = useState("");
  const [draft, setDraft] = useState("");
  const [mentions, setMentions] = useState(false);
  const [failed, setFailed] = useState(false);
  const [run, setRun] = useState(0);
  const [filter, setFilter] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const zh = locale === "zh-CN";
  const title = inspect
    ? zh
      ? "检查本篇链接和图片"
      : "Check local links and images"
    : zh
      ? "反向引用"
      : "Backlinks";
  useEffect(() => {
    const controller = new AbortController();
    scan(controller.signal, mentions, mentions ? alias : undefined).then(
      (res) => {
        if (!controller.signal.aborted) setReport(res);
      },
      () => {
        if (!controller.signal.aborted) setFailed(true);
      },
    );
    return () => controller.abort();
  }, [run, scan, mentions, alias]);
  useEffect(() => {
    const prior = document.activeElement;
    input.current?.focus({ preventScroll: true });
    return () => {
      restoreDialogFocus(prior);
    };
  }, []);
  const query = filter.toLocaleLowerCase().trim();
  const results = report?.links.filter((row) =>
    (row.label + " " + row.snippet).toLocaleLowerCase().includes(query),
  );
  return (
    <div
      className="settings-dialog-layer"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        className="settings-dialog confirmation-dialog backlinks"
        aria-modal="true"
        role="dialog"
        aria-label={title}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onClose();
            return;
          }
          if (e.key === "Tab") {
            const buttons = [
              ...e.currentTarget.querySelectorAll<HTMLElement>(
                "input,button:not(:disabled)",
              ),
            ];
            const i = buttons.indexOf(e.target as HTMLElement);

            e.preventDefault();
            buttons[(i + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
          }
          if (e.key === "Enter" && e.target === input.current && results?.[0]) {
            e.preventDefault();
            onOpen(results[0]);
          }
          if (e.target instanceof HTMLInputElement && e.target !== input.current) return;
          if ((e.key === "ArrowDown" || e.key === "ArrowUp") && results?.length) {
            e.preventDefault();
            const items = [
              ...e.currentTarget.querySelectorAll<HTMLButtonElement>(".backlinks__entry"),
            ];
            const current = items.indexOf(e.target as HTMLButtonElement);
            const step = e.key === "ArrowDown" ? 1 : -1;
            items[
              current < 0
                ? step === 1
                  ? 0
                  : items.length - 1
                : (current + items.length + step) % items.length
            ]?.focus();
          }
        }}
      >
        <header className="settings-dialog__titlebar">
          <h2>
            {title} · {name}
          </h2>
          <button
            className="dialog-close"
            type="button"
            aria-label={(zh ? "关闭" : "Close ") + (zh ? title : title.toLowerCase())}
            onClick={onClose}
          >
            <CloseIcon />
          </button>
        </header>
        <div className="backlinks__bar">
          {!inspect && (
            <button
              type="button"
              className="dialog-button"
              aria-pressed={mentions}
              title={zh ? "按文件名查找正文提及" : "Search prose for this file name"}
              onClick={() => {
                setReport(null);
                setFailed(false);
                setAlias("");
                setDraft("");
                setMentions(!mentions);
                input.current?.focus({ preventScroll: true });
                setFilter("");
              }}
            >
              {mentions ? (zh ? "返回反链" : "Backlinks") : zh ? "未链接提及" : "Mentions"}
            </button>
          )}
          <div className="search-field">
            <SearchIcon width="16" height="16" />
            <input
              autoComplete="off"
              ref={input}
              aria-label={
                inspect
                  ? zh
                    ? "筛选路径"
                    : "Filter paths"
                  : zh
                    ? "筛选引用"
                    : "Filter backlinks"
              }
              placeholder={
                inspect
                  ? zh
                    ? "筛选缺失的目标路径"
                    : "Filter missing paths"
                  : zh
                    ? "筛选文件名或引用内容"
                    : "Filter by file or text"
              }
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="dialog-button"
            disabled={!report && !failed}
            onClick={() => {
              setReport(null);
              setFailed(false);
              setRun((n) => n + 1);
              input.current?.focus({ preventScroll: true });
            }}
          >
            {zh ? "刷新" : "Refresh"}
          </button>
        </div>
        <div className="confirmation-dialog__body">
          {mentions && (
            <form
              className="backlinks__bar"
              onSubmit={(e) => {
                e.preventDefault();
                setReport(null);
                setFilter("");
                setFailed(false);
                setAlias(draft.trim());
                e.currentTarget.querySelector("input")?.focus({ preventScroll: true });
                setRun((n) => n + 1);
              }}
            >
              <input
                className="dialog-field"
                aria-label={zh ? "查找别名" : "Find alias"}
                maxLength={80}
                placeholder={
                  zh ? "输入别名，留空按文件名查找" : "Alias or leave blank for file name"
                }
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
              <button type="submit" className="dialog-button">
                {zh ? "查找提及" : "Find mentions"}
              </button>
            </form>
          )}
          <p role="status">
            {failed
              ? zh
                ? "读取失败，请刷新重试"
                : "Scan failed. Try refreshing."
              : !report
                ? inspect
                  ? zh
                    ? "正在检查本篇文件…"
                    : "Checking this note…"
                  : zh
                    ? "正在检查已打开工作区中的链接…"
                    : "Checking open workspaces…"
                : inspect
                  ? report.tooLarge
                    ? zh
                      ? "文档超过检查上限"
                      : "Note too large to inspect"
                    : zh
                      ? "已检查 " +
                        report.checked +
                        " 处，缺失 " +
                        report.count +
                        " 处，跳过 " +
                        report.skipped +
                        " 处。仅检查本篇明确的本地文件路径，最多列出 200 处。"
                      : "Checked " +
                        report.checked +
                        ", missing " +
                        report.count +
                        ", skipped " +
                        report.skipped +
                        ". Explicit local file paths only. Up to 200 shown."
                  : mentions
                    ? (zh ? "未链接提及 · " : "Unlinked mentions · ") +
                      Math.min(report.count, 200) +
                      (report.count > 200 ? "+" : "") +
                      (report.skipped
                        ? (zh ? " · 跳过 " : " · Skipped ") + report.skipped
                        : "")
                    : zh
                      ? "已打开的工作区中有 " +
                        report.count +
                        " 处引用" +
                        (report.count > 200 ? "，显示前 200 处" : "") +
                        (report.skipped ? "，跳过 " + report.skipped + " 篇" : "")
                      : report.count +
                        " links in open workspaces" +
                        (report.count > 200 ? " (first 200 shown)" : "") +
                        (report.skipped ? " · " + report.skipped + " skipped" : "")}
            {!inspect && report?.skipped && report.skipReasons ? (
              <span className="backlinks__reasons">
                {skipSummary(report.skipReasons, zh)}
              </span>
            ) : null}
          </p>
          {report && !!report.count && !results?.length && (
            <p>{zh ? "没有匹配的引用" : "No matching backlinks"}</p>
          )}
          {results?.map((link) => (
            <button
              type="button"
              key={JSON.stringify([link.path, link.line, link.column])}
              className="backlinks__entry"
              onClick={() => onOpen(link)}
            >
              <strong>
                {link.label} · {zh ? "第 " + link.line + " 行" : "Line " + link.line}
                {link.dirty ? (zh ? " · 草稿" : " · Draft") : ""}
              </strong>
              <span>{link.snippet}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
