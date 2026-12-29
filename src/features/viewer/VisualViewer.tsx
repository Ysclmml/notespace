import { ArrowLeftIcon, ArrowRightIcon, CloseIcon, PlusIcon } from "../../app/shell/icons";
import { restoreDialogFocus } from "../../app/shell/dialogFocus";
import {
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { useI18n } from "../../app/i18n";
import { markdownImagePath, prepareMarkdownImageSource } from "../editor/imageSource";
import { AppSettingsContext } from "../../app/settings/context";
import { diagramForDisplay, flowchartPreview } from "../editor/diagramAppearance";
import { renderMermaidSvg } from "../editor/mermaidRenderer";
import type { PreviewVisual } from "./model";
import { isAssetImageSource } from "../image-actions/imageActions";
import "./VisualViewer.css";

interface Point {
  readonly x: number;
  readonly y: number;
}

interface Size {
  readonly width: number;
  readonly height: number;
}

interface Viewport {
  readonly scale: number;
  readonly offset: Point;
}

interface VisualViewerProps {
  readonly visual: PreviewVisual;
  readonly onClose: () => void;
}

const MIN_SCALE = 0.12;
const MAX_SCALE = 8;

function diagramAxis(pos: number, extra: number) {
  return extra > 0 ? Math.max(-extra - 24, Math.min(24, pos)) : -extra / 2;
}

function fittingScale(stage: HTMLElement, size: Size, padding: number) {
  return Math.min(
    Math.max(1, stage.clientWidth - padding * 2) / size.width,
    Math.max(1, stage.clientHeight - padding * 2) / size.height,
    MAX_SCALE,
  );
}

function contentSize(element: HTMLElement): Size | null {
  const svg = element.querySelector("svg");
  if (svg) {
    const box = svg.viewBox?.baseVal;
    if (box && box.width > 0 && box.height > 0) {
      return { width: box.width, height: box.height };
    }
    const viewBox = svg
      .getAttribute("viewBox")
      ?.trim()
      .split(/[\s,]+/u)
      .map(Number);
    if (viewBox?.length === 4 && viewBox.every(Number.isFinite)) {
      const [, , width, height] = viewBox as [number, number, number, number];
      if (width > 0 && height > 0) return { width, height };
    }
    const bounds = svg.getBoundingClientRect();
    if (bounds.width > 0 && bounds.height > 0) {
      return { width: bounds.width, height: bounds.height };
    }
  }
  const image = element.querySelector("img");
  if (image?.naturalWidth && image.naturalHeight) {
    return { width: image.naturalWidth, height: image.naturalHeight };
  }
  return null;
}

interface GalleryControls {
  index: number;
  count: number;
  move: (direction: number) => void;
}
function VisualViewerInstance({
  visual,
  onClose,
  navigation,
  rememberFocus,
}: VisualViewerProps & {
  navigation?: GalleryControls;
  rememberFocus: (previous: HTMLElement) => void;
}) {
  const { t, locale } = useI18n();
  const diagramStyle = use(AppSettingsContext)?.settings.diagramStyle ?? "engineering";
  const imageReference = visual.kind === "image" ? visual.reference : undefined;
  const documentPath = visual.kind === "image" ? visual.documentPath : undefined;
  const prepareLocalImage =
    imageReference !== undefined &&
    documentPath !== undefined &&
    markdownImagePath(documentPath, imageReference) !== null;
  const stageRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const dragRef = useRef<{ pointerId: number; start: Point; origin: Point } | null>(null);
  const sizeRef = useRef<Size | null>(null);
  const autoFitRef = useRef(true);
  const [svg, setSvg] = useState<string | null>(null);
  const svgMarkup = useMemo(() => ({ __html: svg ?? "" }), [svg]);
  const [error, setError] = useState<string | null>(null);
  const [imageFailed, setImageFailed] = useState(false);
  const [imageSource, setImageSource] = useState<string | null>(() =>
    visual.kind === "image" && !prepareLocalImage ? visual.source : null,
  );
  const [stageWidth, setStageWidth] = useState(0);
  const [size, setSize] = useState<Size | null>(null);
  const [{ scale, offset }, setViewport] = useState<Viewport>({
    scale: 1,
    offset: { x: 0, y: 0 },
  });
  const diagramWidth = visual.kind === "mermaid" && size ? size.width * scale : 0;
  const overflow = diagramWidth - stageWidth;
  const showPan = stageWidth > 0 && overflow > 0.5 && !error;
  const position = Math.max(0, Math.min(1, (24 - offset.x) / Math.max(1, overflow + 48)));
  const zh = locale === "zh-CN";
  const hasError = imageFailed || Boolean(error);
  const focusX = visual.kind === "mermaid" ? visual.focusX : undefined;
  const focusY = visual.kind === "mermaid" ? visual.focusY : undefined;
  const padding = focusX === undefined ? 72 : 24;

  useLayoutEffect(() => {
    if (document.activeElement instanceof HTMLElement)
      rememberFocus(document.activeElement);
    closeButtonRef.current?.focus({ preventScroll: true });
  }, [rememberFocus]);

  const fitSize = useCallback(
    (size: Size | null) => {
      const stage = stageRef.current;
      if (!stage || !size || stage.clientWidth <= 0 || stage.clientHeight <= 0) return;
      const fit = fittingScale(stage, size, padding);
      const nextScale = visual.kind === "mermaid" ? fit : Math.max(MIN_SCALE, fit);
      setViewport({
        scale: nextScale,
        offset: {
          x: (stage.clientWidth - size.width * nextScale) / 2,
          y: (stage.clientHeight - size.height * nextScale) / 2,
        },
      });
    },
    [padding, visual.kind],
  );

  const fit = useCallback(() => {
    autoFitRef.current = true;
    fitSize(sizeRef.current);
  }, [fitSize]);

  const measureContent = useCallback(() => {
    const content = contentRef.current;
    const nextSize = content && contentSize(content);
    if (!nextSize) return;
    const previous = sizeRef.current;
    if (previous?.width === nextSize.width && previous.height === nextSize.height) return;
    sizeRef.current = nextSize;
    setSize(nextSize);
    const stage = stageRef.current;
    if (stage && visual.kind === "mermaid") setStageWidth(stage.clientWidth);
    if (
      autoFitRef.current &&
      focusX !== undefined &&
      stage &&
      stage.clientWidth > 0 &&
      nextSize.width > stage.clientWidth - 48 &&
      nextSize.width > nextSize.height * 2
    ) {
      // Fitting a panoramic graph into the viewer can actually shrink it.
      // Start at natural scale, with fit still available via the toolbar or 0.
      autoFitRef.current = false;
      setViewport({
        scale: 1,
        offset: {
          x: Math.min(
            24,
            Math.max(
              stage.clientWidth - nextSize.width - 24,
              stage.clientWidth / 2 - focusX * nextSize.width,
            ),
          ),
          y:
            nextSize.height <= stage.clientHeight - 48
              ? (stage.clientHeight - nextSize.height) / 2
              : Math.min(
                  24,
                  Math.max(
                    stage.clientHeight - nextSize.height - 24,
                    stage.clientHeight / 2 - (focusY ?? 0) * nextSize.height,
                  ),
                ),
        },
      });
    } else if (autoFitRef.current) fitSize(nextSize);
  }, [fitSize, focusX, focusY, visual.kind]);

  const actualSize = useCallback(() => {
    const stage = stageRef.current;
    const size = sizeRef.current;
    if (!stage || !size) return;
    autoFitRef.current = false;
    setViewport({
      scale: 1,
      offset: {
        x: (stage.clientWidth - size.width) / 2,
        y: (stage.clientHeight - size.height) / 2,
      },
    });
  }, []);

  const zoomBy = useCallback(
    (factor: number, pointer?: Point) => {
      const stage = stageRef.current;
      const size = sizeRef.current;
      if (!stage || !size) return;
      const minimum =
        visual.kind === "mermaid"
          ? Math.min(MIN_SCALE, fittingScale(stage, size, padding))
          : MIN_SCALE;
      autoFitRef.current = false;
      const center = pointer ?? { x: stage.clientWidth / 2, y: stage.clientHeight / 2 };
      const width = stage.clientWidth,
        height = stage.clientHeight;
      setViewport(({ scale, offset }) => {
        const next = Math.min(MAX_SCALE, Math.max(minimum, scale * factor));
        const ratio = next / scale;
        const x = center.x - (center.x - offset.x) * ratio;
        const y = center.y - (center.y - offset.y) * ratio;
        return {
          scale: next,
          offset:
            visual.kind === "mermaid"
              ? {
                  x: diagramAxis(x, size.width * next - width),
                  y: diagramAxis(y, size.height * next - height),
                }
              : { x, y },
        };
      });
    },
    [padding, visual.kind],
  );

  const panDiagram = useCallback((dx: number, dy: number) => {
    const stage = stageRef.current;
    const size = sizeRef.current;
    if (!stage || !size) return;
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    setViewport((current) => {
      const { scale, offset } = current;
      const x = diagramAxis(offset.x + dx, size.width * scale - width);
      const y = diagramAxis(offset.y + dy, size.height * scale - height);
      return x === offset.x && y === offset.y ? current : { scale, offset: { x, y } };
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.isComposing ||
        event.keyCode === 229 ||
        document.querySelector(".editor-context-menu")
      )
        return;
      if (
        navigation &&
        !event.metaKey &&
        !event.altKey &&
        !event.ctrlKey &&
        (event.key === "ArrowRight" || event.key === "ArrowLeft")
      ) {
        event.preventDefault();
        navigation.move(event.key === "ArrowRight" ? 1 : -1);
        return;
      }
      if (event.key === "Tab") {
        const buttons = Array.from(
          actionsRef.current?.querySelectorAll<HTMLElement>(
            "button:enabled,input:enabled",
          ) ?? [],
        );
        if (!buttons.length) return;
        const current = buttons.findIndex((button) => button === document.activeElement);
        const next =
          current < 0
            ? event.shiftKey
              ? buttons.length - 1
              : 0
            : (current + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length;
        // Focusing a covered editor control can scroll the document behind the
        // viewer. Keep keyboard navigation inside this dialog until it closes.
        event.preventDefault();
        buttons[next]?.focus({ preventScroll: true });
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (hasError || event.metaKey || event.ctrlKey || event.altKey || event.isComposing)
        return;
      if (
        event.target instanceof HTMLInputElement &&
        event.target.type === "range" &&
        event.key.startsWith("Arrow")
      )
        return;
      if (visual.kind === "mermaid" && event.key.startsWith("Arrow")) {
        event.preventDefault();
        event.stopPropagation();
        const dx = event.key === "ArrowLeft" ? 1 : event.key === "ArrowRight" ? -1 : 0;
        const dy = event.key === "ArrowUp" ? 1 : event.key === "ArrowDown" ? -1 : 0;
        const step = event.shiftKey ? 200 : 56;
        panDiagram(dx * step, dy * step);
        return;
      }
      if (event.key === "0") fit();
      if (event.key === "1") actualSize();
      if (event.key === "+" || event.key === "=") zoomBy(1.18);
      if (event.key === "-") zoomBy(1 / 1.18);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [actualSize, fit, hasError, onClose, zoomBy, navigation, visual.kind, panDiagram]);

  useEffect(() => {
    if (!prepareLocalImage || imageReference === undefined || documentPath === undefined)
      return;
    let cancelled = false;
    void prepareMarkdownImageSource(documentPath, imageReference)
      .then((source) => {
        if (!cancelled) setImageSource(source);
      })
      .catch(() => {
        if (!cancelled) setImageFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [documentPath, imageReference, prepareLocalImage]);

  useEffect(() => {
    if (visual.kind !== "mermaid") return;
    let cancelled = false;
    void renderMermaidSvg(flowchartPreview(visual.source, diagramStyle))
      .then((nextSvg) => {
        if (!cancelled) setSvg(diagramForDisplay(visual.source, nextSvg, diagramStyle));
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : t("viewer.renderFailed"));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [t, visual.kind, visual.source, diagramStyle]);

  useLayoutEffect(() => {
    if (svg) measureContent();
  }, [measureContent, svg]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    let width = stage.clientWidth;
    let height = stage.clientHeight;
    const onResize = () => {
      if (width === stage.clientWidth && height === stage.clientHeight) return;
      if (visual.kind === "mermaid") {
        const dx = (stage.clientWidth - width) / 2,
          dy = (stage.clientHeight - height) / 2;
        setStageWidth(stage.clientWidth);
        const size = sizeRef.current;
        const w = stage.clientWidth,
          h = stage.clientHeight;
        if (!autoFitRef.current && size)
          setViewport(({ scale, offset }) => ({
            scale,
            offset: {
              x: diagramAxis(offset.x + dx, size.width * scale - w),
              y: diagramAxis(offset.y + dy, size.height * scale - h),
            },
          }));
      }
      width = stage.clientWidth;
      height = stage.clientHeight;
      if (autoFitRef.current) fitSize(sizeRef.current);
    };
    const observer =
      typeof ResizeObserver === "function" ? new ResizeObserver(onResize) : null;
    observer?.observe(stage);
    window.addEventListener("resize", onResize);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", onResize);
    };
  }, [fitSize, visual.kind]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (event: WheelEvent) => {
      event.stopPropagation();
      if (hasError) return;
      event.preventDefault();
      const unit =
        event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stage.clientHeight : 1;
      if (
        visual.kind === "mermaid" &&
        !event.ctrlKey &&
        (Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.shiftKey)
      ) {
        panDiagram(-(event.deltaX || event.deltaY) * unit, 0);
        return;
      }
      const bounds = stage.getBoundingClientRect();
      zoomBy(Math.exp(-event.deltaY * unit * 0.0015), {
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top,
      });
    };
    // React delegates wheel listeners as passive, so preventDefault there
    // cannot stop the same gesture from scrolling/zooming the underlying page.
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [hasError, panDiagram, visual.kind, zoomBy]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || event.ctrlKey || hasError) return;
    autoFitRef.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      start: { x: event.clientX, y: event.clientY },
      origin: offset,
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const x = drag.origin.x + event.clientX - drag.start.x;
    const y = drag.origin.y + event.clientY - drag.start.y;
    if (visual.kind === "mermaid" && size) {
      const stage = event.currentTarget,
        width = stage.clientWidth,
        height = stage.clientHeight;
      setViewport({
        scale,
        offset: {
          x: diagramAxis(x, size.width * scale - width),
          y: diagramAxis(y, size.height * scale - height),
        },
      });
    } else setViewport((value) => ({ ...value, offset: { x, y } }));
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
  };

  return (
    <div
      className="visual-viewer"
      data-kind={visual.kind}
      role="dialog"
      aria-modal="true"
      aria-label={visual.title}
      aria-description={hasError ? undefined : t("viewer.instructions")}
    >
      <header className="visual-viewer__toolbar">
        <div>
          <strong title={visual.title}>{visual.title}</strong>
          <span>{Math.round(scale * 100)}%</span>
        </div>
        <nav aria-label={t("viewer.actions")} ref={actionsRef}>
          {showPan && (
            <div className="visual-viewer__pan">
              <button
                type="button"
                disabled={position <= 0}
                aria-label={zh ? "向左平移" : "Pan left"}
                title={zh ? "向左平移 (←)" : "Pan left (←)"}
                onClick={() => panDiagram(stageWidth * 0.65, 0)}
              >
                <ArrowLeftIcon />
              </button>
              <input
                type="range"
                min="0"
                max="1000"
                aria-label={zh ? "图表横向位置" : "Horizontal diagram position"}
                aria-valuetext={Math.round(position * 100) + "%"}
                value={Math.round(position * 1000)}
                style={
                  {
                    "--viewport-fraction": (100 * stageWidth) / (diagramWidth + 48) + "%",
                  } as React.CSSProperties
                }
                onChange={(event) => {
                  autoFitRef.current = false;
                  const x =
                    24 - ((overflow + 48) * event.currentTarget.valueAsNumber) / 1000;
                  setViewport((current) => ({
                    ...current,
                    offset: { ...current.offset, x },
                  }));
                }}
              />
              <button
                type="button"
                disabled={position >= 1}
                aria-label={zh ? "向右平移" : "Pan right"}
                title={zh ? "向右平移 (→)" : "Pan right (→)"}
                onClick={() => panDiagram(-stageWidth * 0.65, 0)}
              >
                <ArrowRightIcon />
              </button>
            </div>
          )}
          {navigation && (
            <>
              <button
                type="button"
                aria-label={locale === "zh-CN" ? "上一张" : "Previous image"}
                disabled={navigation.index === 0}
                onClick={() => navigation.move(-1)}
              >
                ‹
              </button>
              <span role="status">
                {navigation.index + 1} / {navigation.count}
              </span>
              <button
                type="button"
                aria-label={locale === "zh-CN" ? "下一张" : "Next image"}
                disabled={navigation.index === navigation.count - 1}
                onClick={() => navigation.move(1)}
              >
                ›
              </button>
            </>
          )}
          <button
            aria-label={t("viewer.zoomOut")}
            title={t("viewer.zoomOut") + " (−)"}
            disabled={hasError}
            onClick={() => zoomBy(1 / 1.18)}
            type="button"
          >
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20">
              <path
                d="M3 10h14"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
          <button
            disabled={hasError}
            onClick={fit}
            type="button"
            title={t("viewer.fit") + " (0)"}
          >
            {t("viewer.fit")}
          </button>
          <button
            disabled={hasError}
            onClick={actualSize}
            type="button"
            title={t("viewer.actualSize") + " (1)"}
          >
            {t("viewer.actualSize")}
          </button>
          <button
            aria-label={t("viewer.zoomIn")}
            title={t("viewer.zoomIn") + " (+)"}
            disabled={hasError}
            onClick={() => zoomBy(1.18)}
            type="button"
          >
            <PlusIcon />
          </button>
          <button
            aria-label={t("viewer.close")}
            title={t("viewer.close") + " (Esc)"}
            onClick={onClose}
            ref={closeButtonRef}
            type="button"
          >
            <CloseIcon />
          </button>
        </nav>
      </header>
      <div
        className="visual-viewer__stage"
        onDoubleClick={fit}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onLostPointerCapture={onPointerUp}
        ref={stageRef}
      >
        {imageFailed ? (
          <div className="visual-viewer__error visual-viewer__error--image" role="status">
            <svg
              aria-hidden="true"
              className="visual-viewer__missing-image"
              viewBox="0 0 48 48"
              fill="none"
            >
              <rect x="6" y="8" width="36" height="32" rx="5" />
              <circle cx="17" cy="18" r="3" />
              <path d="m8 34 11-11 8 8 6-6 8 8M34 4l10 10M44 4 34 14" />
            </svg>
            <strong>{t("viewer.imageLoadFailed")}</strong>
            <span>{t("viewer.imageLoadFailedHint")}</span>
            <code>{visual.source}</code>
          </div>
        ) : error ? (
          <div className="visual-viewer__error">
            <strong>{t("viewer.renderFailed")}</strong>
            <span>{error}</span>
            <pre>{visual.source}</pre>
          </div>
        ) : (
          <div
            className="visual-viewer__content"
            ref={contentRef}
            style={{
              transform: `translate(${offset.x}px, ${offset.y}px)`,
              width: size ? size.width * scale : undefined,
              height: size ? size.height * scale : undefined,
            }}
          >
            {visual.kind === "image" && imageSource ? (
              // SVG files deliberately stay in the browser's inert image mode;
              // never fetch them into innerHTML or mount them as an object/frame.
              <img
                alt={visual.imageAlt ?? visual.title}
                title={visual.imageTitle}
                crossOrigin={isAssetImageSource(imageSource) ? "anonymous" : undefined}
                data-visual-image-source={imageSource}
                data-visual-image-reference={visual.reference ?? visual.source}
                data-visual-image-document={visual.documentPath}
                draggable={false}
                referrerPolicy="no-referrer"
                src={imageSource}
                onError={() => setImageFailed(true)}
                onLoad={measureContent}
              />
            ) : svg ? (
              <div className="visual-viewer__diagram" dangerouslySetInnerHTML={svgMarkup} />
            ) : (
              <div className="visual-viewer__loading">{t("viewer.rendering")}</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function VisualViewer(props: VisualViewerProps) {
  const gallery = props.visual.kind === "image" ? props.visual.gallery : undefined;
  const [position, setPosition] = useState({ gallery, index: gallery?.index ?? 0 });
  const index = gallery === position.gallery ? position.index : (gallery?.index ?? 0);
  const visual = gallery?.items[index] ?? props.visual;
  const restore = useRef<HTMLElement | null>(null);
  const rememberFocus = useCallback((previous: HTMLElement) => {
    restore.current ??= previous;
  }, []);
  useLayoutEffect(() => {
    const previous = restore.current;
    return () => {
      restoreDialogFocus(previous);
    };
  }, []);
  return (
    <VisualViewerInstance
      visual={visual}
      onClose={props.onClose}
      rememberFocus={rememberFocus}
      navigation={
        gallery
          ? {
              index,
              count: gallery.items.length,
              move: (direction) =>
                setPosition({
                  gallery,
                  index: Math.min(gallery.items.length - 1, Math.max(0, index + direction)),
                }),
            }
          : undefined
      }
      key={JSON.stringify([
        index,
        visual.kind,
        visual.source,
        visual.kind === "image" ? visual.documentPath : null,
        visual.kind === "image" ? visual.reference : null,
      ])}
    />
  );
}
