#!/bin/bash
# 老板工作台 一键安装（macOS，不需要管理员权限）。
#
# 在「访达」里双击项目根目录的「安装老板工作台.command」即可，它会调用本脚本。做的事：
#   1. 找 Python 3.10-3.13 和 Node.js 18+（没有时可用 Homebrew 装）
#   2. 建 backend/.venv，装后端依赖；装 MCP 连接器依赖
#   3. 生成 backend/.env（随机密钥和管理员密码）、默认微信规则、初始化数据库
#   4. （可选，需本人同意）配置微信只读读取（Mac 版为实验性）
#   5. 接入 WorkBuddy：连接器 boss-workbench、技能、专家「董事长办公室」
#   6. 桌面「老板工作台」、登录后自动在后台启动（launchd），启动并打开工作台
# 重复运行是安全的：已有的配置、数据、微信规则都会保留。
#
#   bash installer/install.sh                            # 交互安装
#   bash installer/install.sh --preset chairman --yes    # 全部用默认值，不提问（不会开启微信读取）
#   bash installer/install.sh --help                     # 全部参数
#
# 只用 macOS 自带的 bash 3.2 语法（不用关联数组、mapfile、${x,,} 等）。

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$SCRIPT_DIR/.." && pwd)"
BACKEND="$REPO/backend"
MCP_DIR="$REPO/mcp-server"
HELPER="$SCRIPT_DIR/setup_helper.py"
SERVE_PY="$BACKEND/serve.py"
VENV_DIR="$BACKEND/.venv"
VENV_PY="$VENV_DIR/bin/python"
APP_NAME="老板工作台"
LABEL="${BOSS_LAUNCHD_LABEL:-com.boss-station.workbench}"  # 测试时可换成别的名字，避免动到真正装好的服务
LAUNCHER_ID="com.boss-station.launcher"
AGENT_PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
DESKTOP_APP="$HOME/Desktop/$APP_NAME.app"
ICON_SRC="$REPO/workbuddy/experts/chairman-office/avatars/team.png"
WB_HOME="${WORKBUDDY_CONFIG_DIR:-$HOME/.workbuddy}"
TOTAL_STEPS=8

export PYTHONUTF8=1
export PYTHONIOENCODING=utf-8

PRESET=""
PORT=8000
PYTHON_ARG=""
WECHAT_DB_ARG=""
PIP_INDEX=""
NPM_REGISTRY=""
NO_AUTOSTART=0
NO_DESKTOP=0
NO_WORKBUDDY=0
NO_START=0
NO_BROWSER=0
YES=0

if [ -t 1 ]; then
    C_CYAN=$'\033[36m'; C_GREEN=$'\033[32m'; C_YELLOW=$'\033[33m'; C_RED=$'\033[31m'; C_RESET=$'\033[0m'
else
    C_CYAN=""; C_GREEN=""; C_YELLOW=""; C_RED=""; C_RESET=""
fi

# ------------------------------------------------------------------ 输出与交互
step() { echo; echo "${C_CYAN}[$1/$TOTAL_STEPS] $2${C_RESET}"; }
ok() { echo "${C_GREEN}      OK  $1${C_RESET}"; }
note() { echo "${C_YELLOW}      !   $1${C_RESET}"; }
die() {
    echo
    echo "${C_RED}安装没有完成：$1${C_RESET}"
    echo "处理好之后重新双击「安装老板工作台.command」即可，已完成的部分不会重复做。"
    exit 1
}
# confirm "问题" 1|0（默认是 / 否）；返回 0 表示「是」。--yes 时直接用默认值
confirm() {
    local ans suffix
    if [ "$YES" = 1 ]; then [ "$2" = 1 ]; return; fi
    if [ "$2" = 1 ]; then suffix='[Y/n]'; else suffix='[y/N]'; fi
    read -r -p "      $1 $suffix " ans
    ans=$(printf '%s' "$ans" | tr -d '[:space:]' | tr 'A-Z' 'a-z')
    if [ -z "$ans" ]; then [ "$2" = 1 ]; return; fi
    case "$ans" in y*) return 0 ;; *) return 1 ;; esac
}
run_checked() {  # run_checked "做什么" 命令 参数...
    local what="$1"; shift
    "$@"
    local code=$?
    [ $code -eq 0 ] || die "$what 失败（退出码 ${code}），上面有具体原因"
}

usage() {
    cat <<'EOF'
用法：bash installer/install.sh [参数]

  --preset chairman|default|retail   行业模板（不问）
  --port 8010                        端口（默认 8000）
  --python /path/to/python3.12       指定 Python（3.10-3.13）
  --wechat-db <目录>                 直接指定微信 db_storage 目录（视为已获本人同意；随后提示输入密钥）
  --pip-index-url <地址>             pip 镜像
  --npm-registry <地址>              npm 镜像
  --no-workbuddy                     不接入 WorkBuddy
  --no-autostart                     登录后不自动启动（桌面图标仍可随时启动）
  --no-desktop                       不在桌面放「老板工作台」
  --no-start / --no-browser          装完不启动 / 不自动打开浏览器
  --yes                              全部用默认值、不提问（不会开启微信读取）

也接受 Windows 版的写法，例如 -Port 8010、-NoAutostart、-Yes。
EOF
}

# 参数名不分大小写、不分有没有短横线：--no-autostart / -NoAutostart 都行；值可用空格或 = 隔开
parse_args() {
    local raw key val has_val
    while [ $# -gt 0 ]; do
        raw="$1"; shift
        has_val=0; val=""
        case "$raw" in
            *=*) val="${raw#*=}"; raw="${raw%%=*}"; has_val=1 ;;
        esac
        key=$(printf '%s' "$raw" | sed 's/^-*//' | tr 'A-Z' 'a-z' | tr -d '_-')
        case "$key" in
            preset|port|python|wechatdb|wechatdbstorage|pipindexurl|npmregistry)
                if [ $has_val = 0 ]; then
                    [ $# -gt 0 ] || { echo "参数 $raw 需要一个值" >&2; return 2; }
                    val="$1"; shift
                fi
                case "$key" in
                    preset) PRESET="$val" ;;
                    port) PORT="$val" ;;
                    python) PYTHON_ARG="$val" ;;
                    wechatdb|wechatdbstorage) WECHAT_DB_ARG="$val" ;;
                    pipindexurl) PIP_INDEX="$val" ;;
                    npmregistry) NPM_REGISTRY="$val" ;;
                esac
                ;;
            noautostart) NO_AUTOSTART=1 ;;
            nodesktop|nodesktopshortcut) NO_DESKTOP=1 ;;
            noworkbuddy) NO_WORKBUDDY=1 ;;
            nostart) NO_START=1 ;;
            nobrowser) NO_BROWSER=1 ;;
            yes|y) YES=1 ;;
            help|h) usage; exit 0 ;;
            *) echo "不认识的参数：${raw}（--help 看全部参数）" >&2; return 2 ;;
        esac
    done
    case "$PRESET" in ''|chairman|default|retail) ;; *) echo "--preset 只能是 chairman / default / retail" >&2; return 2 ;; esac
    case "$PORT" in ''|*[!0-9]*) echo "--port 必须是数字" >&2; return 2 ;; esac
    if [ "$PORT" -lt 1024 ] || [ "$PORT" -gt 65535 ]; then echo "--port 要在 1024-65535 之间" >&2; return 2; fi
    return 0
}

# ------------------------------------------------------------------ Python
# py_check 可执行文件 → 输出「3.12|真实路径」；版本不在 3.10-3.13 返回 1
py_check() {
    local exe="$1" out major rest minor real
    [ -n "$exe" ] || return 1
    # 系统自带的 /usr/bin/python3 没装命令行工具时会弹安装框，而且版本是 3.9，跳过
    if [ "$exe" = /usr/bin/python3 ] && ! xcode-select -p >/dev/null 2>&1; then return 1; fi
    out=$("$exe" -c 'import sys;print("%d|%d|%s"%(sys.version_info[0],sys.version_info[1],sys.executable))' 2>/dev/null) || return 1
    out=$(printf '%s\n' "$out" | tail -n 1 | tr -d '\r')
    major="${out%%|*}"; rest="${out#*|}"; minor="${rest%%|*}"; real="${rest#*|}"
    [ "$major" = 3 ] || return 1
    case "$minor" in 10|11|12|13) ;; *) return 1 ;; esac
    [ -n "$real" ] || real="$exe"
    printf '3.%s|%s\n' "$minor" "$real"
}
find_python() {
    local v c r
    if [ -n "$PYTHON_ARG" ]; then py_check "$PYTHON_ARG"; return; fi
    for v in 3.12 3.13 3.11 3.10; do
        for c in "$(command -v "python$v" 2>/dev/null)" "/opt/homebrew/bin/python$v" "/usr/local/bin/python$v" \
                 "/Library/Frameworks/Python.framework/Versions/$v/bin/python$v"; do
            [ -n "$c" ] && [ -x "$c" ] || continue
            if r=$(py_check "$c"); then echo "$r"; return 0; fi
        done
    done
    c=$(command -v python3 2>/dev/null)
    if [ -n "$c" ] && r=$(py_check "$c"); then echo "$r"; return 0; fi
    return 1
}

# ------------------------------------------------------------------ Node.js
node_version() {  # 输出 18.20.4 这样的版本号
    local out
    out=$("$1" --version 2>/dev/null) || return 1
    out=$(printf '%s\n' "$out" | tail -n 1 | tr -d '\r')
    out="${out#v}"
    case "$out" in [0-9]*) echo "$out" ;; *) return 1 ;; esac
}
ver_key() { echo "$1" | awk -F. '{printf "%05d%05d%05d", $1, $2, $3}'; }
# find_node：设置 NODE_SRC NODE_VERSION NPM_EXE NODE_BUNDLED
find_node() {
    local c v d best="" best_v="" best_npm=""
    NODE_SRC=""; NODE_VERSION=""; NPM_EXE=""; NODE_BUNDLED=0
    # 1) 系统里的 Node（不在 WorkBuddy 目录里的）
    for c in "$(command -v node 2>/dev/null)" /opt/homebrew/bin/node /usr/local/bin/node; do
        [ -n "$c" ] && [ -x "$c" ] || continue
        case "$c" in "$WB_HOME"/*|*/.workbuddy/*) continue ;; esac
        v=$(node_version "$c") || continue
        [ "${v%%.*}" -ge 18 ] 2>/dev/null || continue
        NODE_SRC="$c"; NODE_VERSION="$v"
        if [ -x "$(dirname "$c")/npm" ]; then NPM_EXE="$(dirname "$c")/npm"; else NPM_EXE="$(command -v npm 2>/dev/null)"; fi
        return 0
    done
    # 2) nvm 装的 Node：取最新
    for d in "$HOME"/.nvm/versions/node/*/bin; do
        c="$d/node"
        [ -x "$c" ] || continue
        v=$(node_version "$c") || continue
        [ "${v%%.*}" -ge 18 ] 2>/dev/null || continue
        if [ -z "$best" ] || [ "$(ver_key "$v")" \> "$(ver_key "$best_v")" ]; then best="$c"; best_v="$v"; best_npm="$d/npm"; fi
    done
    if [ -n "$best" ]; then
        NODE_SRC="$best"; NODE_VERSION="$best_v"; [ -x "$best_npm" ] && NPM_EXE="$best_npm"
        return 0
    fi
    # 3) WorkBuddy 自带的 Node：取最新
    for d in "$WB_HOME"/binaries/node/versions/*; do
        for c in "$d/bin/node" "$d/node"; do
            [ -x "$c" ] || continue
            v=$(node_version "$c") || continue
            [ "${v%%.*}" -ge 18 ] 2>/dev/null || continue
            if [ -z "$best" ] || [ "$(ver_key "$v")" \> "$(ver_key "$best_v")" ]; then best="$c"; best_v="$v"; best_npm="$(dirname "$c")/npm"; fi
        done
    done
    if [ -n "$best" ]; then
        NODE_SRC="$best"; NODE_VERSION="$best_v"; NODE_BUNDLED=1; [ -x "$best_npm" ] && NPM_EXE="$best_npm"
        return 0
    fi
    return 1
}

# ------------------------------------------------------------------ 后端进程
is_ours_running() {
    curl -s --noproxy '*' --max-time 2 "http://127.0.0.1:$1/health" 2>/dev/null | grep -q '"status" *: *"ok"'
}
port_busy() {
    "$VENV_PY" -c 'import socket,sys
s=socket.socket(); s.settimeout(0.5)
sys.exit(0 if s.connect_ex(("127.0.0.1", int(sys.argv[1]))) == 0 else 1)' "$1" 2>/dev/null
}
wait_healthy() {  # wait_healthy 端口 秒数
    local i=0
    while [ $i -lt "$2" ]; do
        is_ours_running "$1" && return 0
        sleep 1; i=$((i + 1))
    done
    return 1
}
stop_backend() {  # 停掉旧的后台服务；停了返回 0
    local stopped=1 uid pid comm i pidfile="$BACKEND/logs/backend.pid"
    uid=$(id -u)
    if launchctl print "gui/$uid/$LABEL" >/dev/null 2>&1; then
        launchctl bootout "gui/$uid/$LABEL" >/dev/null 2>&1 || launchctl unload "$AGENT_PLIST" >/dev/null 2>&1
        stopped=0
    fi
    if [ -f "$pidfile" ]; then
        pid=$(tr -cd '0-9' < "$pidfile")
        if [ -n "$pid" ]; then
            comm=$(ps -p "$pid" -o comm= 2>/dev/null)
            case "$comm" in
                *[Pp]ython*)  # 只停 Python 进程，防止进程号被别的程序复用时误杀
                    kill "$pid" 2>/dev/null
                    i=0
                    while kill -0 "$pid" 2>/dev/null && [ $i -lt 10 ]; do sleep 1; i=$((i + 1)); done
                    kill -0 "$pid" 2>/dev/null && kill -9 "$pid" 2>/dev/null
                    stopped=0
                    ;;
            esac
        fi
        rm -f "$pidfile"
    fi
    return $stopped
}

# ------------------------------------------------------------------ launchd 与桌面图标
xml_escape() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }

# write_launch_agent 1|0：1 = 登录后自动启动；0 = 只在点桌面图标时启动
write_launch_agent() {
    local run_at_load='<false/>'
    [ "$1" = 1 ] && run_at_load='<true/>'
    mkdir -p "$(dirname "$AGENT_PLIST")" "$BACKEND/logs" || return 1
    cat > "$AGENT_PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>$LABEL</string>
    <key>ProgramArguments</key>
    <array>
        <string>$(xml_escape "$VENV_PY")</string>
        <string>$(xml_escape "$SERVE_PY")</string>
    </array>
    <key>WorkingDirectory</key>
    <string>$(xml_escape "$BACKEND")</string>
    <key>RunAtLoad</key>
    $run_at_load
    <key>ProcessType</key>
    <string>Background</string>
    <key>EnvironmentVariables</key>
    <dict>
        <key>PYTHONUTF8</key>
        <string>1</string>
        <key>PYTHONIOENCODING</key>
        <string>utf-8</string>
    </dict>
    <key>StandardOutPath</key>
    <string>$(xml_escape "$BACKEND/logs/launchd.log")</string>
    <key>StandardErrorPath</key>
    <string>$(xml_escape "$BACKEND/logs/launchd.log")</string>
</dict>
</plist>
EOF
}

is_our_app() { grep -q "$LAUNCHER_ID" "$1/Contents/Info.plist" 2>/dev/null; }

make_icon() {  # make_icon xxx.app：用 sips + iconutil 从头像生成图标；没有这两个工具就不要图标
    local tmp set s
    command -v sips >/dev/null 2>&1 && command -v iconutil >/dev/null 2>&1 && [ -f "$ICON_SRC" ] || return 0
    tmp=$(mktemp -d) || return 0
    set="$tmp/AppIcon.iconset"
    mkdir -p "$set"
    for s in 16 32 128 256 512; do
        sips -z $s $s "$ICON_SRC" --out "$set/icon_${s}x${s}.png" >/dev/null 2>&1
        sips -z $((s * 2)) $((s * 2)) "$ICON_SRC" --out "$set/icon_${s}x${s}@2x.png" >/dev/null 2>&1
    done
    iconutil -c icns "$set" -o "$1/Contents/Resources/AppIcon.icns" >/dev/null 2>&1
    rm -rf "$tmp"
    return 0
}

# 桌面上的「老板工作台.app」：没启动就经 launchd 启动，等它就绪后打开页面
write_launcher_app() {
    local app="$DESKTOP_APP" launcher
    if [ -d "$app" ] && ! is_our_app "$app"; then
        note "桌面上已有一个别的「$APP_NAME.app」，没有覆盖"
        return 1
    fi
    rm -rf "$app"
    mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" || return 1
    cat > "$app/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleIdentifier</key>
    <string>$LAUNCHER_ID</string>
    <key>CFBundleName</key>
    <string>$APP_NAME</string>
    <key>CFBundleDisplayName</key>
    <string>$APP_NAME</string>
    <key>CFBundleExecutable</key>
    <string>launcher</string>
    <key>CFBundleIconFile</key>
    <string>AppIcon</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>CFBundleShortVersionString</key>
    <string>1.0</string>
    <key>CFBundleVersion</key>
    <string>1</string>
    <key>LSUIElement</key>
    <true/>
</dict>
</plist>
EOF
    launcher="$app/Contents/MacOS/launcher"
    {
        echo '#!/bin/bash'
        echo "# $APP_NAME 启动器（安装程序生成；项目文件夹移动后请重新运行安装）"
        printf "BACKEND='%s'\n" "$BACKEND"
        printf "LABEL='%s'\n" "$LABEL"
        cat <<'EOF'
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
PORT=$(sed -n 's/^[[:space:]]*PORT[[:space:]]*=[[:space:]]*\([0-9][0-9]*\).*/\1/p' "$BACKEND/.env" 2>/dev/null | tail -n 1)
[ -n "$PORT" ] || PORT=8000
URL="http://127.0.0.1:$PORT/"
healthy() { curl -s --noproxy '*' --max-time 2 "${URL}health" 2>/dev/null | grep -q '"status" *: *"ok"'; }
if ! healthy; then
    uid=$(id -u)
    if ! launchctl print "gui/$uid/$LABEL" >/dev/null 2>&1; then
        launchctl bootstrap "gui/$uid" "$PLIST" >/dev/null 2>&1 || launchctl load "$PLIST" >/dev/null 2>&1
    fi
    launchctl kickstart "gui/$uid/$LABEL" >/dev/null 2>&1
    i=0
    while [ $i -lt 60 ] && ! healthy; do sleep 1; i=$((i + 1)); done
fi
if healthy; then
    open "$URL"
else
    osascript -e "display alert \"老板工作台没能启动\" message \"请查看日志：$BACKEND/logs/backend.log\"" >/dev/null 2>&1
fi
EOF
    } > "$launcher" || return 1
    chmod +x "$launcher"
    make_icon "$app"
    touch "$app"
    return 0
}

start_backend() {  # 优先经 launchd 启动（关掉终端窗口也不影响）；launchd 不可用时直接后台运行
    local uid
    uid=$(id -u)
    if [ -f "$AGENT_PLIST" ]; then
        launchctl bootout "gui/$uid/$LABEL" >/dev/null 2>&1
        if launchctl bootstrap "gui/$uid" "$AGENT_PLIST" >/dev/null 2>&1 || launchctl load "$AGENT_PLIST" >/dev/null 2>&1; then
            launchctl kickstart "gui/$uid/$LABEL" >/dev/null 2>&1
            wait_healthy "$PORT" 60 && return 0
            note "经 launchd 启动没成功（日志 backend/logs/launchd.log），改为直接在后台启动"
        fi
    fi
    (cd "$BACKEND" && nohup "$VENV_PY" "$SERVE_PY" >/dev/null 2>&1 &)
    wait_healthy "$PORT" 60
}

# ------------------------------------------------------------------ 微信（Mac 版实验性）
python_for_privacy() {  # 后台服务实际运行的 Python 程序（「完全磁盘访问权限」要授权给它）
    local p
    p=$("$VENV_PY" -c 'import os,subprocess
print(subprocess.check_output(["ps","-p",str(os.getpid()),"-o","comm="],text=True).strip())' 2>/dev/null)
    case "$p" in */Python.app/*) p="${p%%/Python.app/*}/Python.app" ;; esac
    echo "$p"
}

# ================================================================== 主流程
main() {
    parse_args "$@" || exit 2

    echo
    echo "${C_CYAN}  ==============================================${C_RESET}"
    echo "${C_CYAN}    $APP_NAME  一键安装（Mac）${C_RESET}"
    echo "${C_CYAN}    数据只存在这台电脑；对外消息一律先起草、经本人确认${C_RESET}"
    echo "${C_CYAN}  ==============================================${C_RESET}"
    echo "  安装位置：$REPO"

    [ "$(uname -s)" = Darwin ] || die "这是 Mac 版安装程序。Windows 请双击「安装老板工作台.bat」"
    case "$REPO" in
        *\'*|*\"*|*\\*|*\$*|*\`*) die "项目路径里有特殊字符（引号、反斜杠、\$ 等），请把文件夹放到普通路径下，例如 ~/老板工作台" ;;
    esac
    case "$REPO/" in
        "$HOME/Desktop/"*|"$HOME/Documents/"*|"$HOME/Downloads/"*|"$HOME/Library/Mobile Documents/"*|"$HOME/Library/CloudStorage/"*|/Volumes/*)
            note "项目放在「桌面 / 文稿 / 下载 / iCloud / 外接盘」里：登录后自动启动时可能被 macOS 隐私保护拦住"
            note "建议在「访达」里把整个文件夹拖到个人文件夹（🏠）下，例如 ~/老板工作台，再双击安装"
            [ "$YES" = 1 ] && die "请先把项目文件夹移到个人文件夹下"
            confirm "仍然装在这里？" 0 || die "请先把项目文件夹移到个人文件夹下"
            ;;
    esac

    # ---------------- 1. 模板
    step 1 '选择行业模板'
    if [ -z "$PRESET" ]; then
        local existing=""
        [ -f "$BACKEND/.env" ] && existing=$(sed -n 's/^[[:space:]]*WECHAT_TENANT[[:space:]]*=[[:space:]]*\([A-Za-z]*\).*/\1/p' "$BACKEND/.env" | head -n 1)
        case "$existing" in
            chairman|default|retail) PRESET="$existing"; ok "沿用上次安装的模板：$PRESET" ;;
            *)
                if [ "$YES" = 1 ]; then
                    PRESET=chairman
                else
                    echo '      1. 董事长 / 多业态集团（地产 + 矿山 + 商会，含「董事长办公室」专家团）[默认]'
                    echo '      2. 通用企业（按大区看经营）'
                    echo '      3. 零售连锁（按门店群看经营）'
                    local ans=""
                    read -r -p '      输入序号后回车 ' ans
                    case "$(printf '%s' "$ans" | tr -d '[:space:]')" in 2) PRESET=default ;; 3) PRESET=retail ;; *) PRESET=chairman ;; esac
                fi
                ;;
        esac
    fi
    ok "模板：$PRESET    端口：$PORT"

    # ---------------- 2. Python / Node
    step 2 '检查运行环境（Python、Node.js）'
    local py_info py_exe py_ver
    py_info=$(find_python)
    if [ -z "$py_info" ] && [ -z "$PYTHON_ARG" ] && command -v brew >/dev/null 2>&1; then
        note '没找到 Python 3.10-3.13'
        if confirm '现在用 Homebrew 安装 Python 3.12（需要联网）？' 1; then
            brew install python@3.12
            py_info=$(find_python)
        fi
    fi
    if [ -z "$py_info" ]; then
        [ -n "$PYTHON_ARG" ] && die "指定的 Python 不可用或版本不在 3.10-3.13：$PYTHON_ARG"
        [ "$YES" = 1 ] || open "https://www.python.org/downloads/macos/" >/dev/null 2>&1
        die '需要 Python 3.10-3.13：到 https://www.python.org/downloads/macos/ 下载 3.12 的 macOS 安装包，装好后重新双击安装'
    fi
    py_ver="${py_info%%|*}"; py_exe="${py_info#*|}"
    ok "Python ${py_ver}：$py_exe"

    find_node
    if [ -z "$NODE_SRC" ] && command -v brew >/dev/null 2>&1; then
        note '没找到 Node.js 18+（WorkBuddy 自带的也没找到）'
        if confirm '现在用 Homebrew 安装 Node.js（需要联网）？' 1; then
            brew install node
            find_node
        fi
    fi
    if [ -z "$NODE_SRC" ]; then
        [ "$YES" = 1 ] || open "https://nodejs.org/zh-cn/download" >/dev/null 2>&1
        die '需要 Node.js 18 以上：装好 WorkBuddy（自带 Node），或到 https://nodejs.org 下载 LTS 版 macOS 安装包'
    fi
    NODE_EXE="$NODE_SRC"
    if [ "$NODE_BUNDLED" = 1 ]; then
        # WorkBuddy 升级时可能删掉旧版本目录；复制一份到项目里，连接器不受影响
        mkdir -p "$REPO/runtime/node/bin" || die "无法创建 $REPO/runtime/node"
        NODE_EXE="$REPO/runtime/node/bin/node"
        if [ "$(node_version "$NODE_EXE" 2>/dev/null)" != "$NODE_VERSION" ] || ! cmp -s "$NODE_SRC" "$NODE_EXE"; then
            cp -f "$NODE_SRC" "$NODE_EXE" && chmod +x "$NODE_EXE" || die "复制 WorkBuddy 自带的 Node 失败"
        fi
        ok "Node.js ${NODE_VERSION}（WorkBuddy 自带，已复制到 runtime/node）"
    else
        ok "Node.js ${NODE_VERSION}：$NODE_EXE"
    fi

    # 重新安装时先停掉旧的后台服务（否则跑的还是旧代码）
    stop_backend && ok '已停止正在运行的旧版后台服务'

    # ---------------- 3. 依赖
    step 3 '安装依赖（第一次需要几分钟，需要联网）'
    if [ -x "$VENV_PY" ] && ! "$VENV_PY" -c 'import sys' >/dev/null 2>&1; then
        note 'Python 环境已损坏（多半是 Python 升级或删除了），重新创建'
        rm -rf "$VENV_DIR"
    fi
    if [ ! -x "$VENV_PY" ]; then
        run_checked '创建 Python 虚拟环境' "$py_exe" -m venv "$VENV_DIR"
    fi
    if [ -n "$PIP_INDEX" ]; then
        run_checked '安装后端依赖（pip）' "$VENV_PY" -m pip install --disable-pip-version-check -r "$BACKEND/requirements.txt" -i "$PIP_INDEX"
    else
        run_checked '安装后端依赖（pip）' "$VENV_PY" -m pip install --disable-pip-version-check -r "$BACKEND/requirements.txt"
    fi
    ok '后端依赖已就绪（backend/.venv）'

    if [ ! -d "$MCP_DIR/node_modules/@modelcontextprotocol/sdk" ]; then
        [ -n "$NPM_EXE" ] || die '缺少 npm，无法安装连接器依赖：请安装 Node.js LTS（自带 npm）后重试'
        local npm_code
        if [ -n "$NPM_REGISTRY" ]; then
            (cd "$MCP_DIR" && PATH="$(dirname "$NODE_SRC"):$PATH" "$NPM_EXE" install --omit=dev --no-audit --no-fund "--registry=$NPM_REGISTRY")
        else
            (cd "$MCP_DIR" && PATH="$(dirname "$NODE_SRC"):$PATH" "$NPM_EXE" install --omit=dev --no-audit --no-fund)
        fi
        npm_code=$?
        [ $npm_code -eq 0 ] || die "安装连接器依赖（npm）失败（退出码 ${npm_code}）"
    fi
    ok '连接器依赖已就绪（mcp-server/node_modules）'

    # ---------------- 4. 微信只读读取（可选）
    step 4 '微信只读读取（可选，Mac 版为实验性）'
    local wechat_db="$WECHAT_DB_ARG" wechat_key="" line ans idx
    local -a found
    if [ -n "$wechat_db" ]; then
        if [ "$YES" != 1 ]; then
            read -rs -p '      微信数据库密钥（64 位十六进制，输入时不显示；已解密的目录直接回车）: ' wechat_key; echo
        elif [ -n "${WECHAT_DB_KEY:-}" ]; then
            wechat_key="$WECHAT_DB_KEY"
        fi
    elif [ "$YES" != 1 ]; then
        echo '      在本机读取微信电脑版的聊天记录，用于晨报、急事提醒和查找：'
        echo '      只读，不会用这个微信发任何消息；数据不出这台电脑；隐私遮罩默认开启。'
        echo '      必须是微信账号本人知情并同意。还需要本人提供数据库密钥（本工具不负责获取密钥）。'
        echo '      Mac 版微信 4.x 的读取还没有在真机上验证过，属于实验性功能。'
        if confirm '微信账号本人已同意，现在开启吗？' 0; then
            found=()
            while IFS= read -r line; do
                [ -n "$line" ] && found+=("$line")
            done < <("$VENV_PY" "$HELPER" detect-wechat 2>/dev/null)
            if [ ${#found[@]} -eq 1 ]; then
                echo "      找到微信数据目录：${found[0]}"
                confirm '用这个目录？' 1 && wechat_db="${found[0]}"
            elif [ ${#found[@]} -gt 1 ]; then
                idx=0
                while [ $idx -lt ${#found[@]} ]; do echo "      $((idx + 1)). ${found[$idx]}"; idx=$((idx + 1)); done
                read -r -p '      输入要读取的账号序号（直接回车跳过） ' ans
                case "$ans" in
                    ''|*[!0-9]*) ;;
                    *) if [ "$ans" -ge 1 ] && [ "$ans" -le ${#found[@]} ]; then wechat_db="${found[$((ans - 1))]}"; fi ;;
                esac
            else
                note '没自动找到微信数据目录（Mac 版微信 4.x 默认在 ~/Library/Containers/com.tencent.xinWeChat/Data/Documents/xwechat_files/wxid_xxx/db_storage）'
                read -r -p '      粘贴 db_storage 目录路径（直接回车跳过） ' ans
                ans=$(printf '%s' "$ans" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e "s/^['\"]//" -e "s/['\"]\$//")
                case "$ans" in "~/"*) ans="$HOME/${ans#\~/}" ;; esac
                wechat_db="$ans"
            fi
            if [ -n "$wechat_db" ]; then
                read -rs -p '      微信数据库密钥（64 位十六进制，输入时不显示；直接回车 = 以后再配）: ' wechat_key; echo
                if [ -z "$wechat_key" ]; then
                    # 加密目录没有密钥读不了，干脆先不写，免得每次启动报错
                    wechat_db=""
                    note '没有密钥，先不开启。拿到密钥后重新运行安装即可'
                fi
            fi
        fi
    fi
    if [ -n "$wechat_key" ]; then
        wechat_key=$(printf '%s' "$wechat_key" | tr -d '[:space:]')
        if ! printf '%s' "$wechat_key" | grep -Eq '^[0-9a-fA-F]{64}$'; then
            note '密钥格式不对（应为 64 位十六进制），已忽略，微信读取先不开启'
            wechat_key=""
            [ -n "$WECHAT_DB_ARG" ] || wechat_db=""
        fi
    fi
    if [ -n "$wechat_db" ]; then
        ok "微信只读读取：$wechat_db"
        local priv_py
        priv_py=$(python_for_privacy)
        note '微信数据在 macOS 的受保护目录里，后台服务读它可能需要「完全磁盘访问权限」：'
        note "  系统设置 → 隐私与安全性 → 完全磁盘访问权限 → 点 + → 按 ⌘⇧G 粘贴：${priv_py:-（后台服务用的 Python）}"
        note '  注意：这个权限给的是这个 Python 程序，用它运行的其他程序也能读全盘，请知悉'
        if [ "$YES" != 1 ] && confirm '现在打开这个设置页？' 1; then
            open 'x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles' >/dev/null 2>&1
        fi
    else
        ok '微信只读读取：本次不改动（以后重新运行安装即可开启）'
    fi

    # ---------------- 5. 配置与数据
    step 5 '生成本机配置、初始化数据'
    local -a env_args
    env_args=("$HELPER" env --preset "$PRESET" --port "$PORT")
    [ -n "$wechat_db" ] && env_args+=(--wechat-db "$wechat_db")
    local env_code
    if [ -n "$wechat_key" ]; then
        # 密钥经标准输入传给 Python，不出现在命令行（ps 看不到）
        printf '%s\n' "$wechat_key" | "$VENV_PY" "${env_args[@]}" --wechat-key-stdin
        env_code=$?
        wechat_key=""
    else
        "$VENV_PY" "${env_args[@]}"
        env_code=$?
    fi
    [ $env_code -eq 0 ] || die '生成 backend/.env 失败'
    run_checked '生成默认微信规则' "$VENV_PY" "$HELPER" hooks
    run_checked '初始化数据库' "$VENV_PY" "$HELPER" seed --preset "$PRESET" --node "$NODE_EXE"

    # ---------------- 6. WorkBuddy
    step 6 '接入 WorkBuddy（连接器、技能、专家）'
    local wb_done=0
    if [ "$NO_WORKBUDDY" = 1 ]; then
        note '按参数跳过'
    else
        run_checked '接入 WorkBuddy' "$VENV_PY" "$HELPER" workbuddy --preset "$PRESET" --port "$PORT" --node "$NODE_EXE"
        [ -d "$WB_HOME" ] && wb_done=1
    fi

    # ---------------- 7. 桌面图标与登录自启
    step 7 '桌面图标与登录后自动启动'
    [ -x "$VENV_PY" ] || die "找不到 $VENV_PY"
    if [ "$NO_AUTOSTART" = 1 ]; then
        write_launch_agent 0 || die "写入 $AGENT_PLIST 失败"
        note '按参数跳过登录自启（点桌面图标时再启动）'
    else
        write_launch_agent 1 || die "写入 $AGENT_PLIST 失败"
        ok '登录后自动在后台启动（launchd，无窗口）'
    fi
    local desktop_done=0
    if [ "$NO_DESKTOP" = 1 ]; then
        note '按参数跳过桌面图标'
    elif write_launcher_app; then
        desktop_done=1
        ok "桌面图标：${APP_NAME}（可以拖到程序坞）"
    else
        note "桌面图标没建好（终端没有访问「桌面」的权限时会这样），可以直接用浏览器打开工作台地址"
    fi

    # ---------------- 8. 启动
    step 8 '启动工作台'
    local url="http://127.0.0.1:$PORT/"
    if [ "$NO_START" = 1 ]; then
        note '按参数跳过启动'
    else
        if is_ours_running "$PORT"; then
            note "端口 $PORT 上已经有一个工作台在运行（不是本安装启动的），继续使用它；建议重启电脑后用新版本"
        elif port_busy "$PORT"; then
            die "端口 $PORT 被别的程序占用：换个端口重新安装，例如 bash installer/install.sh --port 8010"
        else
            start_backend || die "后台服务 60 秒内没有启动成功，日志见 $BACKEND/logs/backend.log 和 launchd.log"
        fi
        ok "工作台已运行：$url"
        [ "$NO_BROWSER" = 1 ] || open "$url" >/dev/null 2>&1
    fi

    # ================================================================== 小结
    echo
    echo "${C_GREEN}  ==============================================${C_RESET}"
    echo "${C_GREEN}    安装完成${C_RESET}"
    echo "${C_GREEN}  ==============================================${C_RESET}"
    if [ $desktop_done = 1 ]; then echo "  工作台地址：${url}（桌面图标「${APP_NAME}」）"; else echo "  工作台地址：$url"; fi
    echo '  管理员账号：admin，密码在 backend/.env 的 ADMIN_PASSWORD（本机打开会自动登录，一般用不到）'
    if [ $wb_done = 1 ]; then
        echo
        echo "${C_CYAN}  接下来在 WorkBuddy 里做三件事：${C_RESET}"
        echo '    1. 完全退出（⌘Q）并重新打开 WorkBuddy，在 MCP / 连接器 里找到 boss-workbench，点「信任」'
        if [ "$PRESET" = chairman ]; then
            echo '    2. 在「专家」里找到「董事长办公室」；如果没看到，对 WorkBuddy 说：'
            echo "       用专家管理技能注册这个专家：$WB_HOME/plugins/marketplaces/my-experts/plugins/chairman-office"
        else
            echo '    2. 对 WorkBuddy 说「今天有什么需要我拍板的？」试试'
        fi
        echo '    3. 按 workbuddy/README.md 建项目、建晨报定时任务（复制粘贴即可）'
    elif [ "$NO_WORKBUDDY" != 1 ]; then
        echo
        note '这台 Mac 还没装 WorkBuddy：装好后重新双击「安装老板工作台.command」，会自动接入'
    fi
    echo
    echo '  卸载：双击「卸载老板工作台.command」（默认保留数据）'
    echo
    return 0
}

# 被 source（测试用）时只定义函数，不执行安装
if [ "${BASH_SOURCE[0]}" = "$0" ]; then
    main "$@"
    exit $?
fi
