#!/usr/bin/env bash
# 启动 FreeAPI 控制台（仅监听本机 127.0.0.1:8787）
set -euo pipefail
cd "$(dirname "$0")"
PORT="${PANEL_PORT:-8787}"
echo "启动中… 打开 http://127.0.0.1:${PORT}"
exec node server.mjs
