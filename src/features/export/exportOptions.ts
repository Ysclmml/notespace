import type { AppLocale } from "../../app/settings";
import type { ExportFormat } from "./ExportDialog";

export function exportOptions(
  locale: AppLocale,
  pdfAvailable: boolean,
  onSelect: (format: ExportFormat) => void,
) {
  const zh = locale === "zh-CN";
  return [
    {
      label: "HTML…",
      hint: zh ? "离线网页" : "Offline page",
      run: () => onSelect("html"),
    },
    {
      label: "PDF…",
      hint: pdfAvailable ? (zh ? "分页文档" : "Paginated") : "macOS",
      disabled: !pdfAvailable,
      title: pdfAvailable
        ? undefined
        : zh
          ? "PDF 导出目前支持 macOS"
          : "PDF export currently supports macOS",
      run: () => onSelect("pdf"),
    },
  ];
}
