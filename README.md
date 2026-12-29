# NoteSpace · 笔记空间

**在 Mac 上读写本地 Markdown，从文档直接跳到源码的某一行。**

[下载 Mac 版 · Apple Silicon](https://github.com/Ysclmml/notespace/releases/latest) · [Homebrew](#安装与升级) · [Android 阅读端](#在手机上读) · [更新记录](CHANGELOG.md)

我以前用 Typora 写笔记，打开一个 `.md` 文件就能直接写，很顺手。

后来我开始用 AI 梳理项目，Markdown 文档越攒越多。读到「请求超时后会重试三次」，我就想知道，代码里真是这么写的吗？

为了核对这句话，我得从接口说明翻到另一篇文档的「错误处理」，再切到代码编辑器，按 AI 给的路径和行号找实现。代码可能就三五行，切回来还得重新找自己读到了哪儿。

所以我做了 NoteSpace。**左边读文档，右边对照它引用的那几行代码。顺着链接跳了好几篇，也能一路退回原文。**

![左边的阅读笔记引用 navigation.ts 第 86 行，右边打开完整源码并高亮同一行](docs/screenshots/notespace-split.jpg)

## 用这篇 README 试一次

把这个仓库下载到本地，用 NoteSpace 打开根目录的 `README.md`。上图里的代码就来自这个仓库。

1. 把鼠标停在 `src/app/state/navigation.ts:86` 上，预览附近几行。点「在右侧打开」，就能像上图那样，左边读文档，右边看高亮的第 86 行。
2. 回到左边，点进[跨标签导航的设计记录](docs/decisions/0012-markdown-link-policy-and-window-navigation.md#决策)，往下读几段，再点左上角的「后退」。你会回到这里。

为什么在另一篇文档里滚了好几屏，只要后退一次？答案就在[第 86 行](https://github.com/Ysclmml/notespace/blob/v0.3.0/src/app/state/navigation.ts#L86-L89)。滚动时，NoteSpace 只更新当前的阅读位置，不会每滚一屏就新增一条浏览记录。

如果你也用 AI 整理项目文档，可以在提示里加上这句话。

> 引用代码时，用反引号括起相对路径和行号，例如 `src/app/state/navigation.ts:86`。引用其他文档时，用相对链接指向具体章节。

这样生成的文档，换个 Markdown 编辑器也能读。行号对应的是当时的代码版本，源码改过后，记得核对上下文。

## 文档多了，怎么找到下一篇？

我把项目目录直接当作工作区。文档、图片和代码都留在原来的位置，无需注册账号或导入笔记库。几个项目可以一起打开，也可以切到「聚焦工作区」，只看手头这一个。切回来时，原来的标签、分屏和阅读位置还在。

- **知道文件名**，按 `⌘K`。遇到几个同名的 README，多输一段目录名就能区分。
- **只记得一句话**，按 `⌘⇧F` 跨目录搜正文。默认查磁盘文件，未保存的内容可以切到「未保存的标签」里找。
- **想知道谁提到过这篇文档**，点侧栏底部的「反向引用」，从引用原句跳回出处。

拿图里的示例项目来说，想弄清断网后阅读进度怎么补传，搜「上传」就能同时找到接口设计、错误处理和测试用例。点开「错误处理」里的匹配行，右边就能对照重试流程、计算公式和代码。遇到复杂的 Mermaid 流程图，还可以放大、拖动查看。

![示例项目中搜索「上传」，左侧按文件列出匹配行，右侧对照超时重试的流程图、公式和 Python 实现](docs/screenshots/notespace-diagram.jpg)

## 边读边改，存下来还是 Markdown

在排好版的正文里直接改标题、列表和表格，想看原文时再切到「源码」。在已保存的笔记里输入 `[[` 选文件，按 `Tab` 选章节，回车后写入标准 Markdown 链接。

下图「跨设备同步」那一行的蓝色进度条，在 Markdown 里只写了 `75%`。长表格滚动时会保留表头。想看看哪项工作落在后面，可以放大表格，按进度排序。排序只在预览里生效，原文的行序不变。

![示例项目的接口设计，左侧是文档与源码目录，正文里有章节链接、Mermaid 流程图和带进度的联调表](docs/screenshots/notespace-editor.jpg)

| 读写时想做的事 | 在 NoteSpace 里怎么做 |
| --- | --- |
| 专心读长文 | 切到「阅读」让整个窗口只读，也可以单独锁定一个标签。点 `Aa` 调整正文宽度、字号和行距 |
| 对照两篇资料 | 右键标签选「向右分屏」。常看的组合可以存到「找文件 → 常用分屏」 |
| 调整长文结构 | 在大纲里搜索标题，拖动同级标题时子章节一起移动 |
| 摘录几段原文 | 划线、加批注，再把引文和出处整理成新笔记。阅读标记保存在本机 |
| 只改选中的几段 | 选中文字，按 `⌘F`，开启「仅选区」并核对预览。选区失效会暂停替换 |
| 找回刚关闭的文件 | 按 `⌘⇧T` 重新打开有路径的文件 |
| 找不常用的操作 | 点右上角「更多」，输入「历史」「图片」或「分屏」 |

## 文件怎么保存和分享？

- **保存与恢复**　默认手动保存。外部程序和你同时改了文件，可以先对照差异。重启时能恢复标签和阅读位置，未保存的草稿和撤销记录不会随之恢复。
- **本机历史版本**　在「更多 → 本篇工具 → 本机历史版本」手动启用。旧稿以明文保存在本机，恢复时打开新草稿。
- **改名与移动**　先预览受影响的链接和图片，再勾选要同步更新的文档。移动限同一工作区内已保存的 Markdown 文件，操作后请检查跳过或更新失败的文件。
- **图片**　粘贴的截图默认存到笔记旁边，也可以按工作区指定目录。撤销插图会保留图片文件。「清理未引用图片」需要确认后才会把所选图片移入废纸篓，请另行核对其他窗口和非 Markdown 文件中的引用。
- **导出**　最多可将 12 篇已打开的笔记合并导出为 HTML 或 PDF。导出包含未保存的修改，源文件仍需单独保存。下载联网图片需在本次导出时授权。

## 安装与升级

在 **Apple Silicon Mac** 上，从 [GitHub Releases](https://github.com/Ysclmml/notespace/releases/latest) 下载以 `_aarch64.dmg` 结尾的安装包，打开后将 NoteSpace 拖入「应用程序」。也可以通过[个人 Homebrew 源](https://github.com/Ysclmml/homebrew-tap)安装。

```sh
brew tap ysclmml/tap
brew install --cask ysclmml/tap/notespace
```

应用采用 ad-hoc 签名，尚未通过 Apple 公证。直接下载的 DMG 受 macOS 启动检查约束。个人安装源会移除 NoteSpace 应用包的下载隔离标记，请确认信任来源后再使用。

**通过 Homebrew 升级**时，先保存文档并退出 NoteSpace，再运行下面两条命令。直接升级会保留应用数据，无需先卸载。

```sh
brew update
brew upgrade --cask ysclmml/tap/notespace
```

NoteSpace 会在启动时检查 GitHub 最新版本，可在设置中关闭。下载和安装由你决定。

**卸载前请保存并退出。** `brew uninstall --cask ysclmml/tap/notespace` 会将应用和书签、浏览记录、本机历史版本等应用数据一并移入废纸篓。工作区里的笔记和图片会保留。若不再使用这个源，可执行 `brew untap ysclmml/tap`。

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
