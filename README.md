<div align="center">

<img src="public/icon-512.png" width="84" alt="墨纲 InkTree 图标" />

# 墨纲 · InkTree

**极速打开、本地优先、自带云端（BYOC）的双视图大纲与思维导图**

[![Version](https://img.shields.io/badge/version-v0.6.0-2F5D50?style=flat-square)](https://github.com/loushurui93-art/inktree/releases/tag/v0.6.0)
[![License: MIT](https://img.shields.io/badge/license-MIT-2F5D50?style=flat-square)](LICENSE)
[![Platforms](https://img.shields.io/badge/platform-Windows%20%7C%20Android%20%7C%20iPhone%20PWA-5CA690?style=flat-square)](#三端安装与快速开始)
[![Stack](https://img.shields.io/badge/stack-React%2019%20%C2%B7%20TypeScript%20%C2%B7%20Tauri%202-3A5A50?style=flat-square)](#技术架构与本地开发构建)
[![BYOC](https://img.shields.io/badge/BYOC-GitHub%20%7C%20WebDAV-2F5D50?style=flat-square)](#byoc-自带云端同步保姆级指引)

[在线体验 / iPhone PWA](https://loushurui93-art.github.io/inktree/) · [下载客户端（exe / apk）](https://github.com/loushurui93-art/inktree/releases) · [云端同步指引](#byoc-自带云端同步保姆级指引) · [快捷键](#常用快捷键速查表) · [本地构建](#技术架构与本地开发构建)

<br />

<img src="docs/images/mindmap-light.png" alt="墨纲 InkTree 浅色纸墨风脑图视图" width="100%" />

</div>

---

## 为什么选择墨纲？

- **纸墨美学，毫秒启动**：无广告、无会员、无臃肿插件市场。浅色纸墨（`#FAF9F6` + 松烟绿 `#2F5D50`）与深色夜墨（`#161614`）双主题，双击即开、打开即写。
- **大纲 ↔ 导图 100% 同源**：像幕布一样在流畅大纲里快速倾倒想法，一键切换为向右逻辑图、左右脑图或向下树状图整理全局结构，数据零转换损耗。
- **零服务器，自带云端（Local-First + BYOC）**：所有文档首先保存在本机 IndexedDB，不经过任何第三方中心服务器；绑定你自己的 **GitHub 私有仓库** 或 **坚果云 / WebDAV** 即可实现多端自动同步。
- **三端无缝覆盖**：提供 **Windows 原生 `.exe`**、**Android 原生 `.apk`** 以及 **iPhone Safari HTTPS PWA**，电脑深耕、平板批注、手机随时查阅与修改。

---

## 界面预览

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/images/outline-light.png" alt="大纲视图与节点详情面板" /><br />
      <sub><b>类幕布大纲视图 + 节点富内容面板</b><br />支持分支聚焦、备注、超链接、标签、进度与优先级</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/images/mindmap-dark.png" alt="深色夜墨风向右逻辑图" /><br />
      <sub><b>深色夜墨风 + 向右逻辑图</b><br />夜间护眼写作，支持自由缩放、拖拽与自适应居中</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/images/sync-github.png" alt="BYOC 云端同步设置" /><br />
      <sub><b>傻瓜化云端同步设置</b><br />外链均自带「复制链接」按钮，方便粘贴到常用浏览器</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/images/sync-qr.png" alt="AES-256 加密二维码跨端配对" /><br />
      <sub><b>AES-256 加密二维码离线跨端配对</b><br />一台配好、另两台扫码 2 秒同步，全程离线不经服务器</sub>
    </td>
  </tr>
</table>

<table>
  <tr>
    <td width="300" align="center">
      <img src="docs/images/mobile-view.png" width="260" alt="移动端与 iPhone PWA 视图" />
    </td>
    <td>
      <h3>专为移动与平板打磨的随身体验</h3>
      <ul>
        <li><b>iPhone Safari PWA</b>：添加到主屏幕后全屏无地址栏启动，离线秒开。</li>
        <li><b>触控友好</b>：支持导图双指缩放、拖拽浏览、底部快捷编辑栏随时改节点。</li>
        <li><b>跨设备无缝接力</b>：在电脑或平板一键绑定云端后，手机扫一下二维码即可接入同一私有仓库，随时查看和修改。</li>
      </ul>
    </td>
  </tr>
</table>

---

## 核心功能一览

- **双视图与 3 种导图布局**
  - **大纲视图**：支持任意节点圆点聚焦进入子分支、顶部面包屑返回上层、键盘全流程操作与折叠/展开。
  - **思维导图视图**：一键切换 **向右逻辑图**、**左右脑图**、**向下树状图**，内置自适应居中（Fit View）与缩放控制。
- **节点富内容**
  - **安全 Markdown 备注**（支持 `**加粗**`、`*斜体*`、`` `代码` ``、链接与无序列表，大纲实时预览 + 属性面板编辑/预览切换）、安全超链接（过滤危险协议）、彩色标签、待办勾选、进度圆环（`0%–100%`）、优先级（`P1–P3`）。
  - **节点插图**：支持 `Ctrl/Cmd+V` 粘贴或选图，客户端自动压缩为 WebP 并按内容哈希分离存储为 `assets/<sha256>.webp`，同一张图永不重复上传。
- **文档管理与导入导出**
  - 文件夹分类、文档置顶、**一键复制副本**、删除二次确认防误触、全文实时搜索、`Ctrl/Cmd+F` 文档内节点搜索与自动展开定位、大纲 **全部折叠/展开** 与 **未完成待办 / `#标签` 筛选**、回收站（触控端直接可操作）。
  - 支持导出 **PNG / SVG 图片、Markdown、OPML（幕布 / WorkFlowy 通用）、JSON（单篇或全库备份，可选内嵌本地图片完全离线迁移）**，以及从 **Markdown / OPML / JSON（含全库备份与图片还原）** 导入重建导图；移动端支持调用系统分享面板保存/发送。
- **安全与可靠**
  - 文本输入自动合并撤销栈（`Ctrl/Cmd+Z` / `Ctrl/Cmd+Shift+Z`）并同步云端；大纲视图在手机/平板端配备底部悬浮触控编辑条（提升/缩进/上移/下移/子项/属性/撤销）。
  - 严格的三向对比同步引擎，支持 GitHub/WebDAV ETag `304` 零额度轮询、并发拉取、瞬时网络抖动自动重试、桌面端本机热切换代理与 **网络诊断**、离线图片失败一键重试、以及 **冲突差异节点预览（`+`/`~`/`-`）**。
  - 切换不同云端仓库时自动重绑定元数据，防止误删本地文档；未同步完成时关闭页面自动提醒；首屏按需懒加载拆分包体，冷启动更快。

---

## 三端安装与快速开始

| 平台 | 获取方式 | 特点与说明 |
| --- | --- | --- |
| **Windows 10/11** | [下载 `InkTree_0.6.0_x64-setup.exe`](https://github.com/loushurui93-art/inktree/releases/tag/v0.6.0) | Tauri 2 原生客户端（支持 **本机热代理/SOCKS5**、**一键登录 GitHub 自动建库** 与 **坚果云直连**） |
| **Android 平板 / 手机** | [下载 `InkTree_v0.6.0_android-arm64.apk`](https://github.com/loushurui93-art/inktree/releases/tag/v0.6.0) | ARM64 原生安装包（固定正式签名支持无缝覆盖升级，支持 **一键登录** 与 **坚果云直连**） |
| **iPhone / 任意浏览器** | 打开 [loushurui93-art.github.io/inktree](https://loushurui93-art.github.io/inktree/) | HTTPS PWA：在 iPhone **Safari** 打开 → 点击底部分享按钮 → **添加到主屏幕** 即可全屏离线使用 |

> 提示：所有安装包均由 GitHub Actions 自动构建并发布在 [Releases 页面](https://github.com/loushurui93-art/inktree/releases)。

---

## BYOC 自带云端同步保姆级指引

墨纲没有任何中心化后端服务器。你的数据**只存在你的设备与你自己的云端账号里**：

```mermaid
flowchart LR
  win["Windows 客户端 (.exe)"] --> gh["GitHub 私有仓库 (推荐)"]
  and["Android 客户端 (.apk)"] --> gh
  ios["iPhone Safari PWA"] --> gh

  win -. "原生直连 (免跨域)" .-> dav["坚果云 / WebDAV"]
  and -. "原生直连 (免跨域)" .-> dav
  ios -. "可选 Worker 转发" .-> dav

  win -. "AES-256 离线二维码配对" .-> ios
  win -. "AES-256 离线二维码配对" .-> and
```

### 方案一（推荐）：GitHub 私有仓库

全端（含 iPhone Safari PWA）原生支持跨域直连，免费稳定、自带版本历史。

#### A. Windows / Android 一键登录自动建库（最省事）

1. 打开墨纲，点击左下角 **「未配置云端」**（或右上角 **「连接云端」**）。
2. 在 **GitHub 私有仓库** 标签页点击 **「一键登录 GitHub 自动建库」**。
3. 弹窗会生成 **8 位授权码**，并提供 **「复制验证码」**、**「复制授权链接」**、**「打开授权页 ↗」** 三个按钮（若 GitHub 登录在 Edge 等非默认浏览器，直接复制链接过去打开即可）。
4. 在浏览器打开 `https://github.com/login/device`，粘贴 8 位验证码并点击 **Authorize**。
5. 切回墨纲，应用会自动完成：**检测或新建私有仓库 `inktree-data` → 初始化 → 绑定凭据 → 开始同步**。

#### B. iPhone / 第二台设备 2 秒扫码同步

1. 在已经绑好云端的设备上打开 **「云端同步设置」**，点击右上角 **「扫码同步配置」**。
2. 选择 **「导出给其他设备」**（可选填 4–6 位保护口令，使用 **AES-256-GCM** 在本地离线加密）。
3. 在手机 / 平板上打开 **「扫码同步配置」→「从其他设备导入」**，支持 **摄像头扫码 / 识别截图二维码 / 粘贴配置码**，2 秒填好全部参数。

#### C. 手动单仓库最小权限令牌（Fine-grained PAT）

如果你更偏好只授权单个仓库的极简最小权限：

1. 新建私有仓库（建议勾选 README）：https://github.com/new?name=inktree-data&visibility=private
2. 生成细粒度访问令牌：https://github.com/settings/personal-access-tokens/new?name=InkTree+Sync
   - **Expiration**：选择有效期（如 `90 days` 或更长）。
   - **Repository access**：选择 **Only select repositories** → 勾选 `inktree-data`。
   - **Permissions**：点击右上角 **`+ Add permissions`** → 勾选 **`Contents`** → 改为 **`Read and write`**（自动附带的 `Metadata: Read-only` 保持默认即可）。
3. 复制生成的 `github_pat_...` 令牌，贴入墨纲第一步输入框，应用会自动识别仓库并填表，点击 **「保存并同步」** 即可。

> 小贴士：弹窗内的 **「去建私有库」**、**「去生成令牌」**、**「去坚果云」** 等外链旁均配有 **「复制链接」** 按钮，方便粘贴到你已登录账号的浏览器中操作；如无代理环境访问 GitHub 较慢，可参照 [`docs/cloudflare-worker-github-proxy.js`](docs/cloudflare-worker-github-proxy.js) 部署专属 Worker 并填入「高级选项 → GitHub API 加速地址」。

### 方案二：坚果云 / 通用 WebDAV

1. 登录坚果云网页版 →「账户信息 → 安全选项 → 第三方应用管理」添加应用（如 `InkTree`），复制生成的**应用密码**（不是登录密码）。
2. 在墨纲「云端同步设置」切换到 **WebDAV（坚果云）**，填入坚果云邮箱和应用密码即可。
3. **关于跨域**：
   - **Windows `.exe` / Android `.apk`**：内置原生 HTTP 客户端，自动直连坚果云，无需任何转发。
   - **纯浏览器 / iPhone Safari PWA**：受浏览器 CORS 策略限制，若需连接坚果云，可参照 [`docs/cloudflare-worker-webdav-proxy.js`](docs/cloudflare-worker-webdav-proxy.js) 部署一份仅限自己域名与目录使用的 Cloudflare Worker 转发地址（或直接使用方案一 GitHub 私有仓库）。

### 云端目录结构与冲突保护

同步仓库中采用简洁可读的分离结构，方便随时备份与迁移：

```text
inktree/
├── folders.json            # 文件夹元数据
├── maps/
│   └── <docId>.json        # 每篇导图独立 JSON 文件
└── assets/
    └── <sha256>.webp       # 压缩后的节点插图（内容寻址，仅上传一次）
```

---

## 常用快捷键速查表

| 快捷键 | 功能（大纲视图） |
| --- | --- |
| `Enter` | 新建同级节点 |
| `Tab` / `Shift+Tab` | 缩进为子节点 / 提升为父级同级 |
| `Alt+↑` / `Alt+↓` | 与上 / 下兄弟节点交换顺序 |
| `↑` / `↓` | 在可见节点间移动焦点 |
| `Backspace`（空节点） | 删除当前节点并聚焦上一节点 |
| `Ctrl/Cmd+F` | 文档内搜索节点并自动展开定位 |
| `Ctrl/Cmd+Z` / `Ctrl/Cmd+Shift+Z` | 撤销 / 重做（自动合并连续输入并触发云同步） |
| `Ctrl/Cmd+V`（粘贴图片） | 自动压缩为 WebP 并作为插图添加到当前节点 |

---

## 技术架构与本地开发构建

- **前端核心**：React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + Zustand + Immer + IndexedDB (`idb`)
- **跨端原生**：Tauri 2.0（`plugin-http`、`plugin-store`、`plugin-opener` + 严格 CSP）
- **离线 PWA**：`vite-plugin-pwa`（自动预缓存与更新）
- **配对与测试**：`qrcode` + `jsqr` + Web Crypto AES-256-GCM + Vitest

```bash
# 1. 安装依赖
pnpm install

# 2. 本地开发预览
pnpm dev

# 3. 运行单元测试
pnpm test

# 4. 构建生产 Web / PWA（输出 dist/）
pnpm build

# 5. 构建桌面 / 安卓安装包
pnpm tauri build --bundles nsis
pnpm tauri android build --apk --target aarch64
```

> **开源二开提示**：如需在自己的 Fork 中使用独立的 GitHub OAuth App 一键登录，在 GitHub Developer settings 新建一个 OAuth App（勾选 **Enable Device Flow**，**不要**勾选 `Expire user access tokens`），构建时设置环境变量 `VITE_GITHUB_OAUTH_CLIENT_ID=<你的 Client ID>` 即可，全程无需 `client_secret`。
