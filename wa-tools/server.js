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

const PORT = Number(process.env.PORT) || 3978;   // Render بيحقن PORT — والـ 3978 fallback محلي
const app = express();
app.use(express.json({ limit: '1mb' }));

// ============================================================
// Media Committee | 2026–27 — المجموعات الثمانية الجديدة
// ------------------------------------------------------------
// ⚠️ املأ link أو jid لكل مجموعة قبل النشر — المجموعة اللي الاتنين فاضيين
//    عندها الإرسال هيفشل بوضوح (Fail Closed) بدل ما يروح لجروب غلط.
// ============================================================
const COMMUNITY_NAME = 'Media Committee | 2026–27';
// الـ JIDs مثبّتة من اقتران فعلي برقم الإرسال في 2026-10-17 (كود اقتران بدل الـ QR).
// وجودها هنا = البوابة تعرف أهدافها حتى قبل groupFetchAllParticipating()،
// والتوجيه يفضل ثابت بالـ JID مش بالاسم. الاكتشاف بالاسم فضل شغال كتحقق.
// Override بيئي (للأسوار/اختبارات): WA_INITIAL_JIDS='{"Design Team":"...@g.us"}'
// أو WA_INITIAL_JIDS='{}' لتصفير التثبيت والرجوع للاكتشاف بالاسم فقط.
const PINNED_JIDS = {
  'Media Team \u2014 General': '120363415591852649@g.us',
  'Design Team':          '120363431732086783@g.us',
  'Photography':          '120363412236035328@g.us',
  'Media Management':     '120363431079547736@g.us',
  'Video & Motion':       '120363430619328963@g.us',
  'On-Camera Team':       '120363411949423165@g.us',
  'Creative & Ideas':     '120363430577070774@g.us',
  'Content Team':         '120363431423561409@g.us',
};
// ------------------------------------------------------------
// 🧠 مخزن الجلسة في Neon (اختياري): CREDS_DB_URL
// بيحفظ جلسة .baileys_auth في جدول wa_creds — فأي استضافة تقدر تموت أو
// تتعملها restart وترجع تدخل لوحدها من غير QR ولا كود اقتران جديد.
// الأمان: الدور wa_creds_role مسموح له بجدول wa_creds بس (migration 0007).
// ------------------------------------------------------------
const CREDS_DB_URL = process.env.CREDS_DB_URL || '';
const CREDS_DIR = path.join(__dirname, '.baileys_auth');
let _pg = null;
async function credsDb() {
  if (!CREDS_DB_URL) return null;
  if (_pg) return _pg;
  const mod = await import('pg');
  const pg = mod.default || mod;
  _pg = new pg.Client({ connectionString: CREDS_DB_URL, ssl: { rejectUnauthorized: false } });
  await _pg.connect();
  return _pg;
}
async function credsDownload() {
  if (!CREDS_DB_URL) return 0;
  try {
    const c = await credsDb();
    const r = await c.query('select id, data from wa_creds');
    for (const row of r.rows) {
      const fp = path.join(CREDS_DIR, row.id);
      fs.mkdirSync(path.dirname(fp), { recursive: true });
      fs.writeFileSync(fp, Buffer.from(row.data, 'base64'));
    }
    if (r.rows.length) console.log(`[wa] 🧠 استرجعت الجلسة من Neon (${r.rows.length} ملف) — دخول من غير QR`);
    return r.rows.length;
  } catch (e) { console.log('[wa] ⚠️ credsDownload:', e.message); return 0; }
}
async function credsUpload() {
  if (!CREDS_DB_URL) return;
  try {
    const c = await credsDb();
    if (!fs.existsSync(CREDS_DIR)) return;
    for (const f of fs.readdirSync(CREDS_DIR)) {
      const fp = path.join(CREDS_DIR, f);
      if (!fs.statSync(fp).isFile()) continue;
      const data = fs.readFileSync(fp).toString('base64');
      await c.query(
        'insert into wa_creds (id, data, updated_at) values ($1,$2,now()) on conflict (id) do update set data = $2, updated_at = now()',
        [f, data],
      );
    }
  } catch (e) { console.log('[wa] ⚠️ credsUpload:', e.message); }
}

let INITIAL_JIDS = PINNED_JIDS;
if (process.env.WA_INITIAL_JIDS !== undefined) {
  try {
    INITIAL_JIDS = JSON.parse(process.env.WA_INITIAL_JIDS);
    console.log(`[wa] WA_INITIAL_JIDS: تثبيت مُ_override بـ ${Object.keys(INITIAL_JIDS).length} JID من البيئة`);
  } catch (e) {
    console.log('[wa] ⚠️ WA_INITIAL_JIDS مش JSON صالح — هنستخدم التثبيت الافتراضي');
  }
}
const GROUPS = [
  { name: 'Media Team \u2014 General', link: '', jid: INITIAL_JIDS['Media Team \u2014 General'] || null },
  { name: 'Design Team',          link: '', jid: INITIAL_JIDS['Design Team'] || null },
  { name: 'Photography',          link: '', jid: INITIAL_JIDS['Photography'] || null },
  { name: 'Media Management',     link: '', jid: INITIAL_JIDS['Media Management'] || null },
  { name: 'Video & Motion',       link: '', jid: INITIAL_JIDS['Video & Motion'] || null },
  { name: 'On-Camera Team',       link: '', jid: INITIAL_JIDS['On-Camera Team'] || null },
  { name: 'Creative & Ideas',     link: '', jid: INITIAL_JIDS['Creative & Ideas'] || null },
  { name: 'Content Team',         link: '', jid: INITIAL_JIDS['Content Team'] || null },
];

// ------------------------------------------------------------
// 🚫 قائمة الحظر — جروبات الـ Media Community القديمة
// أي رسالة هدفها واحد من دول تُرفض بـ 403 مهما حصل.
// ده الضمان إن تغيير الاسم في المنصة مستحيل يوجّه مهمة للجروب القديم.
// لا تحذف هذه القائمة حتى بعد اكتمال الانتقال.
// ------------------------------------------------------------
const LEGACY_BLOCKED_JIDS = [
  '120363408540676681@g.us', // Graphic Design (قديم)
  '120363426494659715@g.us', // Video Editing (قديم)
  '120363424659242813@g.us', // Media Coverage and Photography (قديم)
  '120363424311439802@g.us', // Media Core Team (قديم)
  '120363405744712790@g.us', // Social Media Management and Content creation (قديم)
];
const isValidGroupJid = (t) => typeof t === 'string' && /^\d{10,25}@g\.us$/.test(t.trim());
const isUsableJid = (t) => isValidGroupJid(t) && !LEGACY_BLOCKED_JIDS.includes(t.trim());

// روابط الدعوة — مشتقة من GROUPS (الفارغ بيتجاهل في الانضمام)
const INVITE_LINKS = GROUPS.filter((g) => g.link).map((g) => ({ name: g.name, link: g.link }));
const codeOf = (link) => link.split('/').pop().split('?')[0].trim();

// ---- API Key ----
const API_KEY_FILE = path.join(__dirname, '.api-key');
let apiKey;
if (fs.existsSync(API_KEY_FILE)) apiKey = fs.readFileSync(API_KEY_FILE, 'utf8').trim();
else { apiKey = crypto.randomBytes(16).toString('hex'); fs.writeFileSync(API_KEY_FILE, apiKey); }

// ============================================================
// 🔐 إعدادات الأمان والخصوصية
// ------------------------------------------------------------
// كل القيم من متغيرات البيئة (Railway ← Variables). من غير ما تحطّ حاجة
// البوابة بتولّد أسرار عشوائية وتحفظها محليًا — مش بتفضل مفتوحة.
// ============================================================
const readSecretFile = (file) => {
  const p = path.join(__dirname, file);
  try {
    if (fs.existsSync(p)) {
      const v = fs.readFileSync(p, 'utf8').trim();
      if (v) return v;
    }
  } catch (e) { /* نتجاهل ونولّد جديد */ }
  const v = crypto.randomBytes(24).toString('hex');
  try { fs.writeFileSync(p, v, { mode: 0o600 }); } catch (e) { /* */ }
  return v;
};

/** توكن أدمن البوابة — مطلوب لـ /bind ولكشف الأسماء والـ JIDs الكاملة في /state */
const ADMIN_TOKEN = (process.env.WA_ADMIN_TOKEN || '').trim() || readSecretFile('.gw-admin-token');

/** نطاقات الموقع المسموح لها تستدعي /site-send من المتصفح */
const ALLOWED_ORIGINS = (process.env.WA_ALLOWED_ORIGINS || '')
  .split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);

/**
 * وضع التشغيل:
 *  - oneshot (الافتراضي — الأعلى خصوصية): يربط، يستخرج الـ JIDs، ثم يفصل الربط
 *    نهائيًا ويمسح الجلسة. رقمك **ما يفضلش ظاهر كجهاز مرتبط** في واتساب.
 *  - persist: يفضل مربوط للإرسال المستمر. استخدمه فقط لو الإرسال مطلوب فورًا
 *    قبل اكتمال الاستخراج — ويفضّل برقم مخصص مش رقمك الشخصي.
 */
const WA_MODE = (process.env.WA_MODE || 'oneshot').trim().toLowerCase();
const PERSIST_MODE = WA_MODE === 'persist';

/** في وضع persist: فصل تلقائي بعد فترة خمول (دقائق) — 0 = من غير فصل */
const IDLE_LOGOUT_MIN = Number(process.env.WA_IDLE_LOGOUT_MIN || 30);

/** حدود الإرسال */
const RATE_WINDOW_MS = 5 * 60 * 1000;
const RATE_MAX_PER_WINDOW = Number(process.env.WA_RATE_MAX_PER_WINDOW || 15);
const PER_TARGET_COOLDOWN_MS = Number(process.env.WA_PER_TARGET_COOLDOWN_MS || 30000);
const MAX_PER_TARGET_PER_DAY = Number(process.env.WA_MAX_PER_TARGET_PER_DAY || 60);

/** اسم نطاق الموقع المسموح به (للتحقق من Origin) */
const isAllowedOrigin = (origin) => {
  if (!origin) return false;
  if (!ALLOWED_ORIGINS.length) return false;   // Fail closed — مفيش قائمة = مفيش سماح
  return ALLOWED_ORIGINS.some((o) => origin === o || origin.startsWith(`${o}/`));
};

/** قناع لإخفاء الأسماء والـ JIDs عن أي حد من غير توكن الأدمن */
const maskJid = (j) => (j ? `${String(j).slice(0, 6)}…${String(j).slice(-6)}` : null);
const maskName = (n) => (n ? `${String(n).slice(0, 2)}${'•'.repeat(Math.max(3, Math.min(10, String(n).length - 2)))}` : n);

let qrDataUrl = null;
let status = '⏳ جارٍ التشغيل…';
let waConnected = false;     // السوكت متصل بسيرفرات واتساب (سواء مسجّل دخول أو لسه)
let pairingCode = null;      // آخر كود اقتران صدر
let pairingBusy = false;
let groups = [];            // [{name, jid}] — كل جروبات الرقم (لا تُكشف من غير توكن)
let inviteResults = [];     // [{name, jid, actualName, manual}]
let isReady = false;
let sock = null;
let lastActivityAt = Date.now();   // لعدّاد الخمول في وضع persist
const perTargetDay = {};           // jid -> { day, count }

// النتائج المحفوظة دايمة — تفضل بعد فصل الربط وإعادة التشغيل
// 🛡️ عند الإقلاع: أي JID قديم من الموسم الماضي بيتشحط، وأي مجموعة مش من
//    الكوميونيتي الحالي بتتشال — والقائمة بتترجع مبنية على GROUPS المعتمدة.
const GROUP_NAMES = GROUPS.map((g) => g.name);
try {
  if (fs.existsSync(path.join(__dirname, 'required.json'))) {
    const persisted = JSON.parse(fs.readFileSync(path.join(__dirname, 'required.json'), 'utf8'));
    const droppedOld = persisted.filter((r) => r?.jid && LEGACY_BLOCKED_JIDS.includes(r.jid));
    const droppedForeign = persisted.filter((r) => !GROUP_NAMES.includes(r?.name));
    if (droppedOld.length || droppedForeign.length) {
      console.log(`[wa] 🛡️ تنظيف required.json — استُبعد ${droppedOld.length} JID قديم`
        + (droppedOld.length ? ` (${droppedOld.map((d) => d.name).join(', ')})` : '')
        + ` و${droppedForeign.length} مدخل لمجموعة خارج الكوميونيتي الحالي`);
    }
    const byName = new Map(
      persisted
        .filter((r) => GROUP_NAMES.includes(r?.name))
        .map((r) => [r.name, {
          jid: isUsableJid(r?.jid) ? r.jid.trim() : null,
          manual: r?.manual === true,
        }]),
    );
    inviteResults = GROUPS.map((g) => {
      const kept = byName.get(g.name);
      const seeded = isUsableJid(g.jid) ? g.jid.trim() : null;
      return {
        name: g.name,
        jid: kept?.jid ?? seeded,
        manual: kept?.manual === true,
        actualName: null,
      };
    });
    fs.writeFileSync(path.join(__dirname, 'required.json'), JSON.stringify(inviteResults, null, 2));
  }
} catch (e) { /* تبدأ من جديد */ }

// بذرة الجروبات الثابتة — من GROUPS الجديدة فقط (مستخرجة مسبقًا من روابط الدعوة)
// تضمن عمل درع الإرسال على أي نشر نظيف، ولا تحتوي أي JID من الموسم القديم
const JID_SEED = GROUPS.filter((g) => g.jid).map((g) => ({ name: g.name, jid: g.jid }));
if (!inviteResults.length) {
  inviteResults = GROUPS.map((g) => ({
    name: g.name,
    jid: isUsableJid(g.jid) ? g.jid.trim() : null,
    manual: false,
    actualName: null,
  }));
}

// 🛡️ مشتقّة دايمًا من GROUPS المعتمدة (مش من required.json القديم) —
//    فالبوابة مستحيل تعتبر نفسها «جاهزة» ومجموعات الكوميونيتي الحالي لسه ناقصة.
const resolvedCount = () => inviteResults.filter((r) => isUsableJid(r.jid)).length;
const allGroupsResolved = () => GROUPS.every((g) => {
  const r = inviteResults.find((x) => x.name === g.name);
  return !!(r && isUsableJid(r.jid));
});
const getOneShotDone = () => GROUPS.length > 0 && allGroupsResolved();
let oneShotDone = getOneShotDone();

async function startSock() {
  await credsDownload();   // 🧠 لو فيه جلسة محفوظة في Neon — ارجع بيها قبل ما نطلب QR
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
    if (connection === 'open') { waConnected = true; credsUpload(); }
    if (connection === 'close') { waConnected = false; pairingCode = null; }
    if (qr) {
      waConnected = true;   // وجود QR = السوكت متصل ومنتظر الاقتران
      qrDataUrl = await QRCode.toDataURL(qr, { width: 340, margin: 1 });
      status = getOneShotDone()
        ? '📤 وضع الإرسال: امسح الـ QR برقم مخصص للمجتمع (مش حسابك الشخصي) — يظل متصلاً لإيصال إشعارات المهام تلقائياً'
        : '📱 اسحب الـ QR من الواتساب (الإعدادات ← الأجهزة المرتبطة ← ربط جهاز)';
    }
    if (connection === 'open') {
      isReady = true;
      qrDataUrl = null;
      lastActivityAt = Date.now();

      // 🔎 تجديد قائمة الجروبات دايمًا عند الربط — حتى لو كل المجموعات محلولة.
      //    ده اللي بيخلي الاكتشاف التلقائي يشتغل من غير ما تعرف الـ JIDs beforehand،
      //    وبيكشف أي جروب اتغيّر اسمه على واتساب.
      const allDone = getOneShotDone();
      status = '✅ تم الربط! جارٍ جلب المجموعات وحلّ الـ JIDs بالاسم…';
      try { await refreshGroups(); } catch (e) { console.log('[wa] refresh on open failed:', e.message); }

      if (!PERSIST_MODE && !allGroupsResolved()) {
        // وضع الخصوصية: كمّل الاستخراج ثم افصل الربط نهائيًا
        status = '✅ تم الربط! جارٍ استخراج الجروبات ثم سيُلغى الربط تلقائياً…';
        oneShotFlow();
        return;
      }
      status = allGroupsResolved()
        ? `🟢 ${COMMUNITY_NAME} — رقم الإرسال متصل وكل المجموعات الـ${GROUPS.length} جاهزة. أي Send Task يوصل لجروبه الجديد تلقائياً`
        : `🟢 متصل — متبقّي ${GROUPS.length - resolvedCount()} من ${GROUPS.length} مجموعات. اربطها يدويًا عبر POST /bind`;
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
  // 1) كل الجروبات اللي الرقم عضو فيها (بتتحديث من واتساب عند كل محاولة)
  try {
    const all = await sock.groupFetchAllParticipating();
    groups = Object.values(all)
      .map((g) => ({ name: (g.subject || '(بدون اسم)').trim(), jid: g.id }))
      .filter((g) => !LEGACY_BLOCKED_JIDS.includes(g.jid))   // 🛡️ جروبات الموسم القديم خارج الحساب تمامًا
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    fs.writeFileSync(path.join(__dirname, 'groups.json'), JSON.stringify(groups, null, 2));
  } catch (e) {
    console.log('[wa] groupFetch error:', e.message);
  }

  // 2) الاكتشاف التلقائي بالاسم — مطابقة تامة وغير غامضة فقط
  //    🔒 القواعد اللي تمنع الرجوع لجروب قديم أو الربط بجروب غلط:
  //       أ) الربط اليدوي (manual) مقدَّم دايمًا ولا يُستبدل تلقائيًا
  //       ب) مطابقة تامة بالاسم بعد التطبيع (مسافات/حالة أحرف) — مفيش تطابق جزئي
  //       ج) لو أكتر من جروب بنفس الاسم → لا يُربط (غامض) ويُبلَّغ للمشرف
  //       د) أي JID من قائمة الحظر القديمة مرفوض قطعًا
  const norm = (x) => String(x || '').trim().toLowerCase().replace(/\s+/g, ' ');
  inviteResults = GROUPS.map((g) => {
    const prev = inviteResults.find((r) => r.name === g.name);
    // (أ) الربط اليدوي مقدَّم
    if (prev?.manual && isUsableJid(prev.jid)) {
      return { name: g.name, jid: prev.jid.trim(), manual: true, actualName: prev.actualName ?? null };
    }
    let jid = isUsableJid(prev?.jid) ? prev.jid.trim() : null;
    if (!jid && isUsableJid(g.jid)) jid = g.jid.trim();       // من البذرة الجديدة في الكود
    let actualName = null;
    if (!jid) {
      const matches = groups.filter((x) => norm(x.name) === norm(g.name));
      if (matches.length === 1) { jid = matches[0].jid; actualName = matches[0].name; }
      else if (matches.length > 1) {
        console.warn(`[wa] ⚠️ «${g.name}» مطابق لـ ${matches.length} جروبات — لا يمكن الربط تلقائيًا. استخدم POST /bind`);
      }
    }
    return { name: g.name, jid, manual: prev?.manual === true, actualName };
  });

  oneShotDone = getOneShotDone();
  const remaining = GROUPS.length - resolvedCount();
  status = remaining === 0
    ? `✅ كل مجموعات ${COMMUNITY_NAME} جاهزة (${GROUPS.length})!`
    : `✅ مربوط — ${groups.length} جروب متاح، ومتبقّي ${remaining} من ${GROUPS.length} (ربط يدوي: POST /bind)`;
  persistRequired();

  // 3) محاولة انضمام للمفقودين من روابط الدعوة (بيفشل بهدوء لو الرقم عضو أصلاً)
  for (const g of GROUPS) {
    if (!g.link) continue;   // مفيش رابط دعوة: الاكتشاف بالاسم أو الربط اليدوي
    const r = inviteResults.find((x) => x.name === g.name);
    if (r?.jid) continue;
    try {
      const jid = await sock.groupAcceptInvite(codeOf(g.link));
      if (isUsableJid(jid)) {
        inviteResults = inviteResults.map((x) => (x.name === g.name ? { ...x, jid } : x));
        console.log('[wa] joined', g.name, '->', jid);
      } else if (jid) {
        console.log('[wa] 🛡️ رابط دعوة رجّع JID قديم محظور — اترفض:', g.name, jid);
      }
    } catch (e) { /* عضو أصلاً أو الرابط محدود */ }
  }
}

/** حفظ النتائج — بتفضل بعد إعادة التشغيل، وبتتنضّف من القديم عند الإقلاع */
function persistRequired() {
  try {
    fs.writeFileSync(path.join(__dirname, 'required.json'), JSON.stringify(inviteResults, null, 2));
  } catch (e) { console.log('[wa] persist error:', e.message); }
}

/** فصل نهائي + مسح بيانات الجلسة من الديسك — رقمك مايفضلش جهاز مرتبط */
async function hardLogout(reason) {
  try { await sock.logout(); } catch (e) { try { sock.end(undefined); } catch (e2) { /* */ } }
  isReady = false;
  qrDataUrl = null;
  try { fs.rmSync(path.join(__dirname, '.baileys_auth'), { recursive: true, force: true }); } catch (e) { /* */ }
  oneShotDone = getOneShotDone();
  status = reason;
  console.log('[wa] 🔒 logout:', reason);
}

// في وضع persist: فصل تلقائي بعد فترة خمول — يقلّل مدة ظهور الرقم كجهاز مرتبط
if (PERSIST_MODE && IDLE_LOGOUT_MIN > 0) {
  setInterval(() => {
    if (isReady && Date.now() - lastActivityAt > IDLE_LOGOUT_MIN * 60 * 1000) {
      hardLogout(`🔒 فُصل الربط تلقائيًا بعد ${IDLE_LOGOUT_MIN} دقيقة خمول (خصوصية). امسح الـ QR للإرسال مجددًا.`);
    }
  }, 60 * 1000).unref();
}

// وضع الخصوصية: استخراج الـ JIDs ثم إلغاء الربط نهائياً ومسح الجلسة
async function oneShotFlow() {
  for (let attempt = 1; attempt <= 8 && isReady; attempt++) {
    try {
      await refreshGroups();
    } catch (e) { /* نكمل المحاولات */ }
    persistRequired();
    oneShotDone = getOneShotDone();
    const remaining = GROUPS.length - resolvedCount();
    if (remaining === 0) break;
    status = `✅ مربوط — باقي ${remaining} جروب (محاولة ${attempt}/8)… سيُلغى الربط تلقائياً بعد الاكتمال`;
    await new Promise((r) => setTimeout(r, 15000));
  }
  oneShotDone = getOneShotDone();
  const remaining = GROUPS.length - resolvedCount();
  // فصل نهائي + مسح الجلسة (الخصوصية أولاً) — النتائج محفوظة في required.json
  await hardLogout(remaining === 0
    ? `🔒 تم استخراج كل الـ JIDs لـ ${COMMUNITY_NAME} — وأُلغي ربط الحساب نهائياً. رقمك غير متصل بأي جهاز الآن.`
    : `🔒 أُلغي الربط — استُخرج ${GROUPS.length - remaining}/${GROUPS.length} ومحفوظة. للباقي: امسح الـ QR مرة أخرى أو اربطها عبر POST /bind.`);
  console.log('[wa] one-shot complete & logged out. remaining:', remaining);
}

startSock();

// ---- CORS ----
// 🔒 مش `*` — بيرد بالنطاق لو في قائمة السماح بس، وإلا مفيش ترويسة خالص.
function cors(req, res) {
  const origin = req.get('origin');
  if (origin && isAllowedOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Api-Key, X-Gateway-Token');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
}
app.options('/send', (req, res) => { cors(req, res); res.sendStatus(204); });

// ---- حماية مسارات الإدارة ----
const isAdminReq = (req) => {
  const t = (req.get('x-gateway-token') || req.query.token || '').trim();
  return !!t && t === ADMIN_TOKEN;
};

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
  // 2) 🚫 الحظر الصريح: جروبات الـ Media Community القديمة ممنوعة نهائيًا
  //    ده أول فحص — قبل القائمة البيضاء — عشان أي wa_target_id قديم في الداتابيز
  //    أو أي required.json قديم على الديسك يستحيل يوصّل رسالة.
  if (LEGACY_BLOCKED_JIDS.includes(target)) {
    return 'هدف محظور — ده جروب من الكوميونيتي القديم (Media Community). حدّث wa_target_id للمجموعة من صفحة Groups';
  }
  // 3) صيغة الـ JID: جروب واتساب فقط — مفيش أرقام أفراد
  if (!isValidGroupJid(target)) {
    return 'معرف جروب غير صالح — المتوقع صيغة 120363xxxxxxxxxxx@g.us';
  }
  // 4) الأهداف: مجموعات الكوميونيتي الحالي المستخرجة فقط — ممنوع أي رقم أو جروب خارجي
  const allowed = (inviteResults || []).filter((r) => isUsableJid(r.jid)).map((r) => r.jid.trim());
  if (!allowed.includes(target)) {
    return `هدف غير مسموح — المسموح فقط مجموعات ${COMMUNITY_NAME} المستخرجة في Settings`;
  }
  // 5) حدود الإرسال (قابلة للضبط من متغيرات البيئة)
  const now = Date.now();
  while (sendLog.length && now - sendLog[0] > RATE_WINDOW_MS) sendLog.shift();
  if (sendLog.length >= RATE_MAX_PER_WINDOW) return 'تجاوزت حد الإرسال المؤقت — حاول بعد دقائق';
  if (perTarget[target] && now - perTarget[target] < PER_TARGET_COOLDOWN_MS) {
    return `إشعار هذا الجروب أُرسل للتو — انتظر ${Math.round(PER_TARGET_COOLDOWN_MS / 1000)} ثانية`;
  }
  // 6) سقف يومي لكل جروب — يوقف أي إغراق لو اتسرّب مسار الإرسال
  const day = new Date().toISOString().slice(0, 10);
  const rec = perTargetDay[target];
  if (!rec || rec.day !== day) perTargetDay[target] = { day, count: 1 };
  else if (rec.count >= MAX_PER_TARGET_PER_DAY) return `تجاوزت الحد اليومي لهذا الجروب (${MAX_PER_TARGET_PER_DAY} رسالة)`;
  else rec.count += 1;
  return null;
}

// ---- الإرسال (دالة مشتركة) ----
async function handleSend(req, res, keyed) {
  if (keyed && req.header('x-api-key') !== apiKey) {
    return res.status(401).json({ ok: false, error: 'API Key غير صحيح' });
  }
  // 🔒 مسار الموقع (من غير مفتاح) مسموح فقط من نطاق المنصة المعتمد
  if (!keyed && !isAdminReq(req) && !isAllowedOrigin(req.get('origin') || req.get('referer'))) {
    console.log('[wa] BLOCKED origin:', req.get('origin') || req.get('referer') || '(none)');
    return res.status(403).json({ ok: false, error: 'مصدر الطلب غير مسموح — اضبط WA_ALLOWED_ORIGINS على نطاق المنصة' });
  }
  const grp = req.body?.group || {};
  let target = grp.wa_target_id || req.body?.wa_target_id || null;
  if (target) target = String(target).trim();
  const message = req.body?.message;
  if (!message) return res.status(400).json({ ok: false, error: 'لا يوجد message في الطلب' });

  // 🔎 الاكتشاف الآمن: لو الداتابيز لسه ما فيهاش wa_target_id، البوابة تستخدم
  //    الربط المستخرج من واتساب — بس بشروط صارمة:
  //      • مطابقة تامة بالاسم  • نتيجة واحدة غير غامضة  • مش من قائمة الحظر القديمة
  //      • والبوابة فعلًا شافت الجروب في قائمة جروباتها الحالية (مش قيمة قديمة من الديسك)
  //    ده بديل الـ fallback القديم اللي كان بيعمل تطابق جزئي ويسرّب للجروب القديم.
  let resolvedFrom = target ? 'database' : null;
  if (!target && grp.name) {
    const r = inviteResults.find((x) => x.name === grp.name);
    if (r && isUsableJid(r.jid)) {
      if (groups.some((x) => x.jid === r.jid)) {
        target = r.jid.trim();
        resolvedFrom = r.manual ? 'manual-bind' : 'auto-discovery';
      } else {
        return res.status(409).json({
          ok: false,
          error: `الربط المحفوظ لمجموعة "${grp.name}" لم يعد موجودًا في قائمة جروبات الرقم — أعد الربط (QR أو POST /bind)`,
        });
      }
    }
  }
  if (!target) {
    return res.status(400).json({
      ok: false,
      error: `مجموعة "${grp.name || '?'}" ليس لها wa_target_id ولم يُعثر على جروب واتساب مطابق لاسمها تمامًا — اربط الرقم (QR) أو استخدم POST /bind أو ضع الـ JID في Groups ← «تحديث Target». (لا يوجد تخمين بالاسم)`,
    });
  }
  if (LEGACY_BLOCKED_JIDS.includes(target)) {
    return res.status(403).json({
      ok: false,
      error: `مجموعة "${grp.name || '?'}" ما زالت مرتبطة بجروب الكوميونيتي القديم (${target}). حدّث الـ Target للجروب الجديد.`,
    });
  }
  if (!isValidGroupJid(target)) {
    return res.status(400).json({ ok: false, error: 'معرف جروب غير صالح — المتوقع صيغة 120363xxxxxxxxxxx@g.us' });
  }
  const violation = guardSend(target, message);
  if (violation) {
    console.log('[wa] BLOCKED:', violation, '| target:', target);
    return res.status(403).json({ ok: false, error: violation });
  }
  if (!isReady) return res.status(503).json({ ok: false, error: 'رقم الإرسال غير متصل — اربط الرقم من Settings' });
  sendLog.push(Date.now());
  perTarget[target] = Date.now();
  lastActivityAt = Date.now();
  try {
    await sock.sendMessage(target, { text: message });
    console.log(`[wa] sent → ${target} (via ${resolvedFrom})`);
    res.json({ ok: true, to: target, resolvedFrom });
  } catch (e) {
    console.error('[wa] send failed:', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
}

// /send : للمسار الخارجي (يتطلب المفتاح) — /site-send : للموقع (الحماية بالدرع)
app.post('/send', async (req, res) => { cors(req, res); return handleSend(req, res, true); });
app.post('/site-send', async (req, res) => { cors(req, res); return handleSend(req, res, false); });
app.options('/site-send', (req, res) => { cors(req, res); res.sendStatus(204); });

// 🔒 /state مكشوف للواجهة (عشان الـ QR وحالة الربط) لكن **من غير أسماء ولا JIDs**.
//    لكشف التفاصيل الكاملة لازم توكن الأدمن: X-Gateway-Token أو ?token=
app.get('/state', (req, res) => {
  cors(req, res);
  const admin = isAdminReq(req);
  const host = req.get('host') || `localhost:${PORT}`;
  const required = inviteResults.length
    ? inviteResults
    : GROUPS.map((g) => ({ name: g.name, jid: null, manual: false, actualName: null }));
  res.json({
    status,
    qr: qrDataUrl,
    isReady,
    senderLinked: isReady && getOneShotDone(),
    mode: PERSIST_MODE ? 'persist' : 'oneshot',
    community: admin ? COMMUNITY_NAME : null,
    count: admin ? groups.length : 0,
    resolved: resolvedCount(),
    total: GROUPS.length,
    // 🔒 قائمة جروبات الكوميونيتي القديم — بتتعرض للأدمن فقط عشان الـ API
    //    يستبعدها وهو بيربط الـ JIDs بالمجموعات (منع التسريب من طرف الداتابيز كمان)
    blocked: admin ? LEGACY_BLOCKED_JIDS : [],
    pairing: admin ? pairingCode : null,
    waConnected,
    groups: admin ? groups : [],
    required: admin
      ? required
      : required.map((r) => ({ name: maskName(r.name), jid: maskJid(r.jid), resolved: !!r.jid })),
    webhookUrl: admin ? `${req.protocol}://${host}/send` : null,
  });
});

// 🔗 POST /bind — ربط يدوي لمجموعة بجروب واتساب (محمي بتوكن الأدمن)
//    بيحلّ مشكلة تعارض الأسماء (مثلاً «Photography» موجود في الموسمين)
//    لأنك بتختار الـ JID بنفسك من قائمة الجروبات المكتشفة.
app.post('/bind', async (req, res) => {
  cors(req, res);
  if (!isAdminReq(req)) return res.status(401).json({ ok: false, error: 'توكن الأدمن مطلوب (X-Gateway-Token)' });
  const name = String(req.body?.name || '').trim();
  const jid = String(req.body?.jid || '').trim();
  if (!GROUP_NAMES.includes(name)) {
    return res.status(400).json({ ok: false, error: `مجموعة غير معروفة — المسموح: ${GROUP_NAMES.join(' | ')}` });
  }
  if (LEGACY_BLOCKED_JIDS.includes(jid)) {
    return res.status(403).json({ ok: false, error: 'ده JID من الكوميونيتي القديم — محظور نهائيًا' });
  }
  if (!isValidGroupJid(jid)) {
    return res.status(400).json({ ok: false, error: 'صيغة JID غير صالحة — المتوقع 120363xxxxxxxxxxx@g.us' });
  }
  const known = groups.find((g) => g.jid === jid);
  if (!known) {
    return res.status(409).json({
      ok: false,
      error: 'الـ JID ده مش من جروبات الرقم الحالية — اربط الرقم (QR) الأول ثم أعد المحاولة',
    });
  }
  const before = (inviteResults.find((r) => r.name === name) || {}).jid || null;
  inviteResults = inviteResults.map((r) => (r.name === name
    ? { ...r, jid, manual: true, actualName: known.name }
    : r));
  persistRequired();
  oneShotDone = getOneShotDone();
  console.log(`[wa] 🔗 bind ${name}: ${before || '(none)'} → ${jid}`);
  res.json({ ok: true, name, jid, actualName: known.name, resolved: resolvedCount(), total: GROUPS.length });
});

// 🔑 POST /pairing-code — كود اقتران بدل الـ QR (موثوق أكتر من سيرفرات/داتاسنتر)
//    واتساب بيرفض سكان الـ QR أحيانًا من IPs مش residential («Can't link new devices
//    right now») — طريقة الكود بتتجاوز ده: بتكتب الكود في الهاتف بدل ما تمسح صورة.
app.post('/pairing-code', async (req, res) => {
  cors(req, res);
  if (!isAdminReq(req)) return res.status(401).json({ ok: false, error: 'توكن الأدمن مطلوب (X-Gateway-Token)' });
  const phone = String(req.body?.phone || '').replace(/[^\d]/g, '');
  if (!/^\d{10,15}$/.test(phone)) {
    return res.status(400).json({
      ok: false,
      error: 'اكتب الرقم بالصيغة الدولية من غير + ولا مسافات — مثال: 201012345678',
    });
  }
  if (pairingBusy) return res.status(429).json({ ok: false, error: 'فيه طلب اقتران شغال دلوقتي — استنى ثواني' });
  // استنى السوكت يوصل (لغاية 20 ثانية)
  for (let i = 0; i < 40 && !waConnected; i++) await new Promise((r) => setTimeout(r, 500));
  if (!waConnected || !sock) {
    return res.status(503).json({ ok: false, error: 'البوابة لسه موصلة بسيرفرات واتساب — حاول بعد شوية' });
  }
  pairingBusy = true;
  try {
    const code = await sock.requestPairingCode(phone);
    pairingCode = code;
    status = `🔑 كود الاقتران: ${code} — اكتبه في واتساب (Link with phone number)`;
    console.log('[wa] 🔑 pairing code issued for', phone.replace(/\d(?=\d{4})/g, '•'));
    res.json({ ok: true, code, formatted: `${code.slice(0, 4)}-${code.slice(4)}` });
  } catch (e) {
    console.log('[wa] pairing error:', e.message);
    res.status(500).json({ ok: false, error: `واتساب رفض إصدار الكود: ${e.message}` });
  } finally {
    pairingBusy = false;
  }
});

// 🧹 DELETE /bind/:name — فكّ الربط اليدوي (محمي بتوكن الأدمن)
app.delete('/bind/:name', (req, res) => {
  cors(req, res);
  if (!isAdminReq(req)) return res.status(401).json({ ok: false, error: 'توكن الأدمن مطلوب (X-Gateway-Token)' });
  const name = String(req.params.name || '').trim();
  if (!GROUP_NAMES.includes(name)) return res.status(400).json({ ok: false, error: 'مجموعة غير معروفة' });
  inviteResults = inviteResults.map((r) => (r.name === name ? { ...r, jid: null, manual: false, actualName: null } : r));
  persistRequired();
  oneShotDone = getOneShotDone();
  res.json({ ok: true, name, jid: null });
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
    <p class="hint" style="margin-top:-6px">الكوميونيتي الحالي: <b>${COMMUNITY_NAME}</b> — ${GROUPS.length} مجموعات ·
    🚫 جروبات الكوميونيتي القديم محظورة نهائياً من الإرسال</p>
    <div id="status"></div><div id="qr"></div><div id="required"></div><div id="groups"></div>
    <p class="hint">الرقم المربوط هو اللي هيبعت رسايل المهام · البوابة بتجيب كل جروبات الرقم
    وبتحلّ الـ JID لكل مجموعة <b>بالمطابقة التامة لاسمها</b> — من غير ما تعرف الـ JIDs مسبقاً ·
    لو مجموعة ظهر لها <b>jid: null</b> فمعناه إنها لسه متحلّتش (تعارض أسماء أو الجروب مش موجود)
    والإرسال عليها هيُرفض بخطأ واضح بدل ما يروح لجروب غلط ·
    🔒 الأسماء والـ JIDs <b>مُقنّعة</b> من غير توكن الأدمن — افتح الصفحة بـ
    <code dir="ltr">?token=…</code> عشان تشوفها</p>
    <div class="card" style="margin-top:12px">
      <h2>🔑 الربط بكود الاقتران (بديل الـ QR — أوثق من السيرفرات)</h2>
      <p class="hint" style="margin-bottom:8px">واتساب بيرفض سكان الـ QR أحيانًا من IPs الداتاسنتر
      («Can't link new devices right now»). الطريقة دي بتتخطاه: اكتب رقمك بالصيغة الدولية
      (من غير +) وهنديك كود من 8 خانات تدخله في واتساب ← الأجهزة المرتبطة ←
      <b>Link with phone number instead</b>.</p>
      <p><input id="ph" dir="ltr" placeholder="201xxxxxxxxx" style="padding:6px 10px;border:1px solid #444;border-radius:8px;background:#111;color:#eee;font-family:monospace">
      <button class="cp" style="margin-right:6px" onclick="getPc()">اطلب الكود</button></p>
      <p id="pcOut" class="jid" style="font-size:16px;margin-top:8px"></p>
    </div>
    <script>
    async function getPc(){
      const out=document.getElementById('pcOut');
      out.textContent='⏳ جارٍ الطلب…';
      const t=new URLSearchParams(location.search).get('token')||'';
      try{
        const r=await fetch('/pairing-code',{method:'POST',
          headers:{'Content-Type':'application/json','X-Gateway-Token':t},
          body:JSON.stringify({phone:document.getElementById('ph').value})});
        const j=await r.json().catch(()=>({}));
        out.textContent=j.ok?('✅ الكود: '+j.formatted+'  — صالح لدقايق قليلة'):('❌ '+(j.error||'فشل'));
      }catch(e){ out.textContent='❌ '+e.message; }
    }
    </script>
    <p class="hint">الربط اليدوي عند تعارض الأسماء:
    <code dir="ltr">curl -X POST $HOST/bind -H 'Content-Type: application/json' -H 'X-Gateway-Token: …' -d '{"name":"Photography","jid":"120363…@g.us"}'</code></p>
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

if (CREDS_DB_URL) setInterval(() => { credsUpload(); }, 45_000);   // 🧠 مزامنة الجلسة كل 45 ثانية

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[wa] Baileys Gateway on :${PORT}`);
  console.log(`[wa] الكوميونيتي: ${COMMUNITY_NAME} — ${GROUPS.length} مجموعات`);
  console.log(`[wa] الوضع: ${PERSIST_MODE ? 'persist (ربط دائم)' : `oneshot (استخراج ثم فصل — خصوصية أعلى)`}`);
  console.log(`[wa] 🔑 توكن أدمن البوابة: ${ADMIN_TOKEN}`);
  console.log('[wa]    احفظه في WA_ADMIN_TOKEN على Railway واستخدمه في X-Gateway-Token لـ /bind وكشف /state');
  if (!ALLOWED_ORIGINS.length) {
    console.warn('[wa] ⚠️ WA_ALLOWED_ORIGINS فاضي — /site-send هيرفض كل الطلبات من المتصفح. اضبطه على نطاق المنصة.');
  } else {
    console.log(`[wa] النطاقات المسموحة: ${ALLOWED_ORIGINS.join(', ')}`);
  }
  console.log(`[wa] 🛡️ جروبات الكوميونيتي القديم محظورة: ${LEGACY_BLOCKED_JIDS.length} JID`);
});
