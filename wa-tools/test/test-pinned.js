/**
 * TEST 4 — سلوك الـ JIDs المثبتة (إعداد الإنتاج الافتراضي)
 * من غير WA_INITIAL_JIDS: البوابة تعرف أهدافها الثمانية من أول لحظة حتى لو
 * قائمة جروبات الرقم فاضية — والإرسال fail-closed (409) لحد ما الهدف يظهر
 * فعلًا في قائمة الرقم. والـ denylist القديم يفضل له أولوية دائمًا.
 *
 * يغطي:
 *   أ) التثبيت بيحل الـ JIDs من غير اكتشاف (قائمة حية فاضية)
 *   ب) إرسال لهدف مثبت مش موجود في قائمة الرقم → 409 (من غير تخمين)
 *   ج) إرسال لـ JID قديم → 403 حتى مع التثبيت
 *   د) لما الهدف المثبت يظهر في قائمة الرقم → إرسال ناجح لنفس الـ JID بالظبط
 *   هـ) الربط اليدوي /bind يعلو على التثبيت، وDELETE /bind يرجّع التثبيت
 */
const path = require('path');
const B = require('@whiskeysockets/baileys');

const ADMIN = 'test-admin-token-123';
const ORIGIN_OK = 'https://ctpm.vercel.app';
process.env.WA_ADMIN_TOKEN = ADMIN;
process.env.WA_ALLOWED_ORIGINS = ORIGIN_OK;
process.env.WA_MODE = 'persist';
process.env.WA_IDLE_LOGOUT_MIN = '0';
process.env.WA_PER_TARGET_COOLDOWN_MS = '0';
// من غير WA_INITIAL_JIDS عمدًا — بنختبر التثبيت الافتراضي بتاع الإنتاج

const REAL_CONTENT = '120363431423561409@g.us';   // Content Team (مثبت)
const REAL_PHOTO   = '120363412236035328@g.us';   // Photography (مثبت)
const OLD_CORE     = '120363424311439802@g.us';   // Media Core Team (قديم محظور)
const MANUAL_X     = '120363900000000007@g.us';   // جروب بديل للربط اليدوي

let LIVE = {};   // الرقم مش عضو في أي جروب في البداية
B.__sock.groupFetchAllParticipating = async () => LIVE;

require(path.join(__dirname, 'server.js'));

const BASE = 'http://127.0.0.1:3978';
const PREFIX = '📢 مهمة جديدة — فريق ';
const SUFFIX = 'CTPM · نظام إدارة مهام وأداء الـ Community';
const msg = (n) => `${PREFIX}${n}\n----\n📝 مهمة اختبار\n${SUFFIX}`;

const send = async (body, headers = {}) => {
  const r = await fetch(`${BASE}/site-send`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
  return { status: r.status, json: await r.json().catch(() => ({})) };
};
const getJSON = async (url, headers = {}) => {
  const r = await fetch(`${BASE}${url}`, { headers });
  return { status: r.status, json: await r.json().catch(() => ({})) };
};

let pass = 0, fail = 0;
const check = (label, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✅ ${label}`); }
  else { fail++; console.log(`  ❌ ${label} ${extra}`); }
};

(async () => {
  await new Promise((r) => setTimeout(r, 700));
  (B.__handlers['connection.update'] || []).forEach((fn) => fn({ connection: 'open' }));
  await new Promise((r) => setTimeout(r, 900));

  // ================= أ) التثبيت بيحل من غير اكتشاف =================
  console.log('\n=== أ) التثبيت الافتراضي بيحل الـ 8 JIDs من غير قائمة حية ===');
  const st = await getJSON(`/state?token=${ADMIN}`);
  check('resolved = 8 رغم إن قائمة جروبات الرقم فاضية', st.json.resolved === 8, `→ ${st.json.resolved}`);
  const content = (st.json.required || []).find((r) => r.name === 'Content Team') || {};
  check('Content Team اتحلّت بالـ JID المثبت', content.jid === REAL_CONTENT, `→ ${content.jid}`);

  // ================= ب) fail-closed في مسار الـ fallback =================
  console.log('\n=== ب) من غير wa_target_id والهدف مش في قائمة الرقم ===');
  const gone = await send({ message: msg('Content Team'), group: { name: 'Content Team' } },
    { Origin: ORIGIN_OK });
  check('→ 409 واضح (من غير تخمين ولا رجوع للاسم)', gone.status === 409, `→ ${gone.status} ${gone.json.error || ''}`);
  const dbTrust = await send({ message: msg('Content Team'), group: { name: 'Content Team', wa_target_id: REAL_CONTENT } },
    { Origin: ORIGIN_OK });
  check('بس لو الـ JID جاي من الداتابيز فهو المصدر الموثوق → 200 (فشل التوصيل نفسه بيظهر كخطأ إرسال، مش توجيه غلط)',
    dbTrust.status === 200, `→ ${dbTrust.status} ${dbTrust.json.error || ''}`);

  // ================= ج) الـ denylist القديم له أولوية =================
  console.log('\n=== ج) JID قديم → مرفوض دائمًا ===');
  const old = await send({ message: msg('Media Core Team'), group: { name: 'Media Core Team', wa_target_id: OLD_CORE } },
    { Origin: ORIGIN_OK });
  check('→ 403 هدف غير مسموح', old.status === 403, `→ ${old.status}`);

  // ================= د) الهدف ظهر في قائمة الرقم → إرسال ناجح =================
  console.log('\n=== د) الهدف المثبت ظهر في قائمة الرقم ===');
  LIVE = { c: { id: REAL_CONTENT, subject: 'Content Team' } };
  (B.__handlers['connection.update'] || []).forEach((fn) => fn({ connection: 'open' }));
  await new Promise((r) => setTimeout(r, 900));
  const okSend = await send({ message: msg('Content Team'), group: { name: 'Content Team', wa_target_id: REAL_CONTENT } },
    { Origin: ORIGIN_OK });
  const last = B.__sent[B.__sent.length - 1] || {};
  check('→ 200 إرسال ناجح', okSend.status === 200, `→ ${okSend.status} ${okSend.json.error || ''}`);
  check('الرسالة وصلتها لنفس الـ JID المثبت بالظبط', last.jid === REAL_CONTENT, `→ ${last.jid}`);

  // ================= هـ) الربط اليدوي يعلو على التثبيت =================
  console.log('\n=== هـ) /bind يعلو على التثبيت وDELETE يرجّعه ===');
  LIVE.x = { id: MANUAL_X, subject: 'Photography' };
  (B.__handlers['connection.update'] || []).forEach((fn) => fn({ connection: 'open' }));
  await new Promise((r) => setTimeout(r, 900));
  const bind = await fetch(`${BASE}/bind`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Gateway-Token': ADMIN },
    body: JSON.stringify({ name: 'Photography', jid: MANUAL_X }),
  });
  check('POST /bind بـ JID من قائمة الرقم → 200', bind.status === 200, `→ ${bind.status}`);
  const manSend = await send({ message: msg('Photography'), group: { name: 'Photography', wa_target_id: MANUAL_X } },
    { Origin: ORIGIN_OK });
  const last2 = B.__sent[B.__sent.length - 1] || {};
  check('الإرسال راح للـ JID اليدوي مش المثبت', manSend.status === 200 && last2.jid === MANUAL_X,
    `→ ${manSend.status} ${last2.jid}`);
  await fetch(`${BASE}/bind/Photography`, { method: 'DELETE', headers: { 'X-Gateway-Token': ADMIN } });
  (B.__handlers['connection.update'] || []).forEach((fn) => fn({ connection: 'open' }));
  await new Promise((r) => setTimeout(r, 900));
  const st2 = await getJSON(`/state?token=${ADMIN}`);
  const photo = (st2.json.required || []).find((r) => r.name === 'Photography') || {};
  check('بعد DELETE /bind: التثبيت رجع تاني', photo.jid === REAL_PHOTO, `→ ${photo.jid}`);

  console.log(`\n=== النتيجة: ${pass} نجح / ${fail} فشل ===`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
