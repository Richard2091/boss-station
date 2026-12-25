#!/bin/bash
# 兼容 macOS 自带的 Bash 3.2。只解压校验通过、随包提供的运行环境。
set -eu
umask 077
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
base=$(cd -P -- "$(dirname -- "$0")/.." && pwd)
action=${1:-install}
if [ "$#" -gt 0 ]; then shift; fi
fail() { printf '未能完成操作。%s\n' "$1" >&2; exit 1; }
case "$action" in install|open|doctor|uninstall) ;; *) fail '不支持该操作。' ;; esac
[ "$(uname -s)" = Darwin ] || fail '此包适用于苹果电脑，请在苹果电脑上运行。'
[ "$(id -u)" -ne 0 ] || fail '请使用自己的普通账号操作，不需要管理员权限。'
[ -n "${HOME:-}" ] || fail '无法定位当前用户的个人文件夹。'
app="$HOME/Library/Application Support/老板工作台"
if [ "$action" != install ] && [ -f "$app/.installed-by-boss-station" ] &&
   [ -x "$app/current/python/bin/python3.13" ] && [ -f "$app/current/installer/manager.py" ]; then
    exec "$app/current/python/bin/python3.13" -I -B -X utf8 "$app/current/installer/manager.py" "$action" "$@"
fi
if [ "$action" = open ] && [ ! -f "$app/.installed-by-boss-station" ]; then
    fail '请先运行“安装老板工作台”。'
fi
arch=$(uname -m)
# 兼容通过转译环境启动的终端。
if [ "$(/usr/sbin/sysctl -n hw.optional.arm64 2>/dev/null || :)" = 1 ]; then arch=arm64; fi
case "$arch" in
    arm64) expected=d48c41b0e03bb060c3a87e18b00e4b1947671fb0286fa6c9066e1637f40c82c8 ;;
    x86_64) expected=f42a1c210e73a27dcbecb5bafc0ef6733b5d9f2606c73fc714ecef3e3428cfc0 ;;
    *) fail '暂不支持这台电脑的处理器。' ;;
esac
payload="$base/runtime/$arch.tar.gz"
[ -f "$payload" ] || fail '缺少本机运行环境。请完整解压收到的安装包后重试。'
printf '正在校验随包运行环境…\n'
actual=$(shasum -a 256 < "$payload") || fail '无法读取运行环境。'
[ "${actual%% *}" = "$expected" ] || fail '运行环境校验未通过。请重新获取完整安装包。'
scratch=$(mktemp -d "${TMPDIR:-/tmp}/boss-station.XXXXXXXX") || fail '无法创建临时目录。'
cleanup() {
    case "$scratch" in */boss-station.????????) rm -rf -- "$scratch" ;; esac
}
trap cleanup EXIT
trap 'exit 130' HUP INT TERM
COPYFILE_DISABLE=1 tar -xzf "$payload" -C "$scratch" || fail '解压失败，请检查可用空间并重试。'
python="$scratch/python/bin/python3.13"
[ -x "$python" ] || fail '未找到可执行程序，请重新获取完整安装包。'
"$python" -I -B -X utf8 "$base/installer/manager.py" "$action" "$@"
