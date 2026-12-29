import { MenuIcon } from "../../app/shell/icons";
import { MenuBranch } from "../context-menu/MenuBranch";
import type { AppLocale } from "../../app/settings";
import type { ExportFormat } from "./ExportDialog";
import { exportOptions } from "./exportOptions";
import "./ExportMenu.css";

export function ExportMenu({
  locale,
  disabled,
  pdfAvailable,
  onSelect,
}: {
  readonly locale: AppLocale;
  readonly disabled: boolean;
  readonly pdfAvailable: boolean;
  readonly onSelect: (format: ExportFormat) => void;
}) {
  const zh = locale === "zh-CN";
  return (
    <MenuBranch
      icon={<MenuIcon name="export" />}
      label={zh ? "导出" : "Export"}
      menuLabel={zh ? "导出格式" : "Export formats"}
      disabled={disabled}
    >
      {exportOptions(locale, pdfAvailable, onSelect).map((option) => (
        <button
          key={option.label}
          role="menuitem"
          type="button"
          disabled={option.disabled}
          title={option.title}
          onClick={option.run}
        >
          {option.label}
          <small>{option.hint}</small>
        </button>
      ))}
    </MenuBranch>
  );
}
