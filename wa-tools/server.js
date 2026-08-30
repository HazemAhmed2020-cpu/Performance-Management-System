/**
 * WhatsApp Gateway — مبني على Baileys (بروتوكول Multidevice الأصلي، بدون متصفح)
 * - QR لربط الرقم
 * - سرد الجروبات بالـ JIDs + حل جروبات الموقع من روابط الدعوة مباشرة
 * - POST /send : بوابة الإرسال للموقع (X-Api-Key)
 */
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const QRCode = require('qrcode');
const makeWASocket = require('@whiskeysockets/baileys').default;
const {
  useMultiFileAuthState, fetchLatestWaWebVersion,
} = require('@whiskeysockets/baileys');

const PORT = 3978;
const app = express();
app.use(express.json({ limit: '1mb' }));

const INVITE_LINKS = [
  { name: 'Graphic Design', link: 'https://chat.whatsapp.com/DxaWHnJO4sGH0j8PQpB7hu' },
  { name: 'Video Editing', link: 'https://chat.whatsapp.com/GtM5TuQc22e3REthGNE0XQ' },
  { name: 'Media Coverage and Photography', link: 'https://chat.whatsapp.com/Eo0gtRRPg9N7HkmJoBRumk' },
  { name: 'Media Core Team', link: 'https://chat.whatsapp.com/LIzXptvlgvaCiku9DiddiG' },
  { name: 'Social Media Management and Content creation', link: 'https://chat.whatsapp.com/Ik4mMLF3wvW6fXpsbGYzvV' },
];
const codeOf = (link) => link.split('/').pop().split('?')[0].trim();

// ---- API Key ----
const API_KEY_FILE = path.join(__dirname, '.api-key');
let apiKey;
if (fs.existsSync(API_KEY_FILE)) apiKey = fs.readFileSync(API_KEY_FILE, 'utf8').trim();
else { apiKey = crypto.randomBytes(16).toString('hex'); fs.writeFileSync(API_KEY_FILE, apiKey); }

let qrDataUrl = null;
let status = '⏳ جارٍ التشغيل…';
let groups = [];            // [{name, jid}]
let inviteResults = [];     // [{name, jid, actualName}]
let isReady = false;
let sock = null;

// النتائج المحفوظة دايمة — تفضل بعد فصل الربط وإعادة التشغيل
try {
  if (fs.existsSync(path.join(__dirname, 'required.json'))) {
    inviteResults = JSON.parse(fs.readFileSync(path.join(__dirname, 'required.json'), 'utf8'));
  }
} catch (e) { /* تبدأ من جديد */ }

// بذرة الجروبات الثابتة (مستخرجة مسبقًا من روابط الدعوة) — تضمن عمل درع الإرسال على أي نشر نظيف
const JID_SEED = [
  { name: 'Graphic Design', jid: '120363408540676681@g.us' },
  { name: 'Video Editing', jid: '120363426494659715@g.us' },
  { name: 'Media Coverage and Photography', jid: '120363424659242813@g.us' },
  { name: 'Media Core Team', jid: '120363424311439802@g.us' },
  { name: 'Social Media Management and Content creation', jid: '120363405744712790@g.us' },
];
if (!inviteResults.length || !inviteResults.some((r) => r.jid)) {
  inviteResults = JID_SEED.map((r) => ({ ...r, actualName: null }));
}

let oneShotDone = inviteResults.length > 0 && inviteResults.every((r) => r.jid);

async function startSock() {
  const { state, saveCreds } = await useMultiFileAuthState(path.join(__dirname, '.baileys_auth'));
  const { version } = await fetchLatestWaWebVersion().catch(() => ({ version: [2, 3000, 1023734387] }));
  sock = makeWASocket({
    version,
    auth: state,
    markOnlineOnConnect: false,
    syncFullHistory: false,
  });
  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (u) => {
    const { connection, lastDisconnect, qr } = u;
    if (qr) {
      qrDataUrl = await QRCode.toDataURL(qr, { width: 340, margin: 1 });
      status = oneShotDone
        ? '📤 وضع الإرسال: امسح الـ QR برقم مخصص للمجتمع (مش حسابك الشخصي) — يظل متصلاً لإيصال إشعارات المهام تلقائياً'
        : '📱 اسحب الـ QR من الواتساب (الإعدادات ← الأجهزة المرتبطة ← ربط جهاز)';
    }
    if (connection === 'open') {
      isReady = true;
      qrDataUrl = null;
      if (oneShotDone) {
        status = '🟢 رقم الإرسال متصل — أي Send Task (من الأدمن أو أي مشرف) يصل الجروبات المحددة تلقائياً';
        return;
      }
      status = '✅ تم الربط! جارٍ استخراج الجروبات ثم سيُلغى الربط تلقائياً…';
      oneShotFlow();
    }
    if (connection === 'close') {
      isReady = false;
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code === 401 || code === 403) {
        status = '⚠️ الجلسة انتهت — امسح الـ QR من جديد (سيظهر تلقائياً)';
        fs.rmSync(path.join(__dirname, '.baileys_auth'), { recursive: true, force: true });
        setTimeout(startSock, 2000);
        return;
      }
      status = '🔄 إعادة اتصال…';
      setTimeout(startSock, 3000);
    }
  });
}

async function refreshGroups() {
  // 1) كل الجروبات اللي الرقم عضو فيها
  try {
    const all = await sock.groupFetchAllParticipating();
    groups = Object.values(all)
      .map((g) => ({ name: g.subject || '(بدون اسم)', jid: g.id }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    fs.writeFileSync(path.join(__dirname, 'groups.json'), JSON.stringify(groups, null, 2));
  } catch (e) {
    console.log('[wa] groupFetch error:', e.message);
  }
  // 2) حل المطلوبين من روابط الدعوة مباشرة + fallback من الجروبات المتاحة
  inviteResults = INVITE_LINKS.map((g) => {
    const prev = inviteResults.find((r) => r.name === g.name);
    let jid = prev?.jid || null;
    if (!jid) {
      try { /* sync join may throw — نعتمد على الـ retry أسفل أولاً ثم المطابقة */ } catch (e) { /* */ }
    }
    if (!jid) {
      const f = groups.find((x) => x.name.trim().toLowerCase() === g.name.trim().toLowerCase())
        || groups.find((x) => x.name.toLowerCase().includes(g.name.toLowerCase().split(' ')[0]));
      if (f) jid = f.jid;
    }
    return { name: g.name, jid, actualName: null };
  });
  const remaining = inviteResults.filter((r) => !r.jid).length;
  status = remaining === 0
    ? '✅ كل الجروبات الخمسة جاهزة!'
    : `✅ مربوط — ${groups.length} جروب متاح، وجارٍ حل ${remaining} من الروابط…`;
  fs.writeFileSync(path.join(__dirname, 'required.json'), JSON.stringify(inviteResults, null, 2));
  // محاولة انضمام للمفقودين (خارج الحجب — بيفشل بهدوء لو الرقم عضو أصلاً)
  for (const g of INVITE_LINKS) {
    const r = inviteResults.find((x) => x.name === g.name);
    if (r?.jid) continue;
    try {
      const jid = await sock.groupAcceptInvite(codeOf(g.link));
      if (jid) {
        inviteResults = inviteResults.map((x) => (x.name === g.name ? { ...x, jid } : x));
        console.log('[wa] joined', g.name, '->', jid);
      }
    } catch (e) { /* عضو أصلاً أو الرابط محدود — الـ retry أو المطابقة هيكفوا */ }
  }
}

// وضع الخصوصية: استخراج الـ JIDs ثم إلغاء الربط نهائياً ومسح الجلسة
async function oneShotFlow() {
  for (let attempt = 1; attempt <= 8 && isReady; attempt++) {
    try {
      await refreshGroups();
    } catch (e) { /* نكمل المحاولات */ }
    fs.writeFileSync(path.join(__dirname, 'required.json'), JSON.stringify(inviteResults, null, 2));
    const remaining = inviteResults.filter((r) => !r.jid).length;
    if (remaining === 0) break;
    status = `✅ مربوط — باقي ${remaining} جروب (محاولة ${attempt}/8)… سيُلغى الربط تلقائياً بعد الاكتمال`;
    await new Promise((r) => setTimeout(r, 15000));
  }
  const remaining = inviteResults.filter((r) => !r.jid).length;
  // فصل نهائي + مسح بيانات الجلسة من الديسك (الخصوصية أولاً)
  try { await sock.logout(); } catch (e) { try { sock.end(undefined); } catch (e2) {} }
  isReady = false;
  fs.rmSync(path.join(__dirname, '.baileys_auth'), { recursive: true, force: true });
  oneShotDone = inviteResults.every((r) => r.jid);
  status = remaining === 0
    ? '🔒 تم استخراج كل الـ JIDs — وأُلغي ربط الحساب نهائياً. حسابك غير متصل بأي جهاز الآن.'
    : `🔒 أُلغي الربط — استُخرج ${5 - remaining}/5. للباقي: امسح الـ QR مرة أخرى.`;
  console.log('[wa] one-shot complete & logged out. remaining:', remaining);
}

startSock();

// ---- CORS ----
function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Api-Key');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
}
app.options('/send', (req, res) => { cors(res); res.sendStatus(204); });

// ---- درع الحماية للإرسال ----
const MSG_PREFIX = '📢 مهمة جديدة — فريق ';
const MSG_SUFFIX = 'CTPM · نظام إدارة مهام وأداء الـ Community';
const sendLog = []; // timestamps
const perTarget = {}; // jid -> lastTs

function guardSend(target, message) {
  // 1) القالب الإجباري: رسالات المهام فقط — أي نص تاني مرفوض
  if (typeof message !== 'string'
    || !message.startsWith(MSG_PREFIX)
    || !message.endsWith(MSG_SUFFIX)
    || message.includes('http://') || message.includes('https://')
    || message.length > 800) {
    return 'محتوى مرفوض — مسموح فقط برسائل مهام النظام بالقالب الرسمي';
  }
  // 2) الأهداف: الجروبات الخمسة المستخرجة فقط — ممنوع أي رقم أو جروب خارجي
  const allowed = (inviteResults || []).filter((r) => r.jid).map((r) => r.jid);
  if (!allowed.includes(target)) return 'هدف غير مسموح — المسموح فقط جروبات المجتمع الخمسة';
  // 3) حد الإرسال: 15 رسالة/5 دقائق + رسالة واحدة لكل جروب كل 30 ثانية
  const now = Date.now();
  while (sendLog.length && now - sendLog[0] > 5 * 60 * 1000) sendLog.shift();
  if (sendLog.length >= 15) return 'تجاوزت حد الإرسال المؤقت — حاول بعد دقائق';
  if (perTarget[target] && now - perTarget[target] < 30 * 1000) return 'إشعار هذا الجروب أُرسل للتو — انتظر 30 ثانية';
  return null;
}

// ---- الإرسال (دالة مشتركة) ----
async function handleSend(req, res, keyed) {
  if (keyed && req.header('x-api-key') !== apiKey) {
    return res.status(401).json({ ok: false, error: 'API Key غير صحيح' });
  }
  const grp = req.body?.group || {};
  let target = grp.wa_target_id || req.body?.wa_target_id || null;
  const message = req.body?.message;
  if (!message) return res.status(400).json({ ok: false, error: 'لا يوجد message في الطلب' });
  if (!target) {
    const r = (inviteResults || []).find((x) => x.name === grp.name);
    target = (r && r.jid) || null;
  }
  if (!target) return res.status(400).json({ ok: false, error: 'لا يوجد معرف للجروب "' + (grp.name || '?') + '" — راجع الاستخراج في Settings' });
  const violation = guardSend(target, message);
  if (violation) {
    console.log('[wa] BLOCKED:', violation, '| target:', target);
    return res.status(403).json({ ok: false, error: violation });
  }
  if (!isReady) return res.status(503).json({ ok: false, error: 'رقم الإرسال غير متصل — اربط الرقم من Settings' });
  sendLog.push(Date.now());
  perTarget[target] = Date.now();
  try {
    await sock.sendMessage(target, { text: message });
    console.log('[wa] sent →', target);
    res.json({ ok: true, to: target });
  } catch (e) {
    console.error('[wa] send failed:', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
}

// /send : للمسار الخارجي (يتطلب المفتاح) — /site-send : للموقع (الحماية بالدرع)
app.post('/send', async (req, res) => { cors(res); return handleSend(req, res, true); });
app.post('/site-send', async (req, res) => { cors(res); return handleSend(req, res, false); });
app.options('/site-send', (req, res) => { cors(res); res.sendStatus(204); });

app.get('/state', (req, res) => {
  cors(res);
  const host = req.get('host') || `localhost:${PORT}`;
  res.json({
    status, qr: qrDataUrl, count: groups.length, groups,
    required: inviteResults.length ? inviteResults : INVITE_LINKS.map((g) => ({ name: g.name, jid: null, actualName: null })),
    isReady,
    senderLinked: isReady && oneShotDone,
    webhookUrl: `${req.protocol}://${host}/send`,
  });
});

app.get('/', (req, res) => {
  res.send(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>WhatsApp Gateway — ربط الجروبات</title>
  <style>
    body{font-family:Tahoma,Arial,sans-serif;background:#0b141a;color:#e9edef;margin:0;padding:24px}
    .card{max-width:760px;margin:0 auto 16px;background:#111b21;border-radius:16px;padding:22px;box-shadow:0 8px 30px rgba(0,0,0,.4)}
    h1{font-size:18px;margin:0 0 8px;color:#00a884} h2{font-size:15px;margin:0 0 10px;color:#00a884}
    #status{font-size:14px;margin-bottom:14px;color:#ccc}
    img{display:block;margin:0 auto;border-radius:12px;background:#fff;padding:8px}
    table{width:100%;border-collapse:collapse;margin-top:12px;font-size:13px}
    th,td{padding:8px 10px;text-align:right;border-bottom:1px solid #222d34} th{color:#00a884}
    .jid{direction:ltr;font-family:monospace;color:#7ab6ff;cursor:pointer} .jid:hover{text-decoration:underline}
    .hint{font-size:12px;color:#888;margin-top:10px;line-height:1.8}
    .setup{background:#0d1f1a;border:1px solid #12503f;border-radius:12px;padding:14px;margin-top:14px}
    .row{display:flex;align-items:center;gap:8px;margin:8px 0;flex-wrap:wrap}
    .lbl{font-size:12px;color:#8fa;margin-left:4px;width:110px}
    code{direction:ltr;font-family:monospace;font-size:12px;background:#071511;color:#7ab6ff;padding:6px 10px;border-radius:8px;flex:1;word-break:break-all}
    button.cp{background:#00a884;color:#04120d;border:0;border-radius:8px;padding:6px 12px;font-weight:bold;cursor:pointer}
  </style></head><body>
  <div class="card">
    <h1>🔎 WhatsApp Gateway — ربط الجروبات بالموقع</h1>
    <div id="status"></div><div id="qr"></div><div id="required"></div><div id="groups"></div>
    <p class="hint">اضغط على أي JID لنسخه · الرقم المربوط هو اللي هيبعت رسايل المهام ·
    الجروبات الخمسة بتتحل من روابط الدعوة تلقائياً · الإعدادات الكاملة جوه الموقع في Settings</p>
  </div>
  <div class="card"><h2>⚙️ إعدادات الموقع (Settings)</h2>
    <div class="setup">
      <div class="row"><span class="lbl">Webhook URL</span><code id="wbUrl">…</code><button class="cp" onclick="navigator.clipboard.writeText(document.getElementById('wbUrl').textContent)">نسخ</button></div>
      <div class="row"><span class="lbl">API Key</span><code id="apiKey">…</code><button class="cp" onclick="navigator.clipboard.writeText(document.getElementById('apiKey').textContent)">نسخ</button></div>
      <p class="hint">الأفضل: استخدم زر «تعبئة تلقائية» جوه Settings في الموقع — بيعمل كل حاجة مرة واحدة.</p>
    </div>
  </div>
  <script>
    async function tick(){
      try{
        const s = await (await fetch('/state')).json();
        document.getElementById('status').textContent = s.status;
        document.getElementById('qr').innerHTML = s.qr ? '<img src="'+s.qr+'" alt="QR" width="300"/>' : '';
        if(s.webhookUrl) document.getElementById('wbUrl').textContent = s.webhookUrl;
        if(s.apiKey) document.getElementById('apiKey').textContent = s.apiKey;
        if(s.required && s.required.length){
          document.getElementById('required').innerHTML =
            '<h2>📌 الجروبات المطلوبة للموقع (اضغط للنسخ)</h2><table>' +
            s.required.map(r=>'<tr><td>'+r.name+'</td><td>'+
              (r.jid?'<span class="jid" onclick="navigator.clipboard.writeText(\\''+r.jid+'\\');this.style.color=\\'#00d9a5\\'">'+r.jid+'</span>'
                   :'<span style="color:#c88">جارٍ الحل تلقائياً…</span>')+'</td></tr>').join('')+'</table>';
        }
        if(s.groups && s.groups.length){
          document.getElementById('groups').innerHTML =
            '<h2>كل الجروبات ('+s.groups.length+')</h2><table>' +
            s.groups.map(g=>'<tr><td>'+g.name+'</td><td class="jid" onclick="navigator.clipboard.writeText(\\''+g.jid+'\\')">'+g.jid+'</td></tr>').join('')+'</table>';
        }
      }catch(e){}
    }
    tick(); setInterval(tick, 3000);
  </script></body></html>`);
});

app.listen(PORT, '0.0.0.0', () => console.log(`[wa] Baileys Gateway on :${PORT}`));
