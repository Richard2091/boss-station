#!/bin/bash
# 仅随独立试装包提供。运行时不读取正式工作台、个人助手配置或真实桌面。
set -euo pipefail
umask 077
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
fail() { printf '自检未通过。%s\n' "$1" >&2; exit 1; }
[ "$(uname -s)" = Darwin ] || fail '请在苹果电脑上运行。'
[ "$(id -u)" -ne 0 ] || fail '请使用普通账号，不需要管理员权限。'
base=$(cd -P -- "$(dirname -- "$0")" && pwd)
archive="$base/客户包/__ARCHIVE__"
helper="$base/工具/accept_macos.py"
[ -f "$archive" ] && [ -f "$helper" ] || fail '请重新完整解压试装包，保留其中的客户压缩包。'
arch=$(uname -m)
if [ "$(/usr/sbin/sysctl -n hw.optional.arm64 2>/dev/null || :)" = 1 ]; then arch=arm64; fi
case "$arch" in
    arm64) expected=__ARM64__ ;;
    x86_64) expected=__INTEL__ ;;
    *) fail '不支持这台电脑的处理器。' ;;
esac
verify() {
    local actual
    actual=$(shasum -a 256 < "$1") || fail '未能读取待校验文件。'
    [ "${actual%% *}" = "$2" ] || fail "$(basename "$1") 与构建时的内容不一致。请重新拷贝原始试装包。"
}
printf '开始本机自检。所有样本均在临时目录中使用，结束后自动清理。\n'
scratch=$(mktemp -d "${TMPDIR:-/tmp}/boss-check.XXXXXXXX") || fail '无法创建临时目录。'
cleanup() {
    case "$scratch" in */boss-check.????????) rm -rf -- "$scratch" ;; esac
}
trap cleanup EXIT
trap 'exit 130' HUP INT TERM
mkdir "$scratch/工具"
cp "$archive" "$scratch/客户包.zip"
cp "$helper" "$scratch/工具/accept_macos.py"
verify "$scratch/客户包.zip" '__CHECKSUM__'
verify "$scratch/工具/accept_macos.py" '__HELPER__'
printf '客户包完整。正在准备本机运行环境…\n'
/usr/bin/ditto -x -k "$scratch/客户包.zip" "$scratch/解压" || fail '系统解压失败，请检查可用空间。'
payload="$scratch/解压/老板工作台/runtime/$arch.tar.gz"
verify "$payload" "$expected"
COPYFILE_DISABLE=1 tar -xzf "$payload" -C "$scratch" || fail '无法展开运行环境。'
python="$scratch/python/bin/python3.13"
[ -x "$python" ] || fail '未找到可用的运行环境。'
"$python" -I -B -X utf8 "$scratch/工具/accept_macos.py" "$scratch/客户包.zip" \
    --system-copy "$scratch/解压/老板工作台" || fail '请保留上方的首个错误，暂缓发送客户包。'
printf '隔离自检通过。请按《试装说明》继续验证工作助手实际安装与首轮对话。\n'
