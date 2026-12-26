#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
if [ -d "$HOME/.local/node/bin" ]; then
  export PATH="$HOME/.local/node/bin:$PATH"
fi
cd "$ROOT_DIR"
if [ ! -f "server/dist/index.js" ] || [ ! -f "web/dist/index.html" ]; then
  echo "Building crossword-lan..."
  npm run build
fi
exec npm start -- "$@"
