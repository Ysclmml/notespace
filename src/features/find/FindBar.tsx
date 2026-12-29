import { useEffect, useRef } from "react";

import { translate } from "../../app/i18n";
import { ArrowRightIcon, CloseIcon, SearchIcon } from "../../app/shell/icons";
import type { usePageFind } from "./usePageFind";
import "./FindBar.css";

export function FindBar({
  find,
  locale = "zh-CN",
  readOnly = false,
}: {
  readonly find: ReturnType<typeof usePageFind>;
  readonly locale?: "zh-CN" | "en-US";
  readonly readOnly?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const canReplace = find.canReplace && !readOnly;
  const blocked = find.scopeError || !find.total;
  const { replaceOpen, toggleReplace } = find;
  const t = (key: Parameters<typeof translate>[1]) => translate(locale, key);
  useEffect(() => {
    if (!find.open) return;
    inputRef.current?.focus({ preventScroll: true });
    inputRef.current?.select();
  }, [find.open, find.request]);
  useEffect(() => {
    if (readOnly && replaceOpen) toggleReplace();
  }, [readOnly, replaceOpen, toggleReplace]);
  // Float the panel away from a first-line match. Never move the editor
  // or subscribe to scroll events to position a find control.
  const currentMatch = find.current;
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!find.open || !find.total) return;
    const frame = requestAnimationFrame(() => {
      const bar = panel.current;
      const anchor = bar?.parentElement;
      const pane = anchor?.closest(
        ".visual-markdown-editor-frame, .markdown-editor--source, .code-file-preview",
      );
      if (!bar || !anchor || !pane) return;
      const match = pane.querySelector(".page-find-match--current");
      if (!match) return;
      const content = anchor.getBoundingClientRect();
      const box = bar.getBoundingClientRect();
      const hit = match.getBoundingClientRect();
      if (
        hit.bottom <= box.top ||
        hit.top >= box.bottom ||
        hit.right <= box.left ||
        hit.left >= box.right
      )
        return;
      if (hit.bottom < content.bottom - box.height - 12) anchor.dataset.edge = "bottom";
      else if (hit.top > content.top + box.height + 12) delete anchor.dataset.edge;
    });
    return () => cancelAnimationFrame(frame);
  }, [
    find.open,
    find.total,
    currentMatch,
    find.query,
    find.options,
    find.scope,
    replaceOpen,
    find.preview,
  ]);
  if (!find.open) return null;
  const replaceLabel = blocked
    ? t("find.replaceAll")
    : locale === "zh-CN"
      ? `替换${find.scope ? "选区" : "全文"} ${find.total} 处`
      : `${find.scope ? "Replace selection" : "Replace all"} (${find.total})`;

  return (
    <div className="page-find-anchor">
      <section
        aria-label={t("find.currentPage")}
        className="page-find"
        lang={locale}
        ref={panel}
        role="search"
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            find.close();
          } else if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
            event.preventDefault();
            event.stopPropagation();
            if ((event.target as HTMLElement).dataset.replaceInput === "true") {
              if (canReplace && !blocked) find.replace(event.shiftKey);
            } else find.move(event.shiftKey ? -1 : 1);
          }
        }}
      >
        <div className="page-find__row">
          {canReplace && (
            <button
              aria-label={t(find.replaceOpen ? "find.hideReplace" : "find.showReplace")}
              aria-expanded={find.replaceOpen}
              onClick={find.toggleReplace}
              type="button"
            >
              <ArrowRightIcon width={16} height={16} />
            </button>
          )}
          <div className="search-field">
            <SearchIcon width={16} height={16} />
            <input
              aria-label={t("find.currentPage")}
              autoComplete="off"
              onChange={(event) => find.changeQuery(event.target.value)}
              placeholder={t("find.placeholder")}
              ref={inputRef}
              spellCheck={false}
              type="text"
              value={find.query}
            />
            {(["caseSensitive", "wholeWord"] as const).map((key, i) => {
              const label =
                locale === "zh-CN"
                  ? i
                    ? "全词匹配"
                    : "区分大小写"
                  : i
                    ? "Whole word"
                    : "Match case";
              return (
                <button
                  key={key}
                  type="button"
                  title={label}
                  aria-label={label}
                  aria-pressed={find.options[key]}
                  onClick={() => find.toggleOption(key)}
                >
                  {i ? "ab" : "Aa"}
                </button>
              );
            })}
          </div>
          <output aria-live="polite" className="page-find__count">
            {find.query &&
              !find.scopeError &&
              (find.total === 0
                ? t("find.noMatches")
                : translate(locale, "find.matchCount", {
                    current: find.current + 1,
                    total: find.total,
                  }))}
          </output>
          <button
            aria-label={t("find.previous")}
            disabled={!find.total}
            onClick={() => find.move(-1)}
            title={`${t("find.previous")} (⇧ Enter)`}
            type="button"
          >
            <ArrowRightIcon className="page-find__previous" width={17} height={17} />
          </button>
          <button
            aria-label={t("find.next")}
            disabled={!find.total}
            onClick={() => find.move(1)}
            title={`${t("find.next")} (Enter)`}
            type="button"
          >
            <ArrowRightIcon className="page-find__next" width={17} height={17} />
          </button>
          <button
            aria-label={t("find.close")}
            onClick={find.close}
            title={`${t("find.close")} (Esc)`}
            type="button"
          >
            <CloseIcon width={16} height={16} />
          </button>
        </div>
        {canReplace && find.replaceOpen && (
          <div className="page-find__row">
            <input
              aria-label={t("find.replaceWith")}
              autoComplete="off"
              data-replace-input="true"
              onChange={(event) => find.changeReplacement(event.target.value)}
              placeholder={t("find.replaceWith")}
              spellCheck={false}
              type="text"
              value={find.replacement}
            />
            <button
              className="page-find__replace-button"
              disabled={blocked}
              onClick={() => find.replace(false)}
              type="button"
            >
              {t("find.replace")}
            </button>
            <button
              className="page-find__replace-button"
              aria-label={t("find.replaceAll")}
              aria-description={blocked ? undefined : replaceLabel}
              disabled={blocked}
              onClick={() => find.replace(true)}
              type="button"
            >
              {replaceLabel}
            </button>
          </div>
        )}
        {canReplace &&
          (find.replaceOpen || find.scope || find.scopeError || find.options.skipCode) && (
            <div className="page-find__row page-find__filters">
              <button
                type="button"
                aria-pressed={!!find.scope && !find.scopeError}
                onClick={find.toggleScope}
              >
                {locale === "zh-CN" ? "仅选区" : "Selection"}
              </button>
              {find.canSkipCode && (
                <button
                  type="button"
                  aria-pressed={find.options.skipCode}
                  onClick={() => find.toggleOption("skipCode")}
                >
                  {locale === "zh-CN" ? "跳过代码块" : "Skip code blocks"}
                </button>
              )}
              <button
                type="button"
                hidden={!find.replaceOpen}
                aria-expanded={!!find.preview}
                onClick={find.togglePreview}
                disabled={blocked && !find.preview}
              >
                {locale === "zh-CN"
                  ? find.preview
                    ? "关闭预览"
                    : "替换预览"
                  : find.preview
                    ? "Close preview"
                    : "Preview"}
              </button>
            </div>
          )}
        {canReplace && find.scopeError && (
          <div className="page-find__row page-find__filters">
            <span role="alert" className="page-find__error">
              {locale === "zh-CN"
                ? find.scope
                  ? "选区已失效，请重新选择后点「仅选区」。"
                  : "请先选中文字，再点「仅选区」。"
                : "Select text, then click Selection."}
            </span>
            <button type="button" onClick={find.clearScope}>
              {locale === "zh-CN" ? "改为全文" : "Use whole document"}
            </button>
          </div>
        )}
        {canReplace && find.replaceOpen && find.preview && (
          <div
            className="page-find__preview"
            aria-label={locale === "zh-CN" ? "替换示例" : "Replacement examples"}
          >
            <strong>
              {locale === "zh-CN" ? "预览" : "Preview"} · {find.preview.rows.length} /{" "}
              {find.preview.count}
            </strong>
            {find.preview.rows.map((r, i) => (
              <div key={i}>
                {r.before}
                <del>{r.hit}</del>
                <ins>
                  {find.replacement.slice(0, 64)}
                  {find.replacement.length > 64 ? "…" : ""}
                </ins>
                {r.after}
              </div>
            ))}
          </div>
        )}
        {canReplace && find.replaceError && (
          <p className="page-find__error" role="alert">
            {find.replaceError === "stale"
              ? locale === "zh-CN"
                ? "正文已变化，请重新预览。"
                : "Document changed. Refresh the preview."
              : t(
                  find.replaceError === "composing"
                    ? "find.replaceUnavailable"
                    : "find.replaceRejected",
                )}
          </p>
        )}
      </section>
    </div>
  );
}
