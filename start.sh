#!/usr/bin/env bash
# 一键启动：首次运行自动创建虚拟环境并安装依赖
set -e
cd "$(dirname "$0")"
PY=${PYTHON:-python3}
if [ ! -x .venv/bin/python ]; then
  echo "首次运行，创建虚拟环境并安装依赖..."
  $PY -m venv .venv
  .venv/bin/pip install -q -r requirements.txt
fi
[ -f .env ] || cp .env.example .env
HOST=$(grep -E '^HOST=' .env | cut -d= -f2); PORT=$(grep -E '^PORT=' .env | cut -d= -f2)
echo "启动中：http://${HOST:-127.0.0.1}:${PORT:-7860}"
exec .venv/bin/python app.py
