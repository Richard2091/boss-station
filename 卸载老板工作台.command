#!/bin/bash
# macOS：在「访达」里双击运行（默认保留数据）
cd "$(dirname "$0")" || exit 1
bash ./installer/uninstall.sh "$@"
code=$?
echo
read -r -p "按回车键关闭窗口 " _
exit $code
