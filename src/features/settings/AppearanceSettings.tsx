import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { useI18n } from "../../app/i18n";
import { WorkspaceMark } from "../../app/shell/icons";
import { COVER_STYLES, NOTEBOOK_MARKS } from "../../app/settings/model";
import { BookCover } from "../workspace/NotebookShelf";
import {
  normalizeAppSettings,
  type AppSettings,
  DEFAULT_TYPOGRAPHY,
  useAppSettings,
  type AppTheme,
} from "../../app/settings";

function ThemePreview({ theme }: { theme: AppTheme }) {
  return (
    <svg
      className="theme-preview"
      aria-hidden="true"
      data-palette={theme}
      viewBox="0 0 100 54"
      fill="none"
    >
      <rect width="100" height="54" rx="6" fill="var(--preview-frame)" />
      <rect x="5" y="7" width="16" height="3" rx="1.5" fill="var(--preview-ink)" />
      <rect x="4" y="16" width="23" height="7" rx="2" fill="var(--preview-accent)" />
      <path
        d="M7 29h15M7 36h12"
        stroke="var(--preview-ink)"
        opacity=".48"
        strokeLinecap="round"
        strokeWidth="2"
      />
      <rect x="31" y="5" width="64" height="44" rx="3" fill="var(--preview-page)" />
      <path
        d="M39 15h25"
        stroke="var(--preview-ink)"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <path
        d="M39 24h48M39 30h38"
        stroke="var(--preview-ink)"
        strokeWidth="2"
        opacity=".62"
        strokeLinecap="round"
      />
      <path
        d="M39 38h24"
        stroke="var(--preview-accent)"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function Choices<T extends string>({
  label,
  value,
  choices,
  onChange,
  variant,
}: {
  label: string;
  value: T;
  choices: readonly { id: T; text: string; preview?: ReactNode }[];
  variant?: "themes" | "marks" | "covers";
  onChange: (id: T) => void;
}) {
  const name = useId();
  return (
    <div
      className={variant ? "appearance-row appearance-" + variant : "appearance-row"}
      role="radiogroup"
      aria-label={label}
    >
      <span>{label}</span>
      <div className="appearance-choices">
        {choices.map((option) => (
          <label key={option.id}>
            <input
              type="radio"
              name={name}
              value={option.id}
              checked={option.id === value}
              onChange={() => onChange(option.id)}
            />
            {option.preview}
            {option.text}
          </label>
        ))}
      </div>
    </div>
  );
}

export function CoverChoices() {
  const { settings, updateSettings } = useAppSettings();
  const zh = settings.locale === "zh-CN";
  const names = zh
    ? { gallery: "画廊", cloth: "布纹", horizon: "远山" }
    : { gallery: "Gallery", cloth: "Cloth", horizon: "Horizon" };
  return (
    <Choices
      label={zh ? "封面样式" : "Cover style"}
      variant="covers"
      value={settings.coverStyle}
      choices={COVER_STYLES.map((id) => ({
        id,
        text: names[id],
        preview: (
          <span className="cover-trio">
            {[0, 1, 2].map((index) => (
              <BookCover key={index} index={index} design={id} />
            ))}
          </span>
        ),
      }))}
      onChange={(coverStyle) => updateSettings({ coverStyle })}
    />
  );
}

// During a pointer drag only the sample changes. Reflow a long document just
// once on release. Arrow keys and assistive input still apply immediately.
export function TypographySlider({
  field,
  preview,
}: {
  field: "editorFontSize" | "contentWidth";
  preview?: (value: number | null) => void;
}) {
  const { settings, updateSettings } = useAppSettings();
  const { t } = useI18n();
  const size = field === "editorFontSize";
  const label = t(size ? "settings.fontSize" : "settings.contentWidth");
  const slider = useRef<HTMLInputElement>(null);
  const dragging = useRef(false);
  const [draft, setDraft] = useState<number | null>(null);
  const value = draft ?? settings[field];

  useEffect(() => {
    const input = slider.current!;
    // Native range controls in WKWebView own pointer capture. The browser's
    // change event commits a drag even when the thumb leaves the track.
    const finish = () => {
      if (!dragging.current) return;
      dragging.current = false;
      updateSettings({ [field]: input.valueAsNumber });
      setDraft(null);
      preview?.(null);
    };
    input.addEventListener("change", finish);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    return () => {
      input.removeEventListener("change", finish);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
    };
  }, [field, preview, updateSettings]);

  return (
    <span className="settings-slider">
      <input
        aria-label={label}
        type="range"
        ref={slider}
        min={size ? 12 : 640}
        max={size ? 28 : 1600}
        step={size ? 1 : 40}
        value={value}
        onPointerDown={(event) => {
          dragging.current = event.button === 0;
        }}
        onChange={(event) => {
          const next = event.currentTarget.valueAsNumber;
          if (!dragging.current) updateSettings({ [field]: next });
          else {
            setDraft(next);
            preview?.(next);
          }
        }}
      />
      <output>{t("settings.pixels", { value })}</output>
    </span>
  );
}

const presetKey = "notespace.typography.v1";
function typography({
  proseFont,
  lineSpacing,
  paragraphSpacing,
  contentWidth,
  editorFontSize,
}: AppSettings) {
  return { proseFont, lineSpacing, paragraphSpacing, contentWidth, editorFontSize };
}
function TypographyPresets() {
  const { settings, updateSettings } = useAppSettings();
  const zh = settings.locale === "zh-CN";
  const [saved, setSaved] = useState(() => {
    try {
      const raw = localStorage.getItem(presetKey);
      return raw ? typography(normalizeAppSettings(JSON.parse(raw))) : null;
    } catch {
      return null;
    }
  });
  const [error, setError] = useState(false);
  const presets = [
    {
      label: zh ? "技术资料" : "Technical",
      value: {
        ...DEFAULT_TYPOGRAPHY,
        contentWidth: 1280,
        paragraphSpacing: "compact" as const,
      },
    },
    {
      label: zh ? "长文阅读" : "Reading",
      value: {
        ...DEFAULT_TYPOGRAPHY,
        editorFontSize: 18,
        contentWidth: 1020,
        proseFont: "serif" as const,
        lineSpacing: "relaxed" as const,
      },
    },
    ...(saved ? [{ label: zh ? "我的排版" : "Custom", value: saved }] : []),
  ];
  return (
    <div className="appearance-row typography-presets">
      <span>{zh ? "排版预设" : "Presets"}</span>
      <div>
        {presets.map(({ label, value }) => (
          <button
            type="button"
            key={label}
            aria-pressed={Object.entries(value).every(
              ([k, v]) => settings[k as keyof typeof value] === v,
            )}
            onClick={() => updateSettings(value)}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            const next = typography(settings);
            try {
              localStorage.setItem(presetKey, JSON.stringify(next));
              setSaved(next);
              setError(false);
            } catch {
              setError(true);
            }
          }}
        >
          {saved
            ? zh
              ? "更新我的排版"
              : "Update custom"
            : zh
              ? "保存为我的排版"
              : "Save custom"}
        </button>
        {error && <span role="alert">{zh ? "保存失败" : "Could not save"}</span>}
      </div>
    </div>
  );
}

export function AppearanceSettings({ themeOnly = false }: { themeOnly?: boolean }) {
  const { settings, updateSettings } = useAppSettings();
  const { t } = useI18n();
  const zh = settings.locale === "zh-CN";
  const marks = zh
    ? { orbit: "星轨", mountain: "山峰", sun: "朝阳", petal: "花瓣", moon: "弦月" }
    : { orbit: "Orbit", mountain: "Peak", sun: "Sun", petal: "Petal", moon: "Moon" };
  const [size, setSize] = useState<number | null>(null);
  const spacing = (["compact", "standard", "relaxed"] as const).map((id) => ({
    id,
    text: t(`settings.${id}`),
  }));
  return (
    <div className="appearance-settings">
      {themeOnly ? (
        <>
          <Choices
            variant="themes"
            label={t("settings.theme")}
            value={settings.theme}
            choices={(["light", "paper", "dark", "system"] as const).map((id) => ({
              id,
              preview: <ThemePreview theme={id} />,
              text: t(`settings.${id}`),
            }))}
            onChange={(theme) => updateSettings({ theme })}
          />
          <Choices
            variant="marks"
            label={zh ? "工作区图标" : "Workspace icon"}
            value={settings.notebookMark}
            choices={NOTEBOOK_MARKS.map((id) => ({
              id,
              text: marks[id],
              preview: <WorkspaceMark mark={id} width="24" height="24" />,
            }))}
            onChange={(notebookMark) => updateSettings({ notebookMark })}
          />
        </>
      ) : (
        <div
          className="appearance-sample"
          aria-hidden="true"
          style={{ fontSize: size ?? settings.editorFontSize }}
        >
          <strong>{zh ? "渡口的清晨" : "Morning at the pier"}</strong>
          <p>{t("settings.sampleFirst")}</p>
          <p>{t("settings.sampleSecond")}</p>
          <div className="appearance-sample__row">
            <b>{zh ? "行程" : "Journey"}</b>
            <span>{zh ? "沿江步道" : "Riverside walk"}</span>
          </div>
        </div>
      )}
      {!themeOnly && (
        <>
          <TypographyPresets />
          <Choices
            label={t("settings.proseFont")}
            value={settings.proseFont}
            choices={[
              { id: "system", text: t("settings.systemFont") },
              { id: "serif", text: t("settings.serif") },
            ]}
            onChange={(proseFont) => updateSettings({ proseFont })}
          />
          <label className="appearance-row">
            {t("settings.fontSize")}
            <TypographySlider field="editorFontSize" preview={setSize} />
          </label>
          <label className="appearance-row">
            {t("settings.contentWidth")}
            <TypographySlider field="contentWidth" />
          </label>
          <Choices
            label={t("settings.lineSpacing")}
            value={settings.lineSpacing}
            choices={spacing}
            onChange={(lineSpacing) => updateSettings({ lineSpacing })}
          />
          <Choices
            label={t("settings.paragraphSpacing")}
            value={settings.paragraphSpacing}
            choices={spacing}
            onChange={(paragraphSpacing) => updateSettings({ paragraphSpacing })}
          />
          <button
            className="appearance-reset"
            type="button"
            onClick={() => updateSettings(DEFAULT_TYPOGRAPHY)}
          >
            {t("settings.resetTypography")}
          </button>
        </>
      )}
    </div>
  );
}
