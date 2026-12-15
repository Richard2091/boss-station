#!/bin/bash
# macOS：在「访达」里双击运行（第一次如果提示「无法验证开发者」，右键 → 打开）
cd "$(dirname "$0")" || exit 1
bash ./installer/install.sh "$@"
code=$?
echo
read -r -p "按回车键关闭窗口 " _
exit $code
