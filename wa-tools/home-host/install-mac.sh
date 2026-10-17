#!/usr/bin/env bash
# ============================================================
# CTPM WhatsApp Gateway — تثبيت على ماك (مجاني 100%، من غير كارت)
# الاستخدام:
#   bash install-mac.sh /path/to/wa-tools <NGROK_AUTHTOKEN> <NGROK_STATIC_DOMAIN> [ADMIN_TOKEN]
# بيعمل:
#   • تثبيت الاعتماديات
#   • خدمة launchd (بتشتغل مع الإقلاع + بتقوم لوحدها لو وقعت = KeepAlive)
#   • نفق ngrok ثابت (الرابط ميتغيرش أبدًا)
# ============================================================
set -euo pipefail

WA_DIR="${1:?استخدام: bash install-mac.sh /path/to/wa-tools <NGROK_AUTHTOKEN> <NGROK_STATIC_DOMAIN> [ADMIN_TOKEN]}"
NGROK_TOKEN="${2:?محتاج NGROK_AUTHTOKEN من لوحة ngrok المجانية}"
NGROK_DOMAIN="${3:?محتاج الدومين الثابت المجاني من ngrok (شكله xxxx.ngrok-free.app}"
ADMIN_TOKEN="${4:-}"
if [ -z "$ADMIN_TOKEN" ]; then ADMIN_TOKEN="$(openssl rand -hex 24)"; echo "🔑 اتولّد توكن أدمن جديد: $ADMIN_TOKEN"; fi

WA_DIR="$(cd "$WA_DIR" && pwd)"
AG="$HOME/Library/LaunchAgents"
mkdir -p "$AG" "$WA_DIR/logs"

command -v node >/dev/null || { echo "❌ محتاج Node.js: brew install node"; exit 1; }

echo "📦 تثبيت الاعتماديات…"
cd "$WA_DIR" && npm install --no-audit --no-fund --loglevel=error

echo "🚇 تجهيز ngrok…"
if ! command -v ngrok >/dev/null; then
  if command -v brew >/dev/null; then brew install --cask ngrok;
  else
    mkdir -p "$HOME/bin"
    curl -sL https://bin.equinox.io/c/bNyj1mQVY4c/ngrok-v3-stable-darwin-amd64.zip -o /tmp/ngrok.zip
    unzip -o -q /tmp/ngrok.zip -d "$HOME/bin"
    export PATH="$HOME/bin:$PATH"
  fi
fi
ngrok config add-authtoken "$NGROK_TOKEN" >/dev/null

ORIGINS='https://epnu-management.vercel.app,https://zoom-tech.vercel.app'

echo "🧩 كتابة خدمات launchd…"
cat > "$AG/com.ctpm.wa-gateway.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.ctpm.wa-gateway</string>
  <key>ProgramArguments</key><array>
    <string>/usr/bin/env</string><string>node</string><string>server.js</string>
  </array>
  <key>WorkingDirectory</key><string>$WA_DIR</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>5</integer>
  <key>EnvironmentVariables</key><dict>
    <key>PORT</key><string>3978</string>
    <key>WA_MODE</key><string>persist</string>
    <key>WA_ADMIN_TOKEN</key><string>$ADMIN_TOKEN</string>
    <key>WA_ALLOWED_ORIGINS</key><string>$ORIGINS</string>
    <key>WA_IDLE_LOGOUT_MIN</key><string>0</string>
    <key>PATH</key><string>/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin</string>
  </dict>
  <key>StandardOutPath</key><string>$WA_DIR/logs/gateway.log</string>
  <key>StandardErrorPath</key><string>$WA_DIR/logs/gateway.err</string>
</dict></plist>
PLIST

NGROK_BIN="$(command -v ngrok)"
cat > "$AG/com.ctpm.wa-ngrok.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.ctpm.wa-ngrok</string>
  <key>ProgramArguments</key><array>
    <string>$NGROK_BIN</string><string>http</string>
    <string>--url=$NGROK_DOMAIN</string><string>--log=stdout</string><string>3978</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>5</integer>
  <key>StandardOutPath</key><string>$WA_DIR/logs/ngrok.log</string>
  <key>StandardErrorPath</key><string>$WA_DIR/logs/ngrok.err</string>
</dict></plist>
PLIST

echo "🔄 تحميل الخدمات…"
launchctl bootout "gui/$(id -u)/com.ctpm.wa-gateway" 2>/dev/null || true
launchctl bootout "gui/$(id -u)/com.ctpm.wa-ngrok"   2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$AG/com.ctpm.wa-gateway.plist"
launchctl bootstrap "gui/$(id -u)" "$AG/com.ctpm.wa-ngrok.plist"

sleep 4
echo
echo "✅ اتثبت. الحالة:"
launchctl print "gui/$(id -u)/com.ctpm.wa-gateway" 2>/dev/null | grep -E "state|pid" | head -2 || true
curl -s --max-time 5 http://127.0.0.1:3978/state >/dev/null && echo "   البوابة: شغالة محليًا ✅" || echo "   البوابة: لسه بتقوم… شوف logs/gateway.log"
echo
echo "🌐 رابطك الثابت: https://$NGROK_DOMAIN"
echo "🔑 توكن الأدمن (للـ Vercel + صفحة البوابة): $ADMIN_TOKEN"
echo
echo "⚠️ عشان الماك مينامش وهو متوصل بالكهرباء:"
echo "   sudo pmset -c sleep 0 disksleep 0"
