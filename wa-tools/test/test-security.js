/**
 * اختبارات الأمان والاكتشاف التلقائي — Media Committee | 2026–27
 * تشتغل بـ stubs مكان Baileys الحقيقي (مفيش اتصال واتساب فعلي مطلوب).
 *
 * تغطي:
 *   أ) Origin allowlist على /site-send
 *   ب) قناع /state (الأسماء والـ JIDs مخفية من غير توكن الأدمن)
 *   ج) POST /bind (التوكن + تعارض الأسماء + رفض JID قديم + رفض JID مش من جروبات الرقم)
 *   د) الاكتشاف التلقائي بالمطابقة التامة (فريد = يُربط، غامض = لا يُربط، قديم = يُستبعد)
 *   هـ) منع التسريب: الجروبات القديمة مرفوضة دائمًا
 *   و) الإرسال بعد الاكتشاف التلقائي يروح للجروب الجديد فعلاً
 */
const path = require('path');
const fs = require('fs');
const B = require('@whiskeysockets/baileys');

const ADMIN = 'test-admin-token-123';
const ORIGIN_OK = 'https://ctpm.vercel.app';
process.env.WA_ADMIN_TOKEN = ADMIN;
process.env.WA_ALLOWED_ORIGINS = ORIGIN_OK;
process.env.WA_MODE = 'persist';
process.env.WA_INITIAL_JIDS = '{}';   // عالم الاختبار: من غير تثبيت — اكتشاف بالاسم فقط          // عشان الربط مايتفصلش أثناء الاختبار
process.env.WA_IDLE_LOGOUT_MIN = '0';
process.env.WA_PER_TARGET_COOLDOWN_MS = '0';

// جروبات واتساب اللي الرقم عضو فيها (منها قديم، ومنها اسمين متطابقين)
const NEW_GENERAL = '120363900000000001@g.us';
const NEW_DESIGN  = '120363900000000002@g.us';
const AMBIG_A     = '120363900000000003@g.us';  // Photography #1
const AMBIG_B     = '120363900000000004@g.us';  // Photography #2 (تعارض)
const OLD_PHOTO   = '120363424659242813@g.us';  // قديم — محظور
const OLD_CORE    = '120363424311439802@g.us';  // قديم — محظور
const WA_GROUPS = {
  a: { id: NEW_GENERAL, subject: 'Media Team — General' },
  b: { id: NEW_DESIGN,  subject: 'Design Team' },
  c: { id: AMBIG_A,     subject: 'Photography' },
  d: { id: AMBIG_B,     subject: 'Photography ' },   // مطابق بعد التطبيع → غامض
  e: { id: '120363900000000009@g.us', subject: 'Content Team' },
  f: { id: OLD_PHOTO,   subject: 'Media Coverage and Photography' },
  g: { id: OLD_CORE,    subject: 'Media Core Team' },
};
B.__sock.groupFetchAllParticipating = async () => WA_GROUPS;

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
  await new Promise((r) => setTimeout(r, 900));   // نسيب refreshGroups يخلص

  // ================= أ) Origin allowlist =================
  console.log('\n=== أ) Origin allowlist على /site-send ===');
  const noOrigin = await send({ message: msg('Design Team'), group: { name: 'Design Team', wa_target_id: NEW_DESIGN } });
  check('طلب من غير Origin → مرفوض 403', noOrigin.status === 403, `→ ${noOrigin.status} ${noOrigin.json.error}`);
  const badOrigin = await send({ message: msg('Design Team'), group: { name: 'Design Team', wa_target_id: NEW_DESIGN } },
    { Origin: 'https://evil.example.com' });
  check('Origin غريب → مرفوض 403', badOrigin.status === 403, `→ ${badOrigin.status}`);
  const goodOrigin = await send({ message: msg('Design Team'), group: { name: 'Design Team', wa_target_id: NEW_DESIGN } },
    { Origin: ORIGIN_OK });
  check('Origin المنصة المعتمد → مقبول', goodOrigin.status === 200, `→ ${goodOrigin.status} ${goodOrigin.json.error || ''}`);

  // ================= ب) قناع /state =================
  console.log('\n=== ب) قناع /state (إخفاء الأسماء والـ JIDs) ===');
  const masked = await getJSON('/state');
  check('من غير توكن: مفيش أسماء جروبات مكشوفة', masked.json.count === 0 && masked.json.groups.length === 0);
  check('من غير توكن: أسماء المجموعات مقنّعة',
    masked.json.required.every((r) => !/Design Team|Photography|Content Team/.test(r.name)),
    `→ ${JSON.stringify(masked.json.required.slice(0, 2))}`);
  check('من غير توكن: الـ JIDs مقنّعة',
    masked.json.required.every((r) => !r.jid || r.jid.includes('…')),
    `→ ${JSON.stringify(masked.json.required.filter((r) => r.jid))}`);
  check('من غير توكن: webhookUrl مخفي', masked.json.webhookUrl === null);
  check('من غير توكن: الـ QR وحالة الربط لسه متاحين (الواجهة محتاجاهم)',
    'qr' in masked.json && typeof masked.json.isReady === 'boolean' && typeof masked.json.resolved === 'number');

  const revealed = await getJSON(`/state?token=${ADMIN}`);
  check('بتوكن الأدمن: أسماء الجروبات مكشوفة', revealed.json.count > 0 && revealed.json.groups.length > 0);
  check('بتوكن الأدمن: الـ JIDs كاملة', revealed.json.required.some((r) => r.jid && !r.jid.includes('…')));
  check('بتوكن الأدمن: اسم الكوميونيتي ظاهر', revealed.json.community === 'Media Committee | 2026–27');
  const wrongTok = await getJSON('/state?token=wrong');
  check('توكن غلط → يفضل مقنّع', wrongTok.json.count === 0);

  // ================= ج) الاكتشاف التلقائي =================
  console.log('\n=== ج) الاكتشاف التلقائي بالمطابقة التامة ===');
  const reqd = revealed.json.required;
  const byName = (n) => reqd.find((r) => r.name === n) || {};
  check('مجموعة فريدة الاسم اتربطت تلقائيًا (Design Team)', byName('Design Team').jid === NEW_DESIGN, `→ ${byName('Design Team').jid}`);
  check('مجموعة فريدة الاسم اتربطت تلقائيًا (Content Team)', byName('Content Team').jid === '120363900000000009@g.us', `→ ${byName('Content Team').jid}`);
  check('اسم غامض (جروبين Photography) → مااتربطش تلقائيًا', !byName('Photography').jid, `→ ${byName('Photography').jid}`);
  check('جروبات الموسم القديم مستبعدة من قائمة الجروبات',
    !revealed.json.groups.some((g) => [OLD_PHOTO, OLD_CORE].includes(g.jid)));
  check('مجموعة مالهاش جروب في واتساب → null (Media Management)', !byName('Media Management').jid);

  // ================= د) POST /bind =================
  console.log('\n=== د) POST /bind — الربط اليدوي عند تعارض الأسماء ===');
  const bindNoAuth = await fetch(`${BASE}/bind`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Photography', jid: AMBIG_A }) });
  check('bind من غير توكن → 401', bindNoAuth.status === 401);

  const bindLegacy = await fetch(`${BASE}/bind`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Gateway-Token': ADMIN }, body: JSON.stringify({ name: 'Photography', jid: OLD_PHOTO }) });
  check('bind بـ JID قديم → 403', bindLegacy.status === 403, `→ ${bindLegacy.status}`);

  const bindUnknownGroup = await fetch(`${BASE}/bind`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Gateway-Token': ADMIN }, body: JSON.stringify({ name: 'Graphic Design', jid: NEW_DESIGN }) });
  check('bind لمجموعة مش من الكوميونيتي الحالي → 400', bindUnknownGroup.status === 400, `→ ${bindUnknownGroup.status}`);

  const bindForeign = await fetch(`${BASE}/bind`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Gateway-Token': ADMIN }, body: JSON.stringify({ name: 'Photography', jid: '120363777777777777@g.us' }) });
  check('bind بـ JID مش من جروبات الرقم → 409', bindForeign.status === 409, `→ ${bindForeign.status}`);

  const bindBadFmt = await fetch(`${BASE}/bind`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Gateway-Token': ADMIN }, body: JSON.stringify({ name: 'Photography', jid: '966500000000@s.whatsapp.net' }) });
  check('bind برقم فرد (مش جروب) → 400', bindBadFmt.status === 400, `→ ${bindBadFmt.status}`);

  const bindOk = await fetch(`${BASE}/bind`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Gateway-Token': ADMIN }, body: JSON.stringify({ name: 'Photography', jid: AMBIG_A }) });
  const bindOkJ = await bindOk.json();
  check('bind صحيح → 200 والاسم الفعلي رجع', bindOk.status === 200 && bindOkJ.ok === true, `→ ${bindOk.status} ${JSON.stringify(bindOkJ)}`);

  const afterBind = await getJSON(`/state?token=${ADMIN}`);
  check('بعد الـ bind: Photography اتربطت بالـ JID المختار',
    (afterBind.json.required.find((r) => r.name === 'Photography') || {}).jid === AMBIG_A);

  // الـ bind اليدوي لازم يثبت حتى بعد إعادة اكتشاف
  (B.__handlers['connection.update'] || []).forEach((fn) => fn({ connection: 'open' }));
  await new Promise((r) => setTimeout(r, 800));
  const afterRediscover = await getJSON(`/state?token=${ADMIN}`);
  check('الربط اليدوي مااتبدلش بعد إعادة اكتشاف',
    (afterRediscover.json.required.find((r) => r.name === 'Photography') || {}).jid === AMBIG_A);

  // ================= هـ) منع التسريب + الإرسال =================
  console.log('\n=== هـ) الإرسال ومنع التسريب ===');
  B.__sent.length = 0;
  const H = { Origin: ORIGIN_OK };

  for (const [n, jid] of [['Media Coverage and Photography', OLD_PHOTO], ['Media Core Team', OLD_CORE]]) {
    const r = await send({ message: msg(n), group: { name: n, wa_target_id: jid } }, H);
    check(`JID قديم مرفوض حتى مع Origin سليم: ${n}`, r.status === 403, `→ ${r.status} ${r.json.error}`);
  }

  // إرسال على مجموعة اتحلّت تلقائيًا من غير wa_target_id في الداتابيز
  const autoDisc = await send({ message: msg('Content Team'), group: { name: 'Content Team' } }, H);
  check('مجموعة من غير wa_target_id → الاكتشاف الآمن يشتغل', autoDisc.status === 200 && autoDisc.json.ok, `→ ${autoDisc.status} ${autoDisc.json.error || ''}`);
  check('وسم مصدر الحل = auto-discovery', autoDisc.json.resolvedFrom === 'auto-discovery', `→ ${autoDisc.json.resolvedFrom}`);

  await new Promise((r) => setTimeout(r, 50));
  const manual = await send({ message: msg('Photography'), group: { name: 'Photography' } }, H);
  check('المجموعة المربوطة يدويًا → إرسال ناجح', manual.status === 200 && manual.json.ok, `→ ${manual.status} ${manual.json.error || ''}`);
  check('وسم مصدر الحل = manual-bind', manual.json.resolvedFrom === 'manual-bind', `→ ${manual.json.resolvedFrom}`);

  const unresolved = await send({ message: msg('Media Management'), group: { name: 'Media Management' } }, H);
  check('مجموعة لسه متحلّتش → 400 واضح (مفيش تخمين)', unresolved.status === 400, `→ ${unresolved.status} ${unresolved.json.error}`);

  console.log('\n=== الرسائل اللي خرجت فعلاً ===');
  console.log(B.__sent.length ? B.__sent.map((x) => `  → ${x.jid}`).join('\n') : '  (ولا رسالة)');
  const OLD_ALL = [OLD_PHOTO, OLD_CORE, '120363408540676681@g.us', '120363426494659715@g.us', '120363405744712790@g.us'];
  check('صفر رسائل وصلت لأي جروب قديم', B.__sent.filter((x) => OLD_ALL.includes(x.jid)).length === 0,
    `→ ${JSON.stringify(B.__sent.filter((x) => OLD_ALL.includes(x.jid)))}`);
  check('كل رسالة راحت لجروب جديد صحيح', B.__sent.every((x) => [NEW_DESIGN, AMBIG_A, '120363900000000009@g.us'].includes(x.jid)),
    `→ ${JSON.stringify(B.__sent.map((x) => x.jid))}`);

  console.log(`\n=== النتيجة: ${pass} نجح / ${fail} فشل ===`);
  process.exit(fail ? 1 : 0);
})();
