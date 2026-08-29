/**
 * WhatsApp Group JID Finder — يربط رقم واتساب (QR) ويعرض كل الجروبات بالـ JIDs
 * للقراءة فقط (سرد الجروبات) — لا يرسل أي رسائل.
 * الاستخدام المستهدف: تجيب الـ JID وتحطه في WhatsApp Target ID بتاع كل Group.
 */
const express = require('express');
const fs = require('fs');
const path = require('path');
const { Client, LocalAuth } = require('whatsapp-web.js');
const QRCode = require('qrcode');

const PORT = 3978;
const app = express();

let qrDataUrl = null;
let status = '⏳ جارٍ التشغيل…';
let groups = [];

const client = new Client({
  authStrategy: new LocalAuth({ dataPath: path.join(__dirname, '.wwebjs_auth') }),
  puppeteer: {
    executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    args: ['--no-sandbox', '----disable-setuid-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
  },
});

client.on('qr', async (qr) => {
  qrDataUrl = await QRCode.toDataURL(qr, { width: 340, margin: 1 });
  status = '📱 اسحب الـ QR من الواتساب (الإعدادات ← الأجهزة المرتبطة ← ربط جهاز)';
  console.log('[wa] QR ready — waiting for scan');
});

client.on('ready', async () => {
  status = '✅ تم الربط! جارٍ قراءة الجروبات…';
  qrDataUrl = null;
  console.log('[wa] client ready — fetching groups');
  try {
    const chats = await client.getChats();
    groups = chats
      .filter((c) => c.isGroup)
      .map((c) => ({ name: c.name || '(بدون اسم)', jid: c.id._serialized }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    fs.writeFileSync(path.join(__dirname, 'groups.json'), JSON.stringify(groups, null, 2));
    status = `✅ تم! ${groups.length} جروب — انسخ الـ JID بتاع كل مجموعة`;
    console.log(`[wa] ${groups.length} groups saved to groups.json`);
  } catch (e) {
    status = '❌ خطأ في قراءة الجروبات: ' + e.message;
  }
});

client.on('auth_failure', () => {
  status = '❌ فشل الربط — حدّث الصفحة وجرب مسح QR جديد';
});

client.on('disconnected', () => {
  if (groups.length === 0) status = '⚠️ انقطع الاتصال — حدّث الصفحة وامسح الـ QR من جديد';
});

client.initialize();

app.get('/state', (req, res) => {
  res.json({ status, qr: qrDataUrl, count: groups.length, groups });
});

app.get('/', (req, res) => {
  res.send(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>WhatsApp Group JID Finder</title>
  <style>
    body{font-family:Tahoma,Arial,sans-serif;background:#0b141a;color:#e9edef;margin:0;padding:24px;}
    .card{max-width:720px;margin:0 auto;background:#111b21;border-radius:16px;padding:24px;box-shadow:0 8px 30px rgba(0,0,0,.4)}
    h1{font-size:18px;margin:0 0 8px;color:#00a884}
    #status{font-size:14px;margin-bottom:16px;color:#ccc}
    img{display:block;margin:0 auto;border-radius:12px;background:#fff;padding:8px}
    table{width:100%;border-collapse:collapse;margin-top:12px;font-size:13px}
    th,td{padding:8px 10px;text-align:right;border-bottom:1px solid #222d34}
    th{color:#00a884}
    .jid{direction:ltr;font-family:monospace;color:#7ab6ff;cursor:pointer}
    .jid:hover{text-decoration:underline}
    .hint{font-size:12px;color:#888;margin-top:10px;line-height:1.7}
  </style></head><body>
  <div class="card">
    <h1>🔎 WhatsApp Group JID Finder</h1>
    <div id="status"></div>
    <div id="qr"></div>
    <div id="groups"></div>
    <p class="hint">اضغط على أي JID لنسخه تلقائياً · الأداة تقرأ الجروبات فقط ولا ترسل شيئاً ·
    الرقم المستخدم في المسح لازم يكون عضواً في الجروبات اللي عايز تشوفها</p>
  </div>
  <script>
    async function tick(){
      try{
        const s = await (await fetch('/state')).json();
        document.getElementById('status').textContent = s.status;
        document.getElementById('qr').innerHTML = s.qr ? '<img src="'+s.qr+'" alt="QR" width="300"/>' : '';
        if(s.groups && s.groups.length){
          document.getElementById('groups').innerHTML =
            '<table><tr><th>اسم الجروب</th><th>JID (اضغط للنسخ)</th></tr>' +
            s.groups.map(g => '<tr><td>'+g.name+'</td><td class="jid" onclick="navigator.clipboard.writeText(\''+g.jid+'\');this.style.color=\\'#00d9a5\\'">'+g.jid+'</td></tr>').join('') +
            '</table>';
        }
      }catch(e){}
    }
    tick(); setInterval(tick, 3000);
  </script></body></html>`);
});

app.listen(PORT, '0.0.0.0', () => console.log(`[wa] JID Finder page on :${PORT}`));
