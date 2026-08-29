#!/usr/bin/env bash
# WhatsApp JID Finder — تشغيل مرن (يثبّت الاعتماديات و Chromium لو البيئة صفرتها)
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -d node_modules/whatsapp-web.js ]; then
  echo "[wa-tools] تثبيت الاعتماديات…"
  PUPPETEER_SKIP_DOWNLOAD=1 npm install --no-audit --no-fund
fi

if ! command -v chromium >/dev/null 2>&1; then
  echo "[wa-tools] تثبيت Chromium…"
  sudo apt-get update -qq && sudo apt-get install -y -qq chromium
fi

exec node server.js
