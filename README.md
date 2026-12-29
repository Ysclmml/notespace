# NoteSpace · 笔记空间

**在 Mac 上写 Markdown、读长文、对照代码。** 打开一个文件夹就能开始，笔记和图片留在原来的目录里。无需账号，也不用先把文档导入专用资料库。

[下载 macOS 版 · Apple Silicon](https://github.com/Ysclmml/notespace/releases/latest)　·　[Homebrew 安装](#安装与升级)　·　[Android 阅读端](#在手机上读)　·　[更新记录](CHANGELOG.md)

![项目周报和文件树，正文中的 Markdown 表格显示状态、进度和验收方式](docs/screenshots/notespace-editor.jpg)

图中是示例项目的周报。表格里的 `75%` 仍然是文本，绿色提示块用普通引用和 `[!TIP]` 写成。换一个编辑器打开，也能读到原文。

## 从一篇笔记到整个项目

**同时打开几个目录。** 把项目文档、代码和个人笔记放在同一个窗口。用左上角的「聚焦工作区」暂时只看一个项目，切回来时，原来的标签、分屏和阅读位置都在。每个工作区可以选自己的图标、颜色，以及文件树里要显示的文件类型。

**顺着链接读下去。** 在已保存的笔记里输入 `[[` 找文件，按 Tab 选章节，回车插入标准 Markdown 链接。用 `[[#` 链接本篇标题。点「反向引用」看哪些笔记引用了这一篇，按后退回到刚才读的段落。

**左边看资料，右边动手写。** 右键标签选择「向右分屏」，可以把资料页单独设为只读。常用的组合保存在「找文件 → 常用分屏」，下次打开时优先回到已有布局。

![左侧是书签接口文档，右侧是带行号的 Python 实现](docs/screenshots/notespace-split.jpg)

## 把长文写清楚

- **排版与源码**　直接在标题、列表和表格里编辑。需要调整标记时，切到源码。阅读模式可以锁定整个窗口，正文宽度、字号、行距和配色随时可调。
- **章节与摘录**　在大纲里搜索标题，拖动同级章节时连同子节一起移动。给原文划线、写批注，再把多处引文和出处整理成新笔记。书签与划线保存在本机。
- **表格与图表**　滚动长表时保留表头。点表格左侧的放大图标，按列临时排序或切换数值条、分类着色。关闭预览后原来的行序不变。Mermaid 流程图可放大和平移，公式和代码块可与正文一起阅读。

![大纲定位章节，文中同时显示 Mermaid 流程图、数学公式和 Python 代码](docs/screenshots/notespace-diagram.jpg)

## 快速找到内容

| 要做的事 | 在 Mac 上怎么做 |
| --- | --- |
| 按文件名或路径打开 | `⌘K`，可输入路径中的几段目录 |
| 跨目录搜正文 | `⌘⇧F`，默认搜索磁盘文件，草稿请切到「未保存的标签」 |
| 只替换选中的几段 | 选中文字，按 `⌘F`，点「仅选区」核对预览。选区失效会暂停替换 |
| 找回刚关闭的文档 | `⌘⇧T`，重新打开有路径的文件 |
| 找某个不常用的操作 | 点右上角「更多」，输入「历史」「图片」或「分屏」 |

## 整理、保存和分享

- **改名或移动笔记前**，先预览可能受影响的本地链接和图片，勾选要同步更新的文档。移动限同一工作区内已保存的 Markdown。操作后留意跳过或更新失败的文件。
- **粘贴截图时**，图片默认写到笔记旁边，也可按工作区另选目录。撤销插图会保留图片文件。「清理未引用图片」会列出候选，复核并确认后才移入废纸篓。其他窗口和非 Markdown 文件中的引用请另行核对。
- **保存时**，如果磁盘和当前草稿都有修改，可以先对照再决定。需要留存旧稿，在「更多 → 本篇工具 → 本机历史版本」手动启用。历史正文以明文保存在本机，恢复时打开新草稿。重启恢复标签和阅读位置前，请先保存未完成的内容。
- **分享时**，可以把当前笔记和其他已打开的笔记合并导出为 HTML 或 PDF，最多 12 篇。导出包含未保存的修改，源文件不会因此保存。联网图片需要在本次导出中单独允许下载。

## 安装与升级

桌面版面向 **Apple Silicon Mac**。[GitHub Releases](https://github.com/Ysclmml/notespace/releases/latest) 中下载文件名以 `_aarch64.dmg` 结尾的安装包，打开后将 NoteSpace 拖入「应用程序」。也可以使用[个人 Homebrew 源](https://github.com/Ysclmml/homebrew-tap)。

```sh
brew tap ysclmml/tap
brew install --cask ysclmml/tap/notespace
```

当前使用 ad-hoc 签名，尚未通过 Apple 公证。直接下载的 DMG 受 macOS 启动检查约束。个人安装源会移除 NoteSpace 应用包的下载隔离标记，请确认信任来源后再使用。

**已通过 Homebrew 安装**的用户，先保存文档并退出 NoteSpace，再运行以下命令。升级会保留应用数据。

```sh
brew update
brew upgrade --cask ysclmml/tap/notespace
```

应用会检查 GitHub 最新发布，可在设置中关闭启动检查。下载和安装由你决定。

**卸载**前也请先保存并退出。`brew uninstall --cask ysclmml/tap/notespace` 会把应用和包括书签、浏览记录及本机历史版本在内的应用数据移入废纸篓。工作区里的笔记和图片会保留。若不再使用这个源，可执行 `brew untap ysclmml/tap`。

## 在手机上读

[下载 NoteSpace Mobile 0.2.5 · Android ARM64 预览版](https://github.com/Ysclmml/notespace/releases/download/v0.2.5/NoteSpace-Mobile_0.2.5_arm64-preview.apk)。此 APK 使用测试签名。桌面版 0.3.0 沿用这份阅读端。

1. 让电脑和手机连入同一个可信局域网。桌面打开「移动访问」，勾选要分享的工作区并启动服务。
2. 在手机上选择自动发现的电脑，或输入电脑 IP 和端口，默认端口为 `49920`。
3. 按目录或搜索结果打开已保存的笔记。可按工作区保存离线副本，离线时能看文字、公式和 Mermaid 图表。图片和附件需要连接电脑。

局域网服务只读，没有设备配对或传输加密。同一网络上能访问这个端口的设备也可能读取共享内容。使用完请关闭共享。

![Android 阅读端的工作区列表和正文](docs/screenshots/notespace-mobile.jpg)

## 本地开发

桌面端使用 Tauri 2、Rust、React 19 和 TypeScript。可视编辑基于 Milkdown / ProseMirror，源码与代码编辑使用 CodeMirror 6。仓库中的 `patches/` 由 pnpm 安装时应用。

在 macOS 上准备 Node.js 24.14 或更新的 24.x、pnpm 10.32.1、Rust 和 Xcode Command Line Tools。

```sh
pnpm install --frozen-lockfile
pnpm desktop:dev
```

| 任务 | 命令 |
| --- | --- |
| 仓库检查、测试和构建 | `pnpm verify` |
| macOS 调试应用 | `pnpm exec tauri build --debug --bundles app` |
| Android ARM64 调试包 | `pnpm mobile:android:build:debug` |

Android 构建还需要 Android Studio、SDK / NDK 和对应的 Rust 目标。调试包输出在 `src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk`。需要原生调试符号时使用 `pnpm mobile:android:dev`。

[技术文档](docs/README.md) · [设计决策](docs/decisions/) · [局域网与离线阅读](docs/decisions/0025-lan-offline-reader.md)
