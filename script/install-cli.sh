#!/usr/bin/env bash
# 把 bin/yake 链接到 PATH，安装后可在任意目录直接运行 yake。
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="${1:-$HOME/.local/bin}"

mkdir -p "$TARGET"
ln -sf "$REPO/bin/yake" "$TARGET/yake"

echo "已安装：$TARGET/yake -> $REPO/bin/yake"
case ":$PATH:" in
  *":$TARGET:"*) ;;
  *) echo "提示：$TARGET 不在 PATH 中，请加入后再运行 yake" ;;
esac
