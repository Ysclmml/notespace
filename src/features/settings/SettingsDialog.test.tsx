import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AppSettingsProvider, useAppSettings } from "../../app/settings";
import { translations } from "../../app/i18n";
import { SEARCH_HISTORY_STORAGE_KEY } from "../workspace-search/searchHistory";
import { SettingsDialog } from "./SettingsDialog";

function SettingsSummary() {
  const { settings } = useAppSettings();
  return (
    <output aria-label="settings-summary">
      {settings.locale}/{settings.editorFontSize}/{String(settings.codeWrap)}/
      {settings.autoSaveMode}/{settings.autoSaveDelaySeconds}/{settings.startupBehavior}/
      {String(settings.showFavorites)}/{settings.searchHistoryLimit}/
      {String(settings.checkUpdatesOnStartup)}
    </output>
  );
}

describe("SettingsDialog", () => {
  it.each(["zh-CN", "en-US"] as const)(
    "offers localized startup behavior in %s",
    (locale) => {
      render(
        <AppSettingsProvider initialSettings={{ locale }} storage={null}>
          <SettingsDialog onClose={vi.fn()} open />
          <SettingsSummary />
        </AppSettingsProvider>,
      );
      const messages = translations[locale];
      expect(
        screen.getByTitle(messages["settings.showFavoritesDescription"]),
      ).toBeInTheDocument();

      const startup = screen.getByRole("combobox", {
        name: messages["settings.startupBehavior"],
      });
      expect(startup).toHaveTextContent(messages["settings.startupRestore"]);
      fireEvent.click(startup);
      expect(
        screen.getByRole("option", { name: messages["settings.startupRestore"] }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("option", { name: messages["settings.startupEmpty"] }),
      ).toBeInTheDocument();
      fireEvent.click(
        screen.getByRole("option", { name: messages["settings.startupEmpty"] }),
      );
      expect(screen.getByLabelText("settings-summary")).toHaveTextContent("/empty");

      const showFavorites = screen.getByRole("checkbox", {
        name: messages["settings.showFavorites"],
      });
      expect(showFavorites).toBeChecked();
      fireEvent.click(showFavorites);
      expect(showFavorites).not.toBeChecked();
      fireEvent.click(
        screen.getByRole("tab", {
          name: locale === "zh-CN" ? "搜索与历史" : "Search & History",
        }),
      );
      const searchHistoryLimit = screen.getByRole("spinbutton", {
        name: messages["settings.searchHistoryLimit"],
      });
      expect(searchHistoryLimit).toHaveValue(15);
      fireEvent.change(searchHistoryLimit, { target: { value: "18" } });
      expect(searchHistoryLimit).toHaveValue(18);
      fireEvent.blur(searchHistoryLimit);
      fireEvent.click(
        screen.getByRole("tab", {
          name: locale === "zh-CN" ? "关于与更新" : "About & Updates",
        }),
      );
      expect(
        screen.getByText(messages["settings.checkUpdatesOnStartupDescription"]),
      ).toBeInTheDocument();
      const checkUpdates = screen.getByRole("checkbox", {
        name: messages["settings.checkUpdatesOnStartup"],
      });
      expect(checkUpdates).toBeChecked();
      fireEvent.click(checkUpdates);
      expect(checkUpdates).not.toBeChecked();
      expect(screen.getByLabelText("settings-summary")).toHaveTextContent(
        "/empty/false/18/false",
      );
    },
  );

  it("switches languages immediately and edits/reset settings", () => {
    render(
      <AppSettingsProvider storage={null}>
        <SettingsDialog onClose={vi.fn()} open />
        <SettingsSummary />
      </AppSettingsProvider>,
    );

    expect(screen.getByRole("dialog", { name: "设置" })).toBeVisible();
    fireEvent.click(screen.getByRole("combobox", { name: "界面语言" }));
    fireEvent.click(screen.getByRole("option", { name: "English" }));
    expect(screen.getByRole("dialog", { name: "Settings" })).toBeVisible();

    fireEvent.click(screen.getByRole("tab", { name: "Files & Saving" }));
    const autoSaveMode = screen.getByRole("combobox", { name: "Save Behavior" });
    const autoSaveDelay = screen.getByRole("spinbutton", { name: "Auto-save Delay" });
    expect(autoSaveMode).toHaveTextContent(
      translations["en-US"]["settings.autoSaveManual"],
    );
    expect(autoSaveDelay).toBeDisabled();
    fireEvent.click(autoSaveMode);
    fireEvent.click(
      screen.getByRole("option", {
        name: translations["en-US"]["settings.autoSaveAfterDelay"],
      }),
    );
    expect(autoSaveDelay).toBeEnabled();
    fireEvent.change(autoSaveDelay, { target: { value: "999" } });

    fireEvent.click(screen.getByRole("tab", { name: "Editing & Paste" }));
    fireEvent.change(screen.getByRole("slider", { name: "Editor Font Size" }), {
      target: { value: "20" },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: "Wrap Long Code Lines" }));
    expect(screen.getByLabelText("settings-summary")).toHaveTextContent(
      "en-US/20/false/afterDelay/300/restore/true/15/true",
    );

    fireEvent.click(screen.getByRole("button", { name: "Reset all settings…" }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("manual save");
    fireEvent.click(screen.getByRole("button", { name: "Confirm reset" }));
    expect(screen.getByLabelText("settings-summary")).toHaveTextContent(
      "zh-CN/16/true/manual/5/restore/true/15/true",
    );
    expect(screen.getByRole("dialog", { name: "设置" })).toBeVisible();
  });

  it.each(["zh-CN", "en-US"] as const)(
    "persists appearance, previews type, and resets only typography in %s",
    (locale) => {
      const storage = { getItem: vi.fn<() => string | null>(() => null), setItem: vi.fn() };
      const messages = translations[locale];
      const { unmount } = render(
        <AppSettingsProvider
          storage={storage}
          initialSettings={{
            locale,
            contentWidth: 800,
            editorFontSize: 19,
            showFavorites: false,
          }}
        >
          <SettingsDialog open onClose={vi.fn()} />
        </AppSettingsProvider>,
      );
      fireEvent.click(
        screen.getByRole("tab", { name: locale === "zh-CN" ? "外观与主题" : "Appearance" }),
      );
      const saved = () => JSON.parse(storage.setItem.mock.calls.at(-1)![1] as string);
      fireEvent.click(
        screen.getByRole("radio", { name: locale === "zh-CN" ? "朝阳" : "Sun" }),
      );
      fireEvent.click(
        screen.getByRole("radio", { name: locale === "zh-CN" ? "远山" : "Horizon" }),
      );
      expect(saved()).toMatchObject({
        notebookMark: "sun",
        coverStyle: "horizon",
        showNotebookCovers: false,
      });
      fireEvent.click(
        screen.getByRole("checkbox", {
          name: locale === "zh-CN" ? "笔记本封面" : "Notebook covers",
        }),
      );
      fireEvent.click(screen.getByRole("radio", { name: messages["settings.paper"] }));
      expect(document.documentElement.dataset.theme).toBe("paper");
      expect(saved()).toMatchObject({
        theme: "paper",
        notebookMark: "sun",
        coverStyle: "horizon",
        showNotebookCovers: true,
        contentWidth: 800,
        editorFontSize: 19,
      });
      fireEvent.click(screen.getByRole("radio", { name: messages["settings.dark"] }));
      fireEvent.click(
        screen.getByRole("tab", {
          name: locale === "zh-CN" ? "阅读与排版" : "Reading & Type",
        }),
      );
      fireEvent.click(screen.getByRole("radio", { name: messages["settings.serif"] }));
      fireEvent.click(
        screen.getAllByRole("radio", { name: messages["settings.relaxed"] })[0]!,
      );
      fireEvent.click(
        screen.getAllByRole("radio", { name: messages["settings.compact"] })[1]!,
      );
      const root = document.documentElement;
      expect(root.dataset.theme).toBe("dark");
      expect(root.style.getPropertyValue("--prose-leading")).toBe("2.05");
      expect(root.style.getPropertyValue("--prose-gap")).toBe("0.35em");
      expect(root.style.getPropertyValue("--prose-font")).toBe("var(--font-serif)");
      expect(saved()).toMatchObject({
        theme: "dark",
        lineSpacing: "relaxed",
        paragraphSpacing: "compact",
        proseFont: "serif",
      });
      fireEvent.click(
        screen.getByRole("button", {
          name: locale === "zh-CN" ? "保存为我的排版" : "Save custom",
        }),
      );
      fireEvent.click(
        screen.getByRole("button", { name: locale === "zh-CN" ? "长文阅读" : "Reading" }),
      );
      expect(saved()).toMatchObject({
        contentWidth: 1020,
        editorFontSize: 18,
        proseFont: "serif",
        theme: "dark",
      });
      expect(root.style.getPropertyValue("--prose-gap")).toBe("0.8em");
      fireEvent.click(
        screen.getByRole("button", { name: locale === "zh-CN" ? "技术资料" : "Technical" }),
      );
      expect(saved()).toMatchObject({
        contentWidth: 1280,
        theme: "dark",
        showFavorites: false,
      });
      fireEvent.click(
        screen.getByRole("button", { name: locale === "zh-CN" ? "我的排版" : "Custom" }),
      );
      expect(saved()).toMatchObject({
        contentWidth: 800,
        editorFontSize: 19,
        theme: "dark",
      });
      localStorage.removeItem("notespace.typography.v1");
      fireEvent.click(
        screen.getByRole("button", { name: messages["settings.resetTypography"] }),
      );
      expect(saved()).toMatchObject({
        theme: "dark",
        locale,
        showFavorites: false,
        editorFontSize: 16,
        contentWidth: 1080,
        proseFont: "system",
        lineSpacing: "standard",
        paragraphSpacing: "standard",
      });
      expect(root.dataset.theme).toBe("dark");
      unmount();
      expect(root.dataset.theme).toBeUndefined();
    },
  );

  it("finds preferences across languages without closing on composition or clearing the query", () => {
    const close = vi.fn(),
      images = vi.fn();
    render(
      <AppSettingsProvider storage={null}>
        <SettingsDialog open onImages={images} workspaceName="demo" onClose={close} />
      </AppSettingsProvider>,
    );
    const search = screen.getByLabelText("搜索设置");
    fireEvent.change(search, { target: { value: "auto save" } });
    expect(screen.getByLabelText("自动保存延迟")).toBeVisible();
    fireEvent.keyDown(search, { key: "Escape", isComposing: true });
    expect(search).toHaveValue("auto save");
    fireEvent.keyDown(search, { key: "Escape" });
    expect(search).toHaveValue("");
    expect(close).not.toHaveBeenCalled();
    fireEvent.change(search, { target: { value: "截图" } });
    fireEvent.click(screen.getByRole("tabpanel").querySelector("button")!);
    expect(images).toHaveBeenCalledOnce();
  });
  it("returns focus without revealing a distant caret when closing appearance settings", () => {
    const editor = document.createElement("div");
    editor.className = "visual-markdown-editor";
    const input = document.createElement("button");
    editor.append(input);
    document.body.append(editor);
    try {
      input.focus();
      const { unmount } = render(
        <AppSettingsProvider storage={null}>
          <SettingsDialog open onClose={vi.fn()} />
        </AppSettingsProvider>,
      );
      editor.scrollTop = 235;
      editor.scrollLeft = 17;
      input.addEventListener("focus", () => {
        editor.scrollTop = 0;
        editor.scrollLeft = 0;
      });
      unmount();
      expect(input).toHaveFocus();
      expect(editor.scrollTop).toBe(235);
      expect(editor.scrollLeft).toBe(17);
    } finally {
      editor.remove();
    }
  });

  it("returns to a remounted active editor but never to a different document", () => {
    const host = document.createElement("div");
    host.dataset.editorTab = "t1";
    host.dataset.focused = "true";
    document.body.append(host);
    try {
      for (const same of [true, false]) {
        host.dataset.session = "a.md";
        const editor = document.createElement("button");
        editor.className = "ProseMirror";
        host.replaceChildren(editor);
        editor.focus();
        const { unmount } = render(
          <AppSettingsProvider storage={null}>
            <SettingsDialog open onClose={vi.fn()} />
          </AppSettingsProvider>,
        );
        const replacement = editor.cloneNode() as HTMLElement;
        editor.replaceWith(replacement);
        if (!same) host.dataset.session = "b.md";
        unmount();
        expect(document.activeElement === replacement).toBe(same);
      }
    } finally {
      host.remove();
    }
  });

  it("closes with Escape", () => {
    const onClose = vi.fn();
    render(
      <AppSettingsProvider storage={null}>
        <SettingsDialog onClose={onClose} open />
      </AppSettingsProvider>,
    );

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("keeps Tab and Shift+Tab inside the dialog instead of reaching background controls", () => {
    const onClose = vi.fn();
    render(
      <AppSettingsProvider initialSettings={{ locale: "en-US" }} storage={null}>
        <button type="button">Background control</button>
        <SettingsDialog onClose={onClose} open />
        <input aria-label="Background editor" />
      </AppSettingsProvider>,
    );
    const close = screen.getByRole("button", { name: "Close" });
    const reset = screen.getByRole("button", { name: "Reset all settings…" });
    expect(close).toHaveFocus();
    expect(fireEvent.keyDown(close, { key: "Tab", shiftKey: true })).toBe(false);
    expect(reset).toHaveFocus();
    expect(fireEvent.keyDown(reset, { key: "Tab" })).toBe(false);
    expect(close).toHaveFocus();
    expect(screen.getByRole("button", { name: "Background control" })).not.toHaveFocus();
    const editor = screen.getByRole("textbox", { name: "Background editor" });
    expect(fireEvent.keyDown(close, { key: "Backspace" })).toBe(false);
    expect(fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Backspace" })).toBe(
      true,
    );
    editor.className = "ProseMirror";
    expect(
      fireEvent(
        editor,
        new InputEvent("beforeinput", {
          cancelable: true,
          bubbles: true,
          inputType: "insertText",
          data: "z",
        }),
      ),
    ).toBe(false);
    editor.focus();
    expect(editor).not.toHaveFocus();
    expect(close).toHaveFocus();
    close.blur();
    const favorites = screen.getByRole("checkbox");
    fireEvent.click(favorites.closest("label") ?? favorites);
    expect(favorites).toHaveFocus();
    expect(onClose).not.toHaveBeenCalled();
  });
});
it("preserves 30 existing searches on global reset and confirms local trimming", () => {
  const history = Array.from({ length: 30 }, (_, i) => ({
    query: "term" + i,
    scopePath: "",
    caseSensitive: false,
    useRegex: false,
    fileFilter: "",
    lastUsedAt: 1000 - i,
  }));
  localStorage.setItem(SEARCH_HISTORY_STORAGE_KEY, JSON.stringify(history));
  try {
    render(
      <AppSettingsProvider
        initialSettings={{ locale: "zh-CN", searchHistoryLimit: 30 }}
        storage={null}
      >
        <SettingsDialog open onClose={vi.fn()} />
        <SettingsSummary />
      </AppSettingsProvider>,
    );
    fireEvent.click(screen.getByText("搜索与历史"));
    fireEvent.click(screen.getByText("恢复本页设置"));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("删除 15 条");
    fireEvent.click(screen.getByText("取消"));
    expect(screen.getByRole("spinbutton")).toHaveValue(30);
    fireEvent.click(screen.getByText("恢复全部设置…"));
    fireEvent.click(screen.getByText("确认恢复"));
    expect(screen.getByRole("spinbutton")).toHaveValue(30);
    expect(JSON.parse(localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY)!)).toHaveLength(30);
  } finally {
    localStorage.removeItem(SEARCH_HISTORY_STORAGE_KEY);
  }
});
