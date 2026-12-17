# Kite macOS 桌面端构建与打包指南

本文档说明如何从源码构建、验证并打包 Kite 的 macOS 桌面端应用（`Kite.app`、`.dmg` 安装镜像与 `.zip` 归档包）。

---

## 1. 环境要求

- **操作系统**：macOS（Apple Silicon `arm64` 或 Intel `x64`）
- **Node.js**：`>= 20.0.0`（推荐 22 LTS）
- **包管理器**：`pnpm >= 9.0.0`

---

## 2. 安装依赖与构建验证

在仓库根目录执行：

```bash
# 1. 安装依赖（国内网络建议附带 ELECTRON_MIRROR 加速 Electron 二进制下载）
ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/" pnpm install

# 2. 全量构建（core -> server -> desktop）
pnpm build

# 3. 严格类型检查与自动化测试
pnpm typecheck
pnpm test
```

仅启动本地热更新开发模式：

```bash
pnpm dev
```

---

## 3. 打包 macOS 桌面应用（`Kite.app` / `.dmg` / `.zip`）

### 方式 A：标准打包（默认）

```bash
pnpm dist:mac
```

该命令会依次执行：
1. `pnpm build` 编译 `@relay-space/core`、`@relay-space/server` 与 `electron-vite build`（Main / Preload / Renderer）；
2. 调用 `electron-builder --mac`，按 [packages/desktop/electron-builder.yml](../packages/desktop/electron-builder.yml) 生成 `.app`、`.dmg` 与 `.zip`。

### 方式 B：国内网络加速 + 本地免 Apple 开发者签名打包（推荐本机打包）

如果本机未配置 Apple Developer 签名证书，或下载 Electron / `dmgbuild` 二进制较慢，使用以下命令可一把稳定完成：

```bash
ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/" \
ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/" \
CSC_IDENTITY_AUTO_DISCOVERY=false \
pnpm dist:mac
```

> **说明**：`CSC_IDENTITY_AUTO_DISCOVERY=false` 会跳过自动搜索本机 Apple 代码签名证书，避免本地未配置签名时卡住或报错；需要正式对外分发公证时，移除该变量并配置 `CSC_LINK`、`CSC_KEY_PASSWORD` 与 `APPLE_ID` / `APPLE_APP_SPECIFIC_PASSWORD` / `APPLE_TEAM_ID`。

---

## 4. 打包产物位置与安装

打包成功后，所有产物输出在 `packages/desktop/dist-release/`（已被 `.gitignore` 忽略，不会污染 Git 仓库）：

| 产物路径 | 说明 |
| :--- | :--- |
| `packages/desktop/dist-release/mac-arm64/Kite.app` | 可直接双击运行或拖入 `/Applications` 的 macOS 应用包（Intel 机型目录为 `mac/`） |
| `packages/desktop/dist-release/Kite-<version>-arm64.dmg` | 带 `/Applications` 拖拽快捷方式的 macOS 安装镜像 |
| `packages/desktop/dist-release/Kite-<version>-arm64-mac.zip` | 便携压缩包，适合自动更新或分发 |

快速命令行打开刚打好的应用：

```bash
open packages/desktop/dist-release/mac-arm64/Kite.app
```

---

## 5. 打包配置与常见排障

- **打包配置文件**：[packages/desktop/electron-builder.yml](../packages/desktop/electron-builder.yml)（定义 `appId`、`productName`、图标路径 `resources/icon.png`、输出目录 `dist-release` 与 DMG 布局）。
- **应用图标资源**：[packages/desktop/resources/icon.png](../packages/desktop/resources/icon.png)（1024×1024 RGBA 透明圆角 PNG，由 `electron-builder` 自动转换为 macOS `.icns`）。
- **下载 Electron 二进制超时/卡住**：务必设置 `ELECTRON_MIRROR` 与 `ELECTRON_BUILDER_BINARIES_MIRROR` 环境变量。
- **pnpm 提示 `ERR_PNPM_IGNORED_BUILDS`**：仓库根目录 [pnpm-workspace.yaml](../pnpm-workspace.yaml) 已配置 `allowBuilds`（放行 `electron` / `esbuild`，禁用仅 Windows 用的 `electron-winstaller`），一般无需手动处理。
- **首次打开未签名 `Kite.app` 被 macOS Gatekeeper 拦截**：在 Finder 中右键点击 `Kite.app` → 选择「打开」→ 确认「仍要打开」，或在终端执行 `xattr -cr packages/desktop/dist-release/mac-arm64/Kite.app`。
