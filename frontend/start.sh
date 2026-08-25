#!/usr/bin/env bash
# ============================================================
# CTPM Frontend — سكربت تشغيل مرن لبيئة المعاينة
# بيئة الـ Sandbox لا تحفظ node_modules ولا العمليات بين الجلسات،
# لذا هذا السكربت يضمن دائماً: اعتماديات كاملة → خادم حي على 0.0.0.0:5173
# ============================================================
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -x node_modules/.bin/vite ]; then
  echo "[ctpm] node_modules مفقود — جارٍ التثبيت…"
  npm install --no-audit --no-fund
fi

echo "[ctpm] تشغيل خادم المعاينة على 0.0.0.0:5173"
exec npm run dev
