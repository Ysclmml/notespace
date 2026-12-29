import { useEffect, useRef, useState } from "react";
import { prepareMarkdownImageSource } from "../editor/imageSource";
import { prepareShareableHtml } from "./prepareShareableHtml";
import { exportErrorMessage } from "./exportErrorMessage";

// Use an inert template, never a browsing context. No external requests,
// scripts, links, interactive form controls or changes to the editor's DOM.
function previewDocument(html: string) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const main = template.content.querySelector("main");
  const style = template.content.querySelector("style");
  if (!main || !style) throw Error("Invalid preview");
  const links = main.querySelectorAll("a[href]");
  links.forEach((el) => el.removeAttribute("href"));
  main.querySelectorAll("input").forEach((el) => (el.disabled = true));
  main.querySelectorAll("img").forEach((el) => {
    el.dataset.key = el.getAttribute("src") ?? "";
    el.removeAttribute("src");
    el.loading = "lazy";
  });
  style.textContent =
    style.textContent?.replace(":root", ":host") +
    " :host{display:block;min-width:0;background:white;pointer-events:none}main{box-sizing:border-box;width:174mm;max-width:none;padding:1px;font-size:11pt;column-width:174mm;column-gap:18mm;column-fill:auto;height:261mm;}img{max-height:240mm;object-fit:contain}tr,img,pre,figure{break-inside:avoid}h1,h2,h3,h4{break-after:avoid}pre,pre code{overflow-wrap:anywhere;white-space:pre-wrap} .table-scroll{overflow:visible} table{width:100%;table-layout:fixed} td,th{min-width:0;padding:.4em .5em} .missing{display:inline-block;color:#992222}";
  return { style, main, links: links.length };
}
export function ExportPreview({
  zh,
  text,
  extras,
  path,
}: {
  zh: boolean;
  text: string;
  extras?: readonly import("./buildHtmlExport").ExportChapter[];
  path?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState(zh ? "正在检查…" : "Checking…");
  const [info, setInfo] = useState({
    missing: [] as string[],
    links: 0,
    pictures: 0,
    remote: 0,
    wide: 0,
    pages: 1,
  });
  const [page, setPage] = useState(1);
  useEffect(() => {
    const host = ref.current!;
    const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
    let stopped = false,
      observer: ResizeObserver | undefined;
    async function build() {
      const { html, images } = await prepareShareableHtml(
        text,
        {
          documentPath: path,
          title:
            path
              ?.split(/[/\\]/u)
              .at(-1)
              ?.replace(/\.(md|markdown)$/iu, "") ?? "Preview",
        },
        extras,
      );
      if (stopped) return;
      setPage(1);
      const { style, main, links } = previewDocument(html);
      const missing = new Set<string>();
      const wide = Array.from(main.querySelectorAll("table")).filter((table) =>
        Array.from(table.rows).some((row) => row.cells.length > 5),
      ).length;
      const remote = images.filter((i) => !i.source.startsWith("file:")).length;
      const nodes = new Map<string, HTMLImageElement[]>();
      const pictures = main.querySelectorAll("img");
      for (const img of pictures) {
        const key = img.dataset.key!;
        const list = nodes.get(key) ?? [];
        list.push(img);
        nodes.set(key, list);
      }
      const update = () => {
        if (stopped || !main.isConnected) return;
        const pages = Math.max(
          1,
          Math.round((main.scrollWidth + 68) / (main.clientWidth + 68)),
        );
        host.style.height = (host.clientWidth / 174) * 261 + "px";
        main.style.transformOrigin = "left top";
        main.style.scale = String(host.clientWidth / main.clientWidth);
        setInfo({
          missing: [...missing],
          remote,
          wide,
          pages,
          links,
          pictures: pictures.length,
        });
        setPage((p) => Math.min(p, pages));
      };
      for (const image of images) {
        const local = image.source.startsWith("file:");
        const group = nodes.get(image.id) ?? [];
        const fail = (img: HTMLImageElement) => {
          if (stopped) return;
          if (local) missing.add(image.source);
          const span = document.createElement("span");
          span.className = "missing";
          span.textContent =
            img.alt ||
            (local
              ? zh
                ? "图片缺失"
                : "Missing image"
              : zh
                ? "联网图片"
                : "Online image");
          img.replaceWith(span);
          update();
        };
        if (!local) {
          group.forEach(fail);
          continue;
        }
        try {
          const src = await prepareMarkdownImageSource(path ?? "", image.source);
          if (stopped) return;
          for (const img of group) {
            img.onload = update;
            img.onerror = () => fail(img);
            img.src = src;
          }
        } catch {
          group.forEach(fail);
        }
      }
      if (stopped) return;
      root.replaceChildren(style, main);
      update();
      if (typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(update);
        observer.observe(host);
      }
      setStatus("");
    }
    void build().catch((e) => {
      if (!stopped)
        setStatus(
          exportErrorMessage(
            e,
            zh ? "zh-CN" : "en-US",
            zh
              ? "无法预览，请检查图片和图表"
              : "Preview unavailable. Check images and diagrams.",
          ),
        );
    });
    return () => {
      stopped = true;
      observer?.disconnect();
      root.replaceChildren();
    };
  }, [path, text, zh, extras]);
  useEffect(() => {
    const main = ref.current?.shadowRoot?.querySelector("main");
    if (main) main.style.transform = "translateX(-" + (page - 1) * 192 + "mm)";
  }, [page, info]);
  return (
    <section aria-label={zh ? "分页预览" : "Page preview"}>
      {status ? (
        <p role="status">{status}</p>
      ) : (
        <>
          <div className="preview-tools">
            <button
              className="dialog-button"
              type="button"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              {zh ? "上一页" : "Previous"}
            </button>
            <span>
              {zh ? "A4 估算" : "A4 estimate"} · {page} / {info.pages}
            </span>
            <button
              className="dialog-button"
              type="button"
              disabled={page >= info.pages}
              onClick={() => setPage(page + 1)}
            >
              {zh ? "下一页" : "Next"}
            </button>
          </div>
          <div role="status" className="preview-counts">
            <div>
              {zh ? "图片 " : "Images "}
              {info.pictures} · {zh ? "链接 " : "Links "}
              {info.links}
            </div>
            {zh ? "本地缺图 " : "Missing "}
            {info.missing.length} · {zh ? "未加载联网图 " : "Online skipped "}
            {info.remote} · {zh ? "宽表（6 列及以上）" : "Tables (6+ columns) "}
            {info.wide}
          </div>
          {info.missing.map((url) => (
            <div key={url} className="preview-path">
              {url}
            </div>
          ))}
        </>
      )}
      <div className="preview-sheet" ref={ref} />
    </section>
  );
}
