# 🦞 Microi.OpenClaw

**OpenClaw 本地管理工具** —— 一键环境搭建 & 服务管理 & 远程连接 Microi 吾码低代码平台

<p>
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-blue" />
  <img src="https://img.shields.io/badge/Node.js-18+-green" />
  <img src="https://img.shields.io/badge/Vue-3.4-brightgreen" />
  <img src="https://img.shields.io/badge/Express-4.x-lightgrey" />
  <img src="https://img.shields.io/badge/license-MIT-orange" />
</p>

---

## 📖 简介

`Microi.OpenClaw` 是 [OpenClaw](https://github.com/openclaw/openclaw) 的 **本地管理控制台**，帮助你在 Windows / macOS / Linux 上：

1. **一键安装** Python、Playwright、Chromium 等运行环境
2. **可视化管理** OpenClaw 服务的启动 / 停止 / 重启
3. **实时查看** 运行日志和系统资源
4. **编辑配置** config.yaml（可视化 + YAML 源码双模式）
5. **远程连接** [Microi 吾码低代码平台](https://microi.net)，实现云端统一管理多节点

> 💡 本项目可独立使用，也可搭配 **Microi 吾码低代码平台** 实现多节点集中管控。

---

## 📸 界面预览

| 主页概览 | 环境管理 | 服务管理 |
|:---:|:---:|:---:|
| 系统状态 + 快捷操作 | 一键检测 + 安装依赖 | 启停服务 + 实时输出 |

| 配置编辑 | 实时日志 | 远程连接 |
|:---:|:---:|:---:|
| 可视化 / YAML 双模式 | WebSocket 实时推送 | 连接 Microi 平台 |

---

## ✨ 功能特性

| 功能 | 说明 |
|---|---|
| 📦 环境检测 | 自动检测 Python、pip、Playwright、Chromium、Git 是否已安装 |
| 🚀 一键安装 | 一键安装所有依赖环境（Playwright + Chromium + requirements.txt） |
| ▶️ 服务管理 | 启动 / 停止 / 重启 OpenClaw 主进程，显示 PID、运行时间 |
| 📋 实时日志 | WebSocket 实时推送日志，支持级别过滤、自动滚动 |
| ⚙️ 配置编辑 | 可视化编辑 LLM、爬虫、发布、调度配置，也可直接编辑 YAML |
| 📊 系统监控 | CPU / 内存使用率实时显示 |
| 🔗 远程连接 | 心跳上报到 Microi 平台，实现多节点统一管理 |
| 📥 版本更新 | 一键 `git pull` 拉取 OpenClaw 最新代码 |
| 📁 打开目录 | 在文件管理器中打开 OpenClaw 工作目录 |

---

## 🏗️ 架构

```
microi.openclaw/
├── electron/                  # Electron 主进程
│   └── main.js                # 桌面应用入口
├── OpenClaw/                  # OpenClaw Python 项目（自动克隆）
│   ├── main.py
│   ├── config.yaml
│   └── requirements.txt
├── scripts/
│   └── setup.js               # 自动克隆脚本
├── index.html                 # 页面入口
├── package.json               # 项目配置 + electron-builder 打包配置
├── vite.config.js             # Vite 构建配置
│
├── src/                       # 前端 (Vue 3 + Element Plus)
│   ├── main.js                # 入口
│   ├── App.vue                # 根组件(暗色主题)
│   ├── router/index.js        # 路由
│   └── views/
│       ├── Layout.vue         # 侧边栏布局
│       ├── Home.vue           # 主页(状态+快捷操作)
│       ├── Environment.vue    # 环境管理
│       ├── Service.vue        # 服务管理
│       ├── Config.vue         # 配置编辑
│       ├── Logs.vue           # 实时日志
│       └── Remote.vue         # 远程连接
│
├── server/                    # 后端 (Express + WebSocket)
│   ├── index.js               # 服务入口(端口5567)
│   ├── utils.js               # 工具函数(路径探测)
│   └── routes/
│       ├── env.js             # 环境检测与安装
│       ├── service.js         # 服务启停
│       ├── config.js          # 配置读写
│       ├── logs.js            # 日志读取
│       ├── status.js          # 系统状态
│       ├── machine.js         # 机器信息
│       ├── remote.js          # 远程连接
│       └── action.js          # 快捷操作
│
├── dist/                      # 前端构建产物
└── release/                   # 安装包输出目录
```

---

## 🚀 快速开始

### 普通用户（推荐）

直接下载安装包，双击安装即可使用，无需任何编程知识：

| 平台 | 下载 |
|---|---|
| Windows | [Microi.OpenClaw-Setup.exe](https://gitee.com/microi-net/microi.openclaw/releases) |
| macOS | [Microi.OpenClaw.dmg](https://gitee.com/microi-net/microi.openclaw/releases) |
| Linux | [Microi.OpenClaw.AppImage](https://gitee.com/microi-net/microi.openclaw/releases) |

安装后打开应用，即可看到管理界面。

### 开发者

如果你想从源码运行或参与开发：

```bash
git clone https://gitee.com/microi-net/microi.openclaw.git
cd microi.openclaw
npm install
npm run dev
```

> `npm install` 会自动将 OpenClaw Python 项目克隆到 `OpenClaw/` 目录下。

### 首次使用

1. 打开管理界面后，进入 **环境管理** 页面
2. 如果 Python 未安装，请先到 [python.org](https://www.python.org/downloads/) 下载安装（Windows 安装时勾选 **Add Python to PATH**）
3. 点击 **🚀 一键安装全部依赖**，自动安装 Playwright + Chromium + OpenClaw 依赖
4. 全部显示 ✅ 后，进入 **服务管理** 页面（或主页快捷操作），点击 **▶ 启动**
5. 查看实时进程输出，确认 OpenClaw 服务正常运行

### 目录结构

安装后 OpenClaw 项目会保存在用户数据目录下（安装包模式）或项目内部（源码模式）。

---

## 📦 构建安装包

开发者可自行构建各平台安装包：

```bash
# 构建 Windows 安装包 (.exe)
npm run build:win

# 构建 macOS 安装包 (.dmg)
npm run build:mac

# 构建 Linux 安装包 (.AppImage)
npm run build:linux
```

构建产物输出到 `release/` 目录。

---

## 🔗 搭配 Microi 吾码低代码平台使用

`Microi.OpenClaw` 可以作为 Microi 低代码平台的**本地节点**，实现多台电脑的 OpenClaw 服务由一个平台统一管理。

### 架构示意

```
                    ┌─────────────────────┐
                    │  Microi 低代码平台   │
                    │  (云端 / 内网服务器)  │
                    │                     │
                    │  oc_server_node 表   │
                    │  管理多个节点        │
                    └─────┬───────┬───────┘
                          │       │
              心跳上报     │       │    心跳上报
                          ▼       ▼
              ┌───────────────┐ ┌───────────────┐
              │ 节点A (Win)    │ │ 节点B (Mac)    │
              │ microi.openclaw│ │ microi.openclaw│
              │ ↓ 管理 ↓      │ │ ↓ 管理 ↓      │
              │ OpenClaw      │ │ OpenClaw      │
              └───────────────┘ └───────────────┘
```

### 配置步骤

1. **搭建 Microi 平台**：部署 [Microi.net](https://microi.net) 低代码平台
2. **导入数据库表**：执行 `ai-helper/OpenClaw/sql/oc_tables.sql` 创建管理所需的 13 张数据表
3. **部署接口引擎**：将 `ai-helper/OpenClaw/apiengine/` 中的 6 个 JS 文件导入 Microi 接口引擎
4. **部署管理界面**：将 `microi.web/src/views/openclaw/` 下的管理页面部署到 Microi 前端
5. **本地节点连接**：
   - 在 `Microi.OpenClaw` 的 **远程连接** 页面填入 Microi 平台地址
   - 填入节点名称和密钥
   - 点击 **连接** 开始心跳上报
6. **平台管理**：在 Microi 管理端即可看到所有在线节点，执行任务调度

### 独立使用（不搭配平台）

如果只需要在**单台电脑**上使用 OpenClaw，无需部署 Microi 平台，直接使用 `Microi.OpenClaw` 的本地管理界面即可完成所有操作。

---

## 🛠️ 技术栈

| 层级 | 技术 | 说明 |
|---|---|---|
| 桌面框架 | Electron 33 | 跨平台桌面应用 |
| 前端框架 | Vue 3 + Vite | 现代化前端工具链 |
| UI 组件 | Element Plus | 企业级组件库 |
| 状态管理 | Pinia | 轻量状态管理 |
| 后端框架 | Express 4 | Node.js Web 框架 |
| 实时通信 | ws (WebSocket) | 日志推送 & 进程输出 |
| 配置解析 | yaml | 读写 config.yaml |
| 进程管理 | tree-kill | 跨平台进程树终止 |
| 机器标识 | node-machine-id | 生成机器唯一码 |
| 终端 | xterm.js | Web 终端渲染（可选） |

---

## 📝 配置说明

### 目录关系

本工具默认查找 **项目目录下的** `OpenClaw/` 作为 OpenClaw 项目路径（`npm install` 时自动克隆）。如需自定义，修改 `server/utils.js` 中的 `OPENCLAW_DIR`。

### 端口

| 服务 | 端口 | 说明 |
|---|---|---|
| 前端开发 | 5566 | Vite 开发服务器 |
| 后端 API | 5567 | Express + WebSocket |

### 环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `PORT` | 5567 | 后端服务端口 |

---

## ❓ 常见问题

### Q: Python 安装按钮显示"请手动安装"？

Python 需要从官网下载安装包，无法通过 pip 自动安装。请前往 https://www.python.org/downloads/ 下载。

**Windows 注意**：安装时请勾选 **"Add Python to PATH"**。

### Q: Playwright 安装 Chromium 很慢？

Playwright 需要下载约 100-200MB 的 Chromium 浏览器。如果网络较慢，可设置 pip 镜像或代理：

```bash
# 设置pip镜像
pip config set global.index-url https://pypi.tuna.tsinghua.edu.cn/simple
```

### Q: 启动 OpenClaw 报错"找不到 main.py"？

安装包模式下，首次启动会自动克隆 OpenClaw 项目。如果失败，可在 **环境管理** 页面中点击安装 OpenClaw 依赖，会自动重新克隆。

### Q: 如何修改 OpenClaw 项目路径？

设置环境变量 `OPENCLAW_DIR` 指向你的 OpenClaw 项目路径即可。开发者也可直接编辑 `server/utils.js`。

### Q: macOS 上 Playwright 安装失败？

macOS 可能需要先安装 Xcode 命令行工具：

```bash
xcode-select --install
```

---

## 🔧 开发命令

```bash
# 同时启动前端 + 后端（Web 开发模式）
npm run dev

# Electron 开发模式（桌面窗口）
npm run dev:electron

# 仅启动后端
npm run dev:server

# 仅启动前端
npm run dev:client

# 构建前端
npm run build:web

# 构建 Windows 安装包
npm run build:win

# 生产模式运行（不打包）
npm start
```

---

## 🤝 相关项目

| 项目 | 说明 |
|---|---|
| [OpenClaw](https://github.com/miaoxworld/OpenClaw) | OpenClaw Python 自动化引擎 |
| [Microi.net](https://microi.net) | Microi 吾码低代码平台 |

---

## 📄 许可证

MIT License

---

Made with ❤️ for the OpenClaw & Microi community
