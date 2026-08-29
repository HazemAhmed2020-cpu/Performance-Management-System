#!/usr/bin/env bash
# WhatsApp Gateway (Baileys — بدون متصفح) — يثبّت الاعتماديات لو البيئة صفرتها
set -euo pipefail
cd "$(dirname "$0")"

if ! node -e "require('@whiskeysockets/baileys')" >/dev/null 2>&1; then
  echo "[wa-tools] تثبيت الاعتماديات…"
  npm install --no-audit --no-fund
fi

exec node server.js
