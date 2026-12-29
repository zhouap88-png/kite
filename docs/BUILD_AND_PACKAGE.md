# 在 macOS 和 Windows 上构建 Kite

[English quick start](../README.md#build-and-contribute) · [贡献指南](../CONTRIBUTING.md) · [发布记录](https://github.com/zhouap88-png/kite/releases)

Windows x64 技术预览提供当前用户安装包和免安装压缩包。请参阅 [Windows 下载、校验和本机构建](WINDOWS.md)。安装依赖后，在根目录执行 `pnpm dist:win` 即可生成 EXE 和 ZIP，命令不会发布文件。

macOS 的 DMG 和 ZIP 面向 Apple Silicon（`arm64`）。请到 [GitHub Releases](https://github.com/zhouap88-png/kite/releases/latest) 核对版本、架构、校验信息和签名说明。使用 DMG 时打开镜像，将 `Kite.app` 拖入「应用程序」。如果 macOS 无法验证应用来源，请先停止安装，参照 [Apple 的说明](https://support.apple.com/en-us/102445) 核对来源，也可按下文从源码构建。Intel Mac 需要单独验证源码构建和运行兼容性。

## 只想试试交接验证

**只检查命令**时，可直接审阅[单文件示例的入口](../scripts/quick-check.mjs)，从[版本页](https://github.com/zhouap88-png/kite/releases/tag/v0.4.2)下载 `kite-check.mjs` 并核对 SHA-256。有 Git 和 Node.js 22.12+ 即可在下载目录运行 `node kite-check.mjs`。它只操作临时仓库，不接受项目路径。它调用桌面端使用的检查逻辑，不创建任务或写入交接记录。

维护者可在安装完整依赖后运行 `pnpm dist:check`，生成 `packages/desktop/dist-release/kite-check.mjs`。发布前请用系统终端从独立目录运行此文件，核对先拦截后通过、缺失配置和无效配置四种结果，并为发布文件计算 SHA-256。

**检查完整任务交接**时，按下方步骤操作。

在仓库根目录使用 Git、Node.js 22.12 或更高版本和 pnpm 10。这个示例仅需 core 和 eval 两个工作区包及其依赖。Windows 运行完整示例时建议先用 Node.js 22.24.0，另见[首次运行异常的实测记录](WINDOWS.md#source-demo)。

```bash
pnpm --filter "@relay-space/eval..." install --frozen-lockfile
pnpm run demo
```

脚本在临时仓库中把 `val.txt` 从 `0` 改成 `42`，宿主先阻止交接，再运行同一条检查并放行。无需下载 Electron 或配置模型。详见[运行说明](../README.zh-CN.md#免密钥跑一次)。

## 开发与检查

完整构建会安装 Electron。即使已经运行过上面的轻量示例，也需要重新执行以下完整安装命令。

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm test
pnpm run eval -- --all
node --test scripts/*.test.mjs
```

在仓库根目录运行 `pnpm dev` 启动桌面端。直接操作子包时，先执行 `pnpm --filter @relay-space/core build`，确保 `@relay-space/core` 和 `@relay-space/core/shared` 的构建产物可用。

- **Electron 下载超时**。检查网络或使用受信的缓存。需要镜像时，可为安装过程指定 `ELECTRON_MIRROR`，为打包工具指定 `ELECTRON_BUILDER_BINARIES_MIRROR`。保持校验开启。
- **原生依赖缺失**。检查 pnpm 版本与 [工作区构建策略](../pnpm-workspace.yaml)，确认 electron 和 esbuild 的安装脚本已正常执行。开发桌面端时不要设置 `ELECTRON_SKIP_BINARY_DOWNLOAD`。
- **修复旧版安装**。如果之前在 Node.js 26 上遇到 `Electron failed to install correctly`，更新源码并执行 `pnpm install --frozen-lockfile` 后，在仓库根目录运行一次 `pnpm --filter @relay-space/desktop rebuild electron`，再用 `node --test scripts/electron-install.test.mjs` 检查安装结果。
- **浏览器预览测试**。在 Mac 上安装支持的 Chromium 系浏览器即可测试本机网页预览。可用 `KITE_CHROME_PATH` 指定可执行文件。Kite 会为临时无头浏览器使用独立用户目录和模拟钥匙串，不修改日常浏览器配置。

## 首次启动与企业登录

打包版在用户主目录下的 .relay-space/playground 创建空白示例工作区。macOS 启动后默认使用本地模式，不会自动解密企业登录。需要继续登录时，在「企业协同中台」点击「恢复上次登录」。系统拒绝解密时可继续在本机使用。系统加密不可用时，新登录只保留在内存中。

## 在 Apple Silicon 上打包

构建配置见 [electron-builder.yml](../packages/desktop/electron-builder.yml)。执行前核对 [桌面版本号](../packages/desktop/package.json) 与待打包提交。

```bash
pnpm dist:mac:local
```

本机命令只打包 Apple Silicon 版本。它关闭签名证书自动查找，使用本地临时签名并检查完整性，不会上传文件。公开下载的 0.4.2 Mac 版也只用了临时签名，没有 Developer ID 签名或 Apple 公证，实测 Gatekeeper 评估拒绝了这个版本。请保留系统保护，审阅代码后可在本机从源码构建。已有签名环境的维护者仍可使用 `pnpm dist:mac`。

| 输出（相对 `packages/desktop/dist-release/`） | 用途 |
| --- | --- |
| `mac-arm64/Kite.app` | 检查应用包及主程序 |
| `Kite-<version>-arm64.dmg` | 拖拽安装镜像 |
| `Kite-<version>-arm64-mac.zip` | 应用归档 |

以下命令核对架构并计算此次构建两个附件的 SHA-256。下载用户也可在附件所在目录使用 `shasum -a 256 文件名`，与发布页对应文件的摘要逐一比对。摘要不证明开发者身份。

```bash
version=$(node -p "require('./packages/desktop/package.json').version")
cd packages/desktop/dist-release
lipo -archs mac-arm64/Kite.app/Contents/MacOS/Kite
shasum -a 256 "Kite-$version-arm64.dmg" "Kite-$version-arm64-mac.zip"
```

## 发布前

[下载页](https://zhouap88-png.github.io/kite/zh.html#downloads)在浏览器本地核对文件，支持 DMG、EXE、两种 ZIP 和 `kite-check.mjs`。校验值一致只能说明文件与发布记录相符，不能证明发布者身份。

更新版本时，将最终文件的字节数和 SHA-256 填入 `site/index.html` 中对应下载链接的 `data-bytes` 和 `data-sha256`。按文件名排序生成 `SHA256SUMS.txt`，每行用两个空格分隔小写摘要和文件名，以 LF 结束。用独立核对过的字节数和清单文件摘要更新 `scripts/download-integrity.test.mjs`，再运行以下命令。

```bash
node scripts/render-chinese.mjs
node --test scripts/download-integrity.test.mjs scripts/share.test.mjs
```

在目标 Mac 上核验应用启动和主要操作，记录签名、公证与校验结果。发布说明应标明测试过的架构、已知限制、对应提交和校验摘要。用户可通过[问题反馈](https://github.com/zhouap88-png/kite/issues)提供现象和复现步骤，请勿附上私有仓库内容或登录凭据。

[现有发布脚本](../scripts/release-mac.sh)会向 GitHub 上传文件，且可能覆盖同一标签的已有附件。只想构建本地应用时请使用 `pnpm dist:mac:local`。
