#!/usr/bin/env bash
# WhatsApp JID Finder — تشغيل مرن (يثبّت الاعتماديات لو البيئة صفرتها)
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -d node_modules/whatsapp-web.js ]; then
  echo "[wa-tools] تثبيت الاعتماديات…"
  PUPPETEER_SKIP_DOWNLOAD=1 npm install --no-audit --no-fund
fi
exec node server.js
