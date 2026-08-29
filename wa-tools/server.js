/**
 * WhatsApp Gateway + JID Finder
 * - QR لربط الرقم (زي WhatsApp Web)
 * - سرد كل الجروبات بالـ JIDs
 * - POST /send : بوابة الإرسال الفعلية للموقع (تتحقق بـ X-Api-Key)
 * رسايل المهام بتتبعت من نفس الرقم المربوط للجروبات المحددة فقط.
 */
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Client, LocalAuth } = require('whatsapp-web.js');
const QRCode = require('qrcode');

const PORT = 3978;
const app = express();
app.use(express.json({ limit: '1mb' }));
// ---- الجروبات المطلوبة للموقع (روابط الدعوة) — انضمام تلقائي بعد الربط ----
const INVITE_LINKS = [
  { name: 'Graphic Design', link: 'https://chat.whatsapp.com/DxaWHnJO4sGH0j8PQpB7hu' },
  { name: 'Video Editing', link: 'https://chat.whatsapp.com/GtM5TuQc22e3REthGNE0XQ' },
  { name: 'Media Coverage and Photography', link: 'https://chat.whatsapp.com/Eo0gtRRPg9N7HkmJoBRumk' },
  { name: 'Media Core Team', link: 'https://chat.whatsapp.com/LIzXptvlgvaCiku9DiddiG' },
  { name: 'Social Media Management and Content creation', link: 'https://chat.whatsapp.com/Ik4mMLF3wvW6fXpsbGYzvV' },
];


// ---- API Key ثابت (يُنشأ مرة ويُعرض بالصفحة) ----
const API_KEY_FILE = path.join(__dirname, '.api-key');
let apiKey;
if (fs.existsSync(API_KEY_FILE)) {
  apiKey = fs.readFileSync(API_KEY_FILE, 'utf8').trim();
} else {
  apiKey = crypto.randomBytes(16).toString('hex');
  fs.writeFileSync(API_KEY_FILE, apiKey);
}

let qrDataUrl = null;
let status = '⏳ جارٍ التشغيل…';
let groups = [];
// نتائج الروابط مباشرة (المصدر الحقيقي للـ JIDs — بدون أي مطابقة بالاسم)
let inviteResults = [];

function normJid(v) {
  if (!v) return null;
  if (typeof v === 'string') return v.includes('@') ? v : v + '@g.us';
  return v._serialized || (v.id && v.id._serialized) || null;
}
let isReady = false;

const client = new Client({
  authStrategy: new LocalAuth({ dataPath: path.join(__dirname, '.wwebjs_auth') }),
  puppeteer: {
    executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
  },
});

client.on('qr', async (qr) => {
  qrDataUrl = await QRCode.toDataURL(qr, { width: 340, margin: 1 });
  status = '📱 اسحب الـ QR من الواتساب (الإعدادات ← الأجهزة المرتبطة ← ربط جهاز)';
  console.log('[wa] QR ready — waiting for scan');
});

client.on('ready', async () => {
  status = '✅ تم الربط! جارٍ الانضمام للجروبات المطلوبة…';
  qrDataUrl = null;
  isReady = true;
  console.log('[wa] client ready — joining required groups');
  try {
    inviteResults = [];
    for (const g of INVITE_LINKS) {
      let jid = null;
      let actualName = null;
      try {
        const res = await client.joinGroupViaLink(g.link);
        jid = normJid(res);
        console.log('[wa] joined ' + g.name + ' -> ' + jid);
      } catch (e) {
        try {
          const info = await client.getInviteInfo(g.link);
          jid = normJid(info && (info.id || info.gid));
          actualName = (info && (info.subject || info.name)) || null;
          console.log('[wa] invite-info ' + g.name + ' -> ' + jid);
        } catch (e2) {
          console.log('[wa] link fail (' + g.name + '): ' + (e2.message || e.message));
        }
      }
      inviteResults.push({ name: g.name, jid, actualName });
      await new Promise((r) => setTimeout(r, 2500));
    }
    status = '✅ تم الربط! جارٍ قراءة الجروبات…';
    const chats = await client.getChats();
    groups = chats
      .filter((c) => c.isGroup)
      .map((c) => ({ name: c.name || '(بدون اسم)', jid: c.id._serialized }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    const nameByJid = new Map(groups.map((x) => [x.jid, x.name]));
    inviteResults = inviteResults.map((r) => ({
      ...r,
      actualName: r.actualName || (r.jid ? nameByJid.get(r.jid) || null : null),
    }));
    fs.writeFileSync(path.join(__dirname, 'groups.json'), JSON.stringify(groups, null, 2));
    fs.writeFileSync(path.join(__dirname, 'required.json'), JSON.stringify(inviteResults, null, 2));
    status = `✅ تم الربط! ${groups.length} جروب — انسخ الـ JID لكل مجموعة واضبط الموقع`;
    console.log(`[wa] ${groups.length} groups saved`);
  } catch (e) {
    status = '❌ خطأ في قراءة الجروبات: ' + e.message;
  }
});

client.on('auth_failure', () => {
  status = '❌ فشل الربط — حدّث الصفحة وامسح QR جديد';
});

client.on('disconnected', () => {
  isReady = false;
  if (groups.length === 0) status = '⚠️ انقطع الاتصال — حدّث الصفحة وامسح الـ QR من جديد';
});

client.initialize();

// ---- CORS (الموقع على بورت تاني بينادي على /send) ----
function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Api-Key');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
}
app.options('/send', (req, res) => { cors(res); res.sendStatus(204); });

// ---- بوابة الإرسال: الموقع بينادي هنا عند Send Task ----
app.post('/send', async (req, res) => {
  cors(res);
  if (req.header('x-api-key') !== apiKey) {
    return res.status(401).json({ ok: false, error: 'API Key غير صحيح' });
  }
  const target = req.body?.group?.wa_target_id || req.body?.wa_target_id;
  const message = req.body?.message;
  if (!target || !message) {
    return res.status(400).json({ ok: false, error: 'لا يوجد wa_target_id أو message في الطلب' });
  }
  if (!isReady) {
    return res.status(503).json({ ok: false, error: 'الواتساب غير مربوط حالياً — افتح صفحة الأداة وامسح الـ QR' });
  }
  try {
    await client.sendMessage(target, message);
    console.log(`[wa] sent → ${target}`);
    res.json({ ok: true, to: target });
  } catch (e) {
    console.error('[wa] send failed:', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.get('/state', (req, res) => {
  cors(res);
  const host = req.get('host') || `localhost:${PORT}`;
  const required = INVITE_LINKS.map(
    (g) => inviteResults.find((r) => r.name === g.name) || { name: g.name, jid: null, actualName: null },
  );
  res.json({
    status,
    qr: qrDataUrl,
    count: groups.length,
    groups,
    required,
    isReady,
    webhookUrl: `${req.protocol}://${host}/send`,
    apiKey,
  });
});

app.get('/', (req, res) => {
  res.send(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>WhatsApp Gateway — ربط الجروبات</title>
  <style>
    body{font-family:Tahoma,Arial,sans-serif;background:#0b141a;color:#e9edef;margin:0;padding:24px}
    .card{max-width:760px;margin:0 auto 16px;background:#111b21;border-radius:16px;padding:22px;box-shadow:0 8px 30px rgba(0,0,0,.4)}
    h1{font-size:18px;margin:0 0 8px;color:#00a884}
    h2{font-size:15px;margin:0 0 10px;color:#00a884}
    #status{font-size:14px;margin-bottom:14px;color:#ccc}
    img{display:block;margin:0 auto;border-radius:12px;background:#fff;padding:8px}
    table{width:100%;border-collapse:collapse;margin-top:12px;font-size:13px}
    th,td{padding:8px 10px;text-align:right;border-bottom:1px solid #222d34}
    th{color:#00a884}
    .jid{direction:ltr;font-family:monospace;color:#7ab6ff;cursor:pointer}
    .jid:hover{text-decoration:underline}
    .hint{font-size:12px;color:#888;margin-top:10px;line-height:1.8}
    .setup{background:#0d1f1a;border:1px solid #12503f;border-radius:12px;padding:14px;margin-top:14px}
    .row{display:flex;align-items:center;gap:8px;margin:8px 0;flex-wrap:wrap}
    .lbl{font-size:12px;color:#8fa;margin-left:4px;width:110px}
    code{direction:ltr;font-family:monospace;font-size:12px;background:#071511;color:#7ab6ff;padding:6px 10px;border-radius:8px;flex:1;word-break:break-all}
    button.cp{background:#00a884;color:#04120d;border:0;border-radius:8px;padding:6px 12px;font-weight:bold;cursor:pointer}
    button.tst{background:transparent;color:#00a884;border:1px solid #00a884;border-radius:8px;padding:4px 10px;cursor:pointer;font-size:12px}
    .ok{color:#00d9a5}.err{color:#ff6b6b}
  </style></head><body>
  <div class="card">
    <h1>🔎 WhatsApp Gateway — ربط الجروبات بالموقع</h1>
    <div id="status"></div>
    <div id="qr"></div>
    <div id="required"></div>
    <div id="groups"></div>
    <p class="hint">اضغط على أي JID لنسخه · زر «تجربة» يبعت رسالة اختبار للجروب ده فوراً ·
    الرقم المربوط هو اللي هيبعت رسايل المهام · الأداة لا تقرأ محادثاتك</p>
  </div>
  <div class="card">
    <h2>⚙️ إعدادات الموقع (Settings)</h2>
    <div class="setup">
      <div class="row"><span class="lbl">Webhook URL</span><code id="wbUrl">…</code><button class="cp" onclick="cp('wbUrl')">نسخ</button></div>
      <div class="row"><span class="lbl">API Key</span><code id="apiKey">…</code><button class="cp" onclick="cp('apiKey')">نسخ</button></div>
      <p class="hint">الصقهم في الموقع: <b>Settings ← تكامل n8n / WhatsApp</b> ثم «حفظ وتفعيل»
      (ومتحددش Dry-Run) — وبعدها أي <b>Send Task</b> هيبعت رسالة حقيقية للجروبات المحددة فقط.</p>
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
              (r.jid
                ? '<span class="jid" onclick="navigator.clipboard.writeText(\''+r.jid+'\');this.style.color=\'#00d9a5\'">'+r.jid+'</span>'
                : '<span style="color:#c88">هيظهر بعد مسح الـ QR والانضمام التلقائي</span>')+
              '</td></tr>').join('') + '</table>';
        }
        if(s.groups && s.groups.length){
          document.getElementById('groups').innerHTML =
            '<table><tr><th>اسم الجروب</th><th>JID (اضغط للنسخ)</th><th></th></tr>' +
            s.groups.map((g,i)=>'<tr><td>'+g.name+'</td>'+
              '<td class="jid" onclick="navigator.clipboard.writeText(\''+g.jid+'\');this.style.color=\\'#00d9a5\\'">'+g.jid+'</td>'+
              '<td><button class="tst" id="t'+i+'" onclick="testSend(\\''+g.jid+'\\','+i+')">تجربة</button></td></tr>').join('') +
            '</table>';
        }
      }catch(e){}
    }
    function cp(id){ navigator.clipboard.writeText(document.getElementById(id).textContent); }
    async function testSend(jid,i){
      const b=document.getElementById('t'+i); b.textContent='…';
      try{
        const r=await fetch('/send',{method:'POST',headers:{'Content-Type':'application/json','X-Api-Key':document.getElementById('apiKey').textContent},
          body:JSON.stringify({group:{wa_target_id:jid},message:'✅ رسالة تجريبية من CTPM — الربط شغال'})});
        const j=await r.json();
        b.textContent=j.ok?'تم ✓':'فشل'; b.className=j.ok?'tst ok':'tst err';
        if(!j.ok) alert('فشل: '+(j.error||r.status));
      }catch(e){ b.textContent='فشل'; alert('فشل: '+e.message); }
      setTimeout(()=>{b.textContent='تجربة';b.className='tst';},3000);
    }
    tick(); setInterval(tick, 3000);
  </script></body></html>`);
});

app.listen(PORT, '0.0.0.0', () => console.log(`[wa] Gateway + JID Finder on :${PORT}`));
