#!/bin/bash
set -eu
umask 077
here=$(cd -P -- "$(dirname -- "$0")" && pwd)
exec /bin/bash "$here/installer/bootstrap.sh" uninstall "$@"
