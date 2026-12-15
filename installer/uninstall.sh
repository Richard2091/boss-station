#!/bin/bash
# 老板工作台 卸载（macOS；双击「卸载老板工作台.command」调用本脚本）。
#
# 停止后台服务、删除桌面图标和登录自启（launchd）、从 WorkBuddy 移除连接器 / 技能 / 专家。
# 默认保留数据（数据库、配置、微信规则），只有回答 y 才删除。项目文件夹本身请手动删除。
#
#   bash installer/uninstall.sh                  # 交互卸载
#   bash installer/uninstall.sh --yes            # 不提问（保留数据）
#   bash installer/uninstall.sh --purge-data     # 连数据一起删

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$SCRIPT_DIR/.." && pwd)"
BACKEND="$REPO/backend"
HELPER="$SCRIPT_DIR/setup_helper.py"
VENV_PY="$BACKEND/.venv/bin/python"
APP_NAME="老板工作台"
LABEL="${BOSS_LAUNCHD_LABEL:-com.boss-station.workbench}"  # 测试时可换成别的名字，避免动到真正装好的服务
LAUNCHER_ID="com.boss-station.launcher"
AGENT_PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
DESKTOP_APP="$HOME/Desktop/$APP_NAME.app"

export PYTHONUTF8=1
export PYTHONIOENCODING=utf-8

PURGE=0
YES=0
for arg in "$@"; do
    case "$(printf '%s' "$arg" | sed 's/^-*//' | tr 'A-Z' 'a-z' | tr -d '_-')" in
        purgedata) PURGE=1 ;;
        yes|y) YES=1 ;;
        help|h) sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
        *) echo "不认识的参数：${arg}（可用 --purge-data、--yes）" >&2; exit 2 ;;
    esac
done

if [ -t 1 ]; then
    C_CYAN=$'\033[36m'; C_GREEN=$'\033[32m'; C_YELLOW=$'\033[33m'; C_RESET=$'\033[0m'
else
    C_CYAN=""; C_GREEN=""; C_YELLOW=""; C_RESET=""
fi
ok() { echo "${C_GREEN}  OK  $1${C_RESET}"; }
note() { echo "${C_YELLOW}  !   $1${C_RESET}"; }

echo
echo "${C_CYAN}  卸载 ${APP_NAME}：$REPO${C_RESET}"
echo

# 1. 停止后台服务（launchd 和直接启动的都停）
uid=$(id -u)
stopped=0
if launchctl print "gui/$uid/$LABEL" >/dev/null 2>&1; then
    launchctl bootout "gui/$uid/$LABEL" >/dev/null 2>&1 || launchctl unload "$AGENT_PLIST" >/dev/null 2>&1
    stopped=1
fi
pidfile="$BACKEND/logs/backend.pid"
if [ -f "$pidfile" ]; then
    pid=$(tr -cd '0-9' < "$pidfile")
    if [ -n "$pid" ]; then
        case "$(ps -p "$pid" -o comm= 2>/dev/null)" in
            *[Pp]ython*)  # 只停 Python 进程，防止进程号被别的程序复用时误杀
                kill "$pid" 2>/dev/null
                i=0
                while kill -0 "$pid" 2>/dev/null && [ $i -lt 10 ]; do sleep 1; i=$((i + 1)); done
                kill -0 "$pid" 2>/dev/null && kill -9 "$pid" 2>/dev/null
                stopped=1
                ;;
        esac
    fi
    rm -f "$pidfile"
fi
if [ $stopped = 1 ]; then ok '已停止后台服务'; else ok '后台服务没有在运行'; fi

# 2. 登录自启和桌面图标（只删本项目生成的）
if [ -f "$AGENT_PLIST" ]; then
    rm -f "$AGENT_PLIST" && ok "已删除登录自启 $(basename "$AGENT_PLIST")"
fi
if [ -d "$DESKTOP_APP" ]; then
    if grep -q "$LAUNCHER_ID" "$DESKTOP_APP/Contents/Info.plist" 2>/dev/null; then
        rm -rf "$DESKTOP_APP" && ok "已删除桌面图标 $APP_NAME.app"
    else
        note "桌面上的 $APP_NAME.app 不是本安装生成的，没有删除"
    fi
fi

# 3. WorkBuddy（只移除本项目装的东西；mcp.json 先备份）
py=""
if [ -x "$VENV_PY" ] && "$VENV_PY" -c 'import sys' >/dev/null 2>&1; then
    py="$VENV_PY"
else
    for c in python3.12 python3.13 python3.11 python3.10 python3; do
        c=$(command -v "$c" 2>/dev/null) || continue
        # 系统自带的 /usr/bin/python3 没装命令行工具时会弹安装框，跳过
        if [ "$c" = /usr/bin/python3 ] && ! xcode-select -p >/dev/null 2>&1; then continue; fi
        py="$c"; break
    done
fi
if [ -n "$py" ]; then
    "$py" "$HELPER" unworkbuddy || note 'WorkBuddy 部分没有清理干净，见上面的提示'
else
    note '找不到 Python，跳过 WorkBuddy 清理：请在 WorkBuddy 里手动删除 boss-workbench 连接器和「董事长办公室」专家'
fi

# 4. 数据（默认保留）
if [ $PURGE = 0 ] && [ $YES = 0 ]; then
    echo
    echo "${C_YELLOW}  是否同时删除本机数据？包括：数据库、backend/.env（密钥和管理员密码）、微信规则、日志、Python 环境。${C_RESET}"
    echo "${C_YELLOW}  删除后无法恢复。直接回车 = 保留（以后重新安装会接着用）。${C_RESET}"
    read -r -p '  删除数据？[y/N] ' ans
    case "$(printf '%s' "$ans" | tr -d '[:space:]' | tr 'A-Z' 'a-z')" in y*) PURGE=1 ;; esac
fi
if [ $PURGE = 1 ]; then
    for t in "$BACKEND/boss_workbench.db" "$BACKEND/.env" "$BACKEND/wechat_hooks.json" "$BACKEND/logs" \
             "$BACKEND/.venv" "$REPO/runtime" "$REPO/mcp-server/state.json"; do
        [ -e "$t" ] || continue
        if rm -rf "$t"; then ok "已删除 $t"; else note "删不掉 $t"; fi
    done
else
    ok '数据已保留（backend 目录下的数据库和配置）'
fi

echo
echo "${C_GREEN}  卸载完成。如需彻底移除，关掉本窗口后手动把整个项目文件夹拖到废纸篓即可。${C_RESET}"
echo '  WorkBuddy 正在运行的话，完全退出（⌘Q）再打开，连接器和专家列表才会刷新。'
echo
exit 0
