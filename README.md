# 墨纲 · InkTree

轻量化、本地优先（Local-First）、用户自带云端（BYOC）的双视图大纲与思维导图软件。

- **开源仓库**：<https://github.com/loushurui93-art/inktree>
- **在线网页版 / iPhone PWA**：<https://loushurui93-art.github.io/inktree/>
- **客户端下载（Windows `.exe` / Android `.apk`）**：前往 [GitHub Releases](https://github.com/loushurui93-art/inktree/releases)

## 核心特性

- **零服务器依赖**：所有数据保存在本地 IndexedDB，可选绑定你自己的 **GitHub 私有仓库** 或 **坚果云 / 通用 WebDAV** 自动同步。
- **双视图 100% 同源**：在大纲（类幕布）与思维导图（向右逻辑图 / 左右脑图 / 向下树状图）之间无缝切换。
- **极简纸墨风**：浅色纸墨 / 深色夜墨双主题，打开即用，无多余装饰。
- **节点富内容**：Markdown 备注、超链接、彩色标签、待办勾选、进度圆环、优先级、压缩插图（`assets/<hash>.webp` 分离存储，仅上传一次）。
- **三端原生体验**：
  - **Windows**（Tauri 2.0 原生 `.exe`）：原生 HTTP 请求，可直接连接坚果云 WebDAV，不受浏览器跨域限制。
  - **Android 平板/手机**（Tauri 2.0 原生 `.apk`）：原生 HTTP 直连坚果云 + 双指缩放/触控编辑栏。
  - **iPhone / 任意浏览器**（HTTPS PWA）：Safari 打开 [在线地址](https://loushurui93-art.github.io/inktree/) → 分享 → **添加到主屏幕** 即可全屏离线使用。

## BYOC 云端绑定指引

### 方式一：GitHub 私有仓库（推荐，全端含 iPhone PWA 原生直连）

- **Windows `.exe` / Android `.apk` 一键绑定**：在「云端同步设置」中点击 **一键登录 GitHub 自动建库**，按提示在任意浏览器打开 `https://github.com/login/device` 并输入 8 位验证码（支持一键复制验证码与授权链接，方便粘贴到 Edge 等浏览器），授权后自动创建并绑定私有仓库 `inktree-data`。
- **iPhone Safari PWA 推荐扫码导入**：在桌面或安卓端配好后，点右上角 **扫码同步配置**，用 iPhone 扫码或粘贴配置码即可 2 秒完成绑定。
- **手动绑定（单仓库最小权限 Fine-grained PAT）**：
  1. 在 GitHub 创建一个私有仓库（例如 `inktree-data`，建议勾选 README）。
  2. 前往 **Settings → Developer settings → Personal access tokens → Fine-grained tokens** 创建一个最小权限 Token：
     - Repository access：仅选择刚创建的私有仓库；
     - Permissions：点击 **`+ Add permissions`** → 勾选 **`Contents`** → 改为 **`Read and write`**。
  3. 在墨纲「云端同步 → GitHub 私有仓库」粘贴 Token，点击「自动识别」并保存即可（所有外链按钮旁均提供 **复制链接** 选项）。

### 方式二：坚果云 / 通用 WebDAV

1. 在坚果云网页版「账户信息 → 安全选项 → 第三方应用管理」添加应用，获取应用密码。
2. 在墨纲「云端同步 → WebDAV」点击 **填入坚果云模板**，填写邮箱与应用密码即可。
3. **关于跨域**：Windows / Android 原生客户端直接连接坚果云，无需转发；纯浏览器 / iPhone Safari PWA 若需连接坚果云，可参照 [`docs/cloudflare-worker-webdav-proxy.js`](docs/cloudflare-worker-webdav-proxy.js) 部署一份仅限自己域名与目录使用的 Cloudflare Worker 转发脚本。

## 常用快捷键（大纲视图）

| 快捷键 | 功能 |
| --- | --- |
| `Enter` | 新建同级节点 |
| `Tab` / `Shift+Tab` | 缩进为子节点 / 提升为父级同级 |
| `Alt+↑` / `Alt+↓` | 与上 / 下兄弟节点交换顺序 |
| `↑` / `↓` | 在可见节点间移动焦点 |
| `Backspace`（空节点） | 删除当前节点并聚焦上一节点 |
| `Ctrl/Cmd+Z` / `Ctrl/Cmd+Shift+Z` | 撤销 / 重做 |
| `Ctrl/Cmd+V`（粘贴图片） | 自动压缩并作为插图添加到当前节点 |

## 本地开发与构建

```bash
pnpm install
pnpm dev                    # 启动本地 Web 开发服务器
pnpm test                   # 运行 Vitest 单元测试
pnpm build                  # 构建生产 Web / PWA（输出 dist/）
pnpm tauri build --bundles nsis           # 构建 Windows NSIS 安装包
pnpm tauri android build --apk --target aarch64  # 构建 Android ARM64 APK
```
