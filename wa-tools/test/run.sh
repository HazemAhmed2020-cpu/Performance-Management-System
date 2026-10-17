#!/usr/bin/env bash
# ------------------------------------------------------------
# اختبارات منع تسريب الإرسال لجروبات الكوميونيتي القديم
# ------------------------------------------------------------
# بتشتغل بـ stubs مكان Baileys الحقيقي — مفيش اتصال واتساب فعلي مطلوب.
# بيتحقق من منطق التوجيه والدرع (guardSend / handleSend / تنظيف required.json).
#
# المتطلبات: node >= 18 (يستخدم fetch المدمج) + express
# الاستخدام:  bash wa-tools/test/run.sh
# ------------------------------------------------------------
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(dirname "$HERE")"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

mkdir -p "$WORK/node_modules/@whiskeysockets/baileys" "$WORK/node_modules/qrcode"

cat > "$WORK/node_modules/@whiskeysockets/baileys/package.json" <<'EOF'
{"name":"@whiskeysockets/baileys","version":"0.0.0","main":"index.js"}
EOF
cat > "$WORK/node_modules/@whiskeysockets/baileys/index.js" <<'EOF'
const sent = [];
const handlers = {};
const sock = {
  sendMessage: async (jid, msg) => { sent.push({ jid, text: msg.text }); return { key: { id: 'X' } }; },
  groupFetchAllParticipating: async () => ({}),
  groupAcceptInvite: async () => null,
  logout: async () => {}, end: () => {},
  ev: { on: (ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); } },
  ws: { on: () => {} },
  user: { id: '0@s.whatsapp.net' },
};
function makeWASocket() { return sock; }
makeWASocket.default = makeWASocket;
module.exports = makeWASocket;
module.exports.default = makeWASocket;
module.exports.useMultiFileAuthState = async () => ({ state: { creds: {}, keys: {} }, saveCreds: () => {} });
module.exports.fetchLatestWaWebVersion = async () => ({ version: [2, 3000, 1023734387] });
module.exports.__sent = sent; module.exports.__sock = sock; module.exports.__handlers = handlers;
EOF
cat > "$WORK/node_modules/qrcode/package.json" <<'EOF'
{"name":"qrcode","version":"0.0.0","main":"index.js"}
EOF
cat > "$WORK/node_modules/qrcode/index.js" <<'EOF'
module.exports = { toDataURL: async () => 'data:image/png;base64,AAA' };
EOF

cp "$ROOT/server.js" "$WORK/server.js"
cp "$HERE"/test-*.js "$WORK/"

echo "📦 تثبيت express في بيئة الاختبار…"
(cd "$WORK" && npm install express --no-audit --no-fund --loglevel=error >/dev/null 2>&1)

# npm بيحذف الحزم اللي مش في package.json — نعيد إنشاء الـ stubs بعده
mkdir -p "$WORK/node_modules/@whiskeysockets/baileys" "$WORK/node_modules/qrcode"
cat > "$WORK/node_modules/@whiskeysockets/baileys/package.json" <<'EOF'
{"name":"@whiskeysockets/baileys","version":"0.0.0","main":"index.js"}
EOF
cat > "$WORK/node_modules/@whiskeysockets/baileys/index.js" <<'EOF'
const sent = [];
const handlers = {};
const sock = {
  sendMessage: async (jid, msg) => { sent.push({ jid, text: msg.text }); return { key: { id: 'X' } }; },
  groupFetchAllParticipating: async () => ({}),
  groupAcceptInvite: async () => null,
  logout: async () => {}, end: () => {},
  ev: { on: (ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); } },
  ws: { on: () => {} },
  user: { id: '0@s.whatsapp.net' },
};
function makeWASocket() { return sock; }
makeWASocket.default = makeWASocket;
module.exports = makeWASocket;
module.exports.default = makeWASocket;
module.exports.useMultiFileAuthState = async () => ({ state: { creds: {}, keys: {} }, saveCreds: () => {} });
module.exports.fetchLatestWaWebVersion = async () => ({ version: [2, 3000, 1023734387] });
module.exports.__sent = sent; module.exports.__sock = sock; module.exports.__handlers = handlers;
EOF
cat > "$WORK/node_modules/qrcode/package.json" <<'EOF'
{"name":"qrcode","version":"0.0.0","main":"index.js"}
EOF
cat > "$WORK/node_modules/qrcode/index.js" <<'EOF'
module.exports = { toDataURL: async () => 'data:image/png;base64,AAA' };
EOF

RC=0

echo; echo "################ TEST 0 — الأمان والاكتشاف التلقائي ################"
( cd "$WORK" && rm -f required.json groups.json .api-key .gw-admin-token server.patched.js && rm -rf .baileys_auth && node test-security.js ) || RC=1

echo; echo "################ TEST 1 — منع التسريب للجروب القديم ################"
( cd "$WORK" && rm -f required.json groups.json .api-key .gw-admin-token server.patched.js && rm -rf .baileys_auth && node test-routing.js ) || RC=1
echo; echo "################ TEST 2 — required.json قديم على الديسك ################"
D2="$(mktemp -d)"; cp -r "$WORK"/. "$D2"/
cat > "$D2/required.json" <<'EOF'
[
  { "name": "Graphic Design", "jid": "120363408540676681@g.us", "actualName": null },
  { "name": "Photography", "jid": "120363424659242813@g.us", "actualName": null },
  { "name": "Design Team", "jid": "120363111222333444@g.us", "actualName": null }
]
EOF
( cd "$D2" && node test-stale.js ) || RC=1
rm -rf "$D2"

echo; echo "################ TEST 4 — الـ JIDs المثبتة (سلوك الإنتاج) ################"
( cd "$WORK" && rm -f required.json groups.json .api-key .gw-admin-token server.patched.js && rm -rf .baileys_auth && node test-pinned.js ) || RC=1

echo; echo "################ TEST 3 — تطبيع الأسماء العربية للمطابقة ################"
bash "$HERE/run-name-match.sh" || RC=1

echo
if [ "$RC" -eq 0 ]; then echo "✅ كل الاختبارات نجحت"; else echo "❌ فيه اختبارات فشلت"; fi
exit $RC
