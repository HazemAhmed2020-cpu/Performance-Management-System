#!/usr/bin/env bash
# إيقاف وحذف خدمات البوابة والنفق من الماك
set -euo pipefail
UIDN="$(id -u)"
launchctl bootout "gui/$UIDN/com.ctpm.wa-gateway" 2>/dev/null || true
launchctl bootout "gui/$UIDN/com.ctpm.wa-ngrok"   2>/dev/null || true
rm -f "$HOME/Library/LaunchAgents/com.ctpm.wa-gateway.plist" "$HOME/Library/LaunchAgents/com.ctpm.wa-ngrok.plist"
echo "✅ اتشالت الخدمات. (ملفات البوابة واللوجات فضلوا في مكانهم)"
