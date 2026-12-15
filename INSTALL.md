# 老板工作台 · 一键安装指南

给老板的电脑装一次，之后老板只用 WorkBuddy；工作台网页用来看总览（桌面图标一点就开）。

- 系统：Windows 10 / 11，**不需要管理员权限**，装在当前用户下
- **Mac（macOS 12 以上）**：双击 `安装老板工作台.command`，见 [第 9 节](#9-mac-版)；下面 1～8 节以 Windows 为例，流程相同
- 时间：第一次 5～10 分钟（要联网下载依赖），以后重装 1 分钟内
- 重复安装是安全的：已有的数据、密钥、微信规则都会保留

---

## 1. 装之前

| 准备 | 说明 |
|---|---|
| WorkBuddy | 先装好并登录。安装程序会自动把连接器、技能、专家接进去；没装也能装工作台，装好 WorkBuddy 后再双击一次安装即可 |
| Python 3.10～3.13 | 没有的话安装程序会提示用 winget 自动装（只装给当前用户）；也可以到 python.org 装 3.12，勾选 *Add python.exe to PATH* |
| Node.js 18+ | 通常不用管：WorkBuddy 自带 Node，安装程序会复制一份到项目里用；都没有时会提示用 winget 装 |
| 文件夹位置 | 把整个项目文件夹放到固定位置，例如 `D:\老板工作台`。**不要**放在桌面、下载目录或网盘同步目录里（装好后不要再移动，移动了重新双击安装即可） |

## 2. 安装

1. 双击项目根目录的 **`安装老板工作台.bat`**（Windows 提示"已保护你的电脑"时点 *更多信息 → 仍要运行*）。
2. 选行业模板：董事长 / 多业态集团（地产 + 矿山 + 商会）是默认项，直接回车。
3. 微信只读读取：问到时**先确认微信账号本人已同意**，再回答 `y`（见第 4 节）；不确定就直接回车跳过，以后随时可以再开。
4. 等它装完：浏览器会自动打开工作台，桌面多一个「老板工作台」图标。

安装窗口最后会列出做了什么、还差什么。出错时窗口会停住并说明原因，处理后重新双击即可，已完成的步骤不会重复做。

## 3. 装完在 WorkBuddy 里做三件事

1. **完全退出 WorkBuddy 再打开**，在 MCP / 连接器 里找到 `boss-workbench`，点「信任」。
2. 在「专家」里找到 **「董事长办公室」**（秦办妥带 8 位成员）。没看到的话，在 WorkBuddy 对话里说：
   `用专家管理技能注册这个专家：%USERPROFILE%\.workbuddy\plugins\marketplaces\my-experts\plugins\chairman-office`
3. 按 [`workbuddy/README.md`](workbuddy/README.md) 建两个项目（董事长办公室 / 商会事务）和晨报定时任务——都是复制粘贴。

试一句：**「今天有什么需要我拍板的？」**

## 4. 微信只读读取（可选）

| 要点 | 说明 |
|---|---|
| 本人同意 | 读的是这台电脑上登录的微信的聊天记录，必须是微信账号本人知情并同意 |
| 只读 | 不会用这个微信发任何消息；要回复一律先生成草稿，老板确认后由人去发 |
| 不出本机 | 聊天数据在本机解密、本机处理；工作台页面的隐私遮罩默认开启 |
| 数据库密钥 | 需要本人提供（64 位十六进制）。本工具**不负责获取密钥**，也不内置任何取密钥的程序 |
| 实时 + 随时查 | 开启后新消息秒级进入工作台和 WorkBuddy；同时可以随时按会话、关键词查历史 |
| 支持范围 | 微信 4.x 电脑版，要常驻登录在这台电脑上。Windows 已验证；Mac 版为**实验性**（见第 9 节） |

以后要开启或换账号：重新双击安装，在第 4 步回答 `y`。

提醒规则（哪些消息算急事、要不要推到手机）在 `backend\wechat_hooks.json`。安装生成的默认规则只进关注队列、生成待确认草稿，**不往外推送**；要推到老板手机，按文件里的说明加一个企业微信群机器人地址。也可以直接对 WorkBuddy 说「矿区群出现塌方、受伤就提醒我」，它会先试跑给你看再保存。

## 5. 日常

| 事情 | 怎么做 |
|---|---|
| 打开工作台 | 双击桌面「老板工作台」，或浏览器打开 `http://127.0.0.1:8000/` |
| 开机 | 自动在后台启动（无窗口），不用管 |
| 管理员密码 | 在 `backend\.env` 的 `ADMIN_PASSWORD`。本机打开工作台会自动登录，一般用不到 |
| 数据在哪 | `backend\boss_workbench.db`（数据库）、`backend\.env`（密钥）、`backend\wechat_hooks.json`（微信规则）。备份这三个文件即可 |
| 日志 | `backend\logs\backend.log` |
| 升级 | 用新版本文件覆盖项目文件夹（保留上面三个文件），再双击安装 |
| 卸载 | 双击 `卸载老板工作台.bat`。默认保留数据，问到"删除数据？"时回答 `y` 才会删 |

工作台只监听 `127.0.0.1`，局域网里其他电脑访问不到。

## 6. 安装程序改了哪些地方

| 位置 | 内容 |
|---|---|
| 项目 `backend\` | `.venv`（Python 环境）、`.env`、数据库、`wechat_hooks.json`、`logs\` |
| 项目 `runtime\node\` | 从 WorkBuddy 复制的 node.exe（只在用 WorkBuddy 自带 Node 时） |
| 桌面、开机启动文件夹 | 「老板工作台」图标、「老板工作台（后台服务）」快捷方式 |
| WorkBuddy `mcp.json` | 只加 / 更新 `boss-workbench` 一项，其他连接器不动；改之前备份为 `mcp.json.bak-boss-时间` |
| WorkBuddy `skills\` | 5 个技能（非董事长模板 4 个）。已有同名技能会先改名备份，不覆盖 |
| WorkBuddy `plugins\marketplaces\my-experts\` | 专家「董事长办公室」及其登记 |

卸载会把上面 WorkBuddy 里的内容一并移除（`mcp.json` 只删 `boss-workbench` 一项）。

## 7. 常见问题

| 现象 | 处理 |
|---|---|
| 端口 8000 被占用 | 换端口：在项目文件夹打开 PowerShell，运行 `.\安装老板工作台.bat -Port 8010` |
| pip / npm 下载很慢 | `.\安装老板工作台.bat -PipIndexUrl https://pypi.tuna.tsinghua.edu.cn/simple -NpmRegistry https://registry.npmmirror.com` |
| WorkBuddy 里看不到 boss-workbench | 完全退出 WorkBuddy 再打开；还没有就重新双击安装，看第 6 步的输出 |
| 连接器报"后端是否已启动" | 双击桌面「老板工作台」图标会顺带启动后台服务 |
| 工作台打不开 | 看 `backend\logs\backend.log` 最后几行 |
| 微信读取没反应 | 确认电脑版微信已登录；密钥是否正确；在 WorkBuddy 里问「微信读取状态怎么样？」 |

## 8. 高级参数

`安装老板工作台.bat` 的参数会原样传给 `installer\install.ps1`：

| 参数 | 作用 |
|---|---|
| `-Preset chairman\|default\|retail` | 行业模板，不问 |
| `-Port 8010` | 端口（默认 8000） |
| `-Python C:\...\python.exe` | 指定 Python |
| `-WeChatDbStorage <目录>` | 直接指定微信 `db_storage` 目录（视为已获本人同意；随后会提示输入密钥） |
| `-PipIndexUrl` / `-NpmRegistry` | 下载镜像 |
| `-NoWorkBuddy` | 不接入 WorkBuddy |
| `-NoAutostart` / `-NoDesktopShortcut` | 不建开机自启 / 桌面图标 |
| `-NoStart` / `-NoBrowser` | 装完不启动 / 不自动打开浏览器 |
| `-Yes` | 全部用默认值、不提问（**不会**开启微信读取） |

测试安装流程时可以设环境变量 `WORKBUDDY_CONFIG_DIR` 指向一个假的 WorkBuddy 目录，不碰真实配置。

## 9. Mac 版

流程和 Windows 一样（8 步、提问、默认值都相同），入口换成 `.command` 文件。

### 装之前

| 准备 | 说明 |
|---|---|
| 文件夹位置 | 放在**个人文件夹**下，例如 `~/老板工作台`（访达 → 前往 → 个人）。**不要**放在桌面、文稿、下载、iCloud 云盘或外接盘：这些位置受 macOS 隐私保护，登录后自动启动时会被拦住。放错了安装程序会提醒 |
| Python 3.10～3.13 | 有 Homebrew 时安装程序会提示用 `brew install python@3.12` 自动装；没有就到 [python.org](https://www.python.org/downloads/macos/) 下载 3.12 的 macOS 安装包。系统自带的 `/usr/bin/python3`（3.9）不能用，安装程序会自动跳过它 |
| Node.js 18+ | 通常不用管：用 WorkBuddy 自带的 Node（复制一份到 `runtime/node/`）；也认 Homebrew / nvm / nodejs.org 装的 |
| WorkBuddy | 同 Windows。WorkBuddy 目录默认是 `~/.workbuddy` |

### 安装

1. 在访达里双击 **`安装老板工作台.command`**，会打开「终端」窗口按步骤进行。
2. 第一次双击如果提示"无法验证开发者"或"已损坏"：**右键（或按住 Control 点按）→ 打开 → 打开**；或到「系统设置 → 隐私与安全性」最下面点「仍要打开」。安装程序不会替你关掉这项保护。
3. 双击没反应、提示"没有权限"（文件从 Windows 拷过来时会丢掉可执行标记）：打开「终端」，输入 `bash `（bash 后面有个空格），把 `安装老板工作台.command` 拖进终端窗口，回车。
4. 装完浏览器自动打开工作台，桌面多一个「老板工作台」（可以拖到程序坞）。

### 和 Windows 的不同

| 项目 | Mac 上 |
|---|---|
| 登录后自动启动 | launchd 用户服务 `~/Library/LaunchAgents/com.boss-station.workbench.plist`（不需要管理员，无窗口）。`--no-autostart` 时仍写这个文件，只是不随登录启动 |
| 桌面图标 | `~/Desktop/老板工作台.app`：服务没启动就经 launchd 启动，就绪后打开网页 |
| 日志 | `backend/logs/backend.log`；服务启动不了时再看 `backend/logs/launchd.log` |
| 微信只读读取 | **实验性**：Mac 版微信 4.x 的数据在 `~/Library/Containers/com.tencent.xinWeChat/Data/Documents/xwechat_files/<wxid>/db_storage`，格式应与 Windows 4.x 相同，但还没在真机上验证。同样需要本人同意、本人提供密钥 |
| 完全磁盘访问权限 | 微信数据在其他 App 的沙盒里，后台服务读它可能要在「系统设置 → 隐私与安全性 → 完全磁盘访问权限」里添加后台服务用的 Python（安装程序会打印具体路径并可帮你打开设置页）。**代价**：这个权限给的是整个 Python 程序，用它运行的其他脚本也能读全盘；不开微信读取就不需要 |

### 参数

在终端里运行 `bash 安装老板工作台.command --参数`（或 `bash installer/install.sh --参数`）：

| 参数 | 作用 |
|---|---|
| `--preset chairman\|default\|retail` | 行业模板，不问 |
| `--port 8010` | 端口（默认 8000） |
| `--python /path/to/python3.12` | 指定 Python |
| `--wechat-db <目录>` | 直接指定微信 `db_storage` 目录（视为已获本人同意；随后提示输入密钥） |
| `--pip-index-url` / `--npm-registry` | 下载镜像 |
| `--no-workbuddy` | 不接入 WorkBuddy |
| `--no-autostart` / `--no-desktop` | 登录不自启 / 不放桌面图标 |
| `--no-start` / `--no-browser` | 装完不启动 / 不自动打开浏览器 |
| `--yes` | 全部用默认值、不提问（**不会**开启微信读取） |

Windows 版的写法（`-Port 8010`、`-NoAutostart`、`-Yes`）也认。

### 卸载

双击 **`卸载老板工作台.command`**：停止服务，删除 LaunchAgent 和桌面图标（只删本安装生成的），从 WorkBuddy 移除连接器 / 技能 / 专家；默认保留数据，问到"删除数据？"回答 `y` 才删。参数：`--yes`（不提问、保留数据）、`--purge-data`（连数据一起删）。

### 没有 Mac 怎么验证

仓库里的 GitHub Actions 工作流 `.github/workflows/macos-install.yml` 会在 macOS 上真实跑一遍：安装 → 检查服务 / launchd / 桌面图标 / WorkBuddy 接入 → 重复安装 → MCP 自测 → 全量测试 → 卸载（WorkBuddy 用临时目录代替）。`backend/test_install.py` 也会在 Windows 上用 Git Bash 检查脚本语法、生成的 plist 和卸载逻辑。
