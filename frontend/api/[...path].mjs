/**
 * CTPM API — Express على Vercel Serverless (نفس أصل الموقع: /api/*)
 * الدخول: JWT | البيانات: Neon PostgreSQL | الأمان مطبق هنا (بدل RLS)
 */
import express from 'express';
import pg from 'pg';
const { Pool } = pg;
import jwt from 'jsonwebtoken';

const app = express();
app.use(express.json());
// CORS (للتشغيل المحلي — على Vercel نفس الأصل)
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// اتصال Neon (استخدم الـ Endpoint المباشر بدون -pooler)
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL.includes('sslmode=disable') ? false : { rejectUnauthorized: false },
  max: 2,
  idleTimeoutMillis: 10000,
  connectionTimeoutMillis: 10000,
});

const JWT_SECRET = process.env.JWT_SECRET || 'ctpm-dev-secret-change-me';
// تحذير بدل الفشل الصامت: لو السر مش مضبوط على الإنتاج، كل التوكنات بتتوقّع
// بسر معروف = اختراق مصادقة. بننبّه بوضوح في اللوج.
if (!process.env.JWT_SECRET) {
  console.error('[ctpm-api] ⚠️ JWT_SECRET غير مضبوط — بنستخدم سر افتراضي معروف. اضبطه في متغيرات البيئة فورًا.');
}
const ok = (res, data) => res.json(data);
const fail = (res, e) => {
  const msg = String(e.message || e);
  const status = /42501|Forbidden|Not authenticated/.test(msg) ? 403
    : /23514|23505|23503|55006|Title|Points|group/i.test(msg) ? 400 : 500;
  // 🔒 أخطاء الخادم غير المتوقعة (500) مابترجعش نص القاعدة/الاستثناء للعميل
  //    (كان ممكن يسرّب أسماء جداول/أعمدة أو تفاصيل داخلية). التفاصيل في اللوج.
  if (status === 500) {
    console.error('[ctpm-api] 500:', msg);
    return res.status(500).json({ error: 'حدث خطأ غير متوقع بالخادم' });
  }
  res.status(status).json({ error: msg });
};

// ---------- Auth ----------
function sign(user) {
  return jwt.sign({ sub: user.id, role: user.role, name: user.full_name }, JWT_SECRET, { expiresIn: '7d' });
}
function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'غير مسجل دخول' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: 'انتهت الجلسة — سجل دخول من جديد' });
  }
}
const isAdmin = (req) => req.user?.role === 'admin';

// محدّد بسيط لمحاولات الدخول لكل IP (دفاع-في-العمق ضد التخمين). بالذاكرة،
// فهو لكل نسخة serverless — مش بديل عن حماية الحافة، لكنه بيصعّب الـ brute-force.
const loginHits = new Map();
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX = 10;
function loginIp(req) {
  return String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()
    || req.socket?.remoteAddress || 'unknown';
}
function loginRateLimited(req) {
  const ip = loginIp(req);
  const now = Date.now();
  const rec = loginHits.get(ip);
  if (!rec || now - rec.start > LOGIN_WINDOW_MS) { loginHits.set(ip, { start: now, n: 1 }); return false; }
  rec.n += 1;
  return rec.n > LOGIN_MAX;
}

// تنفيذ استعلامات بهوية المستخدم (للـ Triggers وRPCs)
async function asUser(req, fn) {
  const c = await pool.connect();
  try {
    await c.query("select set_config('app.user_id', $1, false)", [req.user.sub]);
    return await fn(c);
  } finally {
    c.release();
  }
}

app.post('/api/login', async (req, res) => {
  try {
    if (loginRateLimited(req)) {
      return res.status(429).json({ error: 'محاولات دخول كتير — استنى شوية وجرّب تاني' });
    }
    const { email, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ error: 'البريد وكلمة المرور مطلوبان' });
    const { rows } = await pool.query(
      `select id, email, full_name, role, is_active,
              (password_hash = crypt($2, password_hash)) as match
         from public.app_users where lower(email) = lower($1)`,
      [email.trim(), password]
    );
    const u = rows[0];
    if (!u || !u.match) return res.status(401).json({ error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة' });
    if (!u.is_active) return res.status(403).json({ error: 'هذا الحساب معطّل' });
    loginHits.delete(loginIp(req));   // دخول ناجح → صفّر العدّاد عشان مانقفلش مستخدم شرعي
    ok(res, {
      token: sign(u),
      user: { userId: u.id, email: u.email, fullName: u.full_name, role: u.role },
    });
  } catch (e) { fail(res, e); }
});

app.get('/api/me', auth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      'select id, email, full_name, role from public.app_users where id=$1 and is_active',
      [req.user.sub]
    );
    if (!rows[0]) return res.status(401).json({ error: 'الحساب غير موجود أو معطل' });
    const u = rows[0];
    ok(res, { userId: u.id, email: u.email, fullName: u.full_name, role: u.role });
  } catch (e) { fail(res, e); }
});

// ---------- إدارة المستخدمين (Admin) ----------
app.get('/api/users', auth, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'Admin فقط' });
  try {
    const { rows } = await pool.query(
      'select id, email, full_name, role, is_active from public.app_users order by created_at'
    );
    ok(res, rows);
  } catch (e) { fail(res, e); }
});

app.post('/api/users', auth, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'Admin فقط' });
  try {
    const { fullName, email, password, role } = req.body || {};
    if (!fullName?.trim() || !email?.trim() || !password || password.length < 6)
      return res.status(400).json({ error: 'بيانات ناقصة (كلمة المرور 6+ أحرف)' });
    const { rows } = await pool.query(
      `insert into public.app_users (email, full_name, role, password_hash)
       values (lower($1), $2, $3, crypt($4, gen_salt('bf')))
       returning id, email, full_name, role`,
      [email.trim(), fullName.trim(), role === 'admin' ? 'admin' : 'supervisor', password]
    );
    ok(res, rows[0]);
  } catch (e) { fail(res, e); }
});

app.post('/api/user-delete', auth, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'Admin فقط' });
  const uid = (req.body || {}).id;
  if (!uid) return res.status(400).json({ error: 'id مطلوب' });
  if (uid === req.user.sub) return res.status(400).json({ error: 'لا يمكن حذف حسابك الحالي' });
  try {
    const { rowCount } = await pool.query('delete from public.app_users where id=$1', [uid]);
    if (!rowCount) return res.status(404).json({ error: 'غير موجود' });
    ok(res, { ok: true });
  } catch (e) { fail(res, e); }
});

// ---------- Groups ----------
app.get('/api/groups', auth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `select g.id, g.name, g.description, g.wa_target_id as "waTargetId", g.status,
              (select count(*) from public.member_groups mg
                join public.members m on m.id=mg.member_id and m.status='active'
                where mg.group_id=g.id and mg.removed_at is null)::int as "memberCount"
         from public.groups g where g.status='active' order by g.name`
    );
    // الخصوصية: WhatsApp Target للأدمن فقط — لا يُرسل لعملاء المشرفين
    if (!isAdmin(req)) {
      return ok(res, rows.map((r) => ({ ...r, waTargetId: null })));
    }
    ok(res, rows);
  } catch (e) { fail(res, e); }
});

app.post('/api/groups', auth, async (req, res) => {
  try {
    const { name, description } = req.body || {};
    if (!name?.trim()) return res.status(400).json({ error: 'الاسم مطلوب' });
    const { rows } = await asUser(req, (c) =>
      c.query(
        `insert into public.groups (name, description) values ($1, $2)
         on conflict do nothing returning id, name, description`,
        [name.trim(), description?.trim() || null]
      )
    );
    if (!rows[0]) return res.status(400).json({ error: 'توجد مجموعة بنفس الاسم' });
    ok(res, rows[0]);
  } catch (e) { fail(res, e); }
});

app.post('/api/group-update', auth, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'تعديل الجروبات للأدمن فقط' });
  try {
    const { id, waTargetId } = req.body || {};
    const { rows } = await pool.query(
      'update public.groups set wa_target_id=$2, updated_at=now() where id=$1 returning id, wa_target_id',
      [id, waTargetId?.trim() || null]
    );
    if (!rows[0]) return res.status(404).json({ error: 'غير موجودة' });
    ok(res, rows[0]);
  } catch (e) { fail(res, e); }
});


// ---------- مزامنة JIDs من بوابة واتساب إلى قاعدة البيانات ----------
/**
 * 🔗 الحلقة الناقصة اللي بتخلي الربط أوتوماتيك:
 *   امسح QR ← البوابة تكتشف الجروبات وتحلّ الـ JIDs بالاسم ← الزر ده
 *   يسحبها ويكتبها في groups.wa_target_id ← أي Task يروح لجروبه الجديد.
 *
 * الأمان:
 *  - الأدمن فقط
 *  - توكن البوابة (`WA_GATEWAY_TOKEN`) سيرفر-سايد — ما يوصلش للمتصفح أبدًا
 *  - مطابقة تامة بالاسم بعد تطبيع عربي محافظ (تشكيل/ألف/تاء مربوطة/ياء/مسافات)
 *  - استبعاد أي JID في قائمة حظر البوابة (جروبات الكوميونيتي القديم)
 *  - أي اسم غامض (أكتر من جروب واتساب بنفس الاسم) → يُرفض ويُبلَّغ، ما يُربطش
 */
const AR_DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;
function normArName(x) {
  return String(x || '')
    .replace(AR_DIACRITICS, '')          // تشكيل
    .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627')  // أ إ آ ٱ → ا
    .replace(/\u0629/g, '\u0647')        // ة → ه
    .replace(/\u0649/g, '\u064A')        // ى → ي
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')  // محارف خفية/اتجاهات
    // أنواع الشرطة/الواصلات → شرطة واحدة. مهم لأن أسماء المجموعات فيها
    // em dash («Media Team — General») بينما واتساب غالبًا بيستخدم شرطة عادية،
    // ومن غير التطبيع ده المطابقة هتفشل والربط الأوتوماتيك مش هيشتغل.
    .replace(/[\u2010-\u2015\u2212\u00AD\u0640]/g, '-')  // + التطويل العربي (ـ)
    .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' ')  // مسافات يونيكود
    .replace(/[ \t\r\n]+/g, ' ')
    .trim()
    .toLowerCase();
}
const WA_JID_RE = /^\d{10,25}@g\.us$/;

async function fetchGatewayState() {
  const base = String(
    process.env.WA_GATEWAY_URL
    || process.env.VITE_GATEWAY_URL
    || ''
  ).trim().replace(/\/+$/, '');
  const token = String(process.env.WA_GATEWAY_TOKEN || '').trim();
  if (!base) throw Object.assign(new Error('WA_GATEWAY_URL مش مضبوط في متغيرات البيئة'), { status: 500 });
  if (!token) throw Object.assign(new Error('WA_GATEWAY_TOKEN مش مضبوط — لازم توكن أدمن البوابة عشان كشف الأسماء والـ JIDs'), { status: 500 });
  const r = await fetch(`${base}/state?token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw Object.assign(new Error(`البوابة ردّت بـ HTTP ${r.status}`), { status: 502 });
  const j = await r.json();
  if (!j || !Array.isArray(j.required)) throw Object.assign(new Error('رد البوابة غير صالح'), { status: 502 });
  return j;
}

async function syncJidsHandler(req, res) {
  if (!isAdmin(req)) return res.status(403).json({ error: 'مزامنة الـ JIDs للأدمن فقط' });
  try {
    const gw = await fetchGatewayState();
    const blocked = new Set((gw.blocked || []).map((x) => String(x).trim()));
    const liveJids = new Set((gw.groups || []).map((x) => String(x.jid).trim()));

    // تجميع جروبات واتساب المتاحة حسب الاسم المطبّع (لكشف الغموض)
    const byNorm = new Map();
    for (const g of (gw.groups || [])) {
      const jid = String(g.jid || '').trim();
      if (!WA_JID_RE.test(jid) || blocked.has(jid)) continue;   // قديم أو باطل → خارج الحساب
      const k = normArName(g.name);
      if (!k) continue;
      if (!byNorm.has(k)) byNorm.set(k, []);
      byNorm.get(k).push({ name: g.name, jid });
    }

    const { rows: dbGroups } = await pool.query(
      `select id, name, wa_target_id as "waTargetId" from public.groups
        where status = 'active' order by name`
    );

    const bound = [], already = [], ambiguous = [], noMatch = [], blockedHits = [];

    for (const g of dbGroups) {
      const key = normArName(g.name);

      // لو المجموعة مربوطة أصلاً بـ JID محظور (قديم) → صفّره فورًا
      if (g.waTargetId && blocked.has(String(g.waTargetId).trim())) {
        await pool.query('update public.groups set wa_target_id = null, updated_at = now() where id = $1', [g.id]);
        blockedHits.push({ name: g.name, was: g.waTargetId });
        g.waTargetId = null;
      }

      // الأولوية للربط المحلول في البوابة (required) — بيشمل الربط اليدوي manual
      const resolved = (gw.required || []).find((r) => normArName(r.name) === key);
      let jid = resolved && WA_JID_RE.test(String(resolved.jid || '').trim())
        ? String(resolved.jid).trim() : null;
      let source = resolved && jid ? (resolved.manual ? 'manual-bind' : 'auto-discovery') : null;

      if (!jid) {
        const cands = byNorm.get(key) || [];
        if (cands.length === 1) { jid = cands[0].jid; source = 'name-match'; }
        else if (cands.length > 1) {
          ambiguous.push({ name: g.name, candidates: cands.map((c) => c.name) });
          continue;                       // غامض → لا يُربط أبدًا
        }
      }
      if (!jid) { noMatch.push(g.name); continue; }
      if (blocked.has(jid)) { blockedHits.push({ name: g.name, jid }); continue; }
      // فحص حيوية: لازم الجروب موجود فعلًا في قائمة جروبات الرقم الحالية
      if (liveJids.size && !liveJids.has(jid)) {
        noMatch.push(`${g.name} (الـ JID المحفوظ بقى قديم)`);
        continue;
      }
      if (String(g.waTargetId || '') === jid) { already.push(g.name); continue; }

      await pool.query(
        'update public.groups set wa_target_id = $2, updated_at = now() where id = $1',
        [g.id, jid]
      );
      bound.push({ id: g.id, name: g.name, jid, source });
    }

    ok(res, {
      ok: true,
      gatewayReady: !!gw.isReady,
      gatewayMode: gw.mode || null,
      resolvedAtGateway: gw.resolved ?? null,
      totalGroups: dbGroups.length,
      bound, alreadyOk: already, ambiguous, noMatch, clearedBlocked: blockedHits,
    });
  } catch (e) {
    if (e && e.status) return res.status(e.status).json({ error: e.message });
    fail(res, e);
  }
}

app.post('/api/groups-sync-jids', auth, async (req, res) => syncJidsHandler(req, res));

// ---------- Members ----------
app.get('/api/members', auth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `select m.id, m.display_name as "displayName", m.status,
              m.join_date as "joinDate",
              (to_jsonb(m) ->> 'phone') as "phone",
              coalesce((select array_agg(mg.group_id::text order by mg.group_id)
                from public.member_groups mg where mg.member_id=m.id and mg.removed_at is null), '{}') as "groupIds"
         from public.members m where m.status <> 'archived' order by m.display_name`
    );
    ok(res, rows);
  } catch (e) { fail(res, e); }
});

// هل عمود اختياري موجود في members؟ (migrations 0008/0009) — بنفحص مرة ونكاش.
// الكاش بيتصفّر مع كل بارد-ستارت لـ serverless، فبعد تطبيق الـ migration
// الأعمدة بتتكشف تلقائيًا من غير إعادة نشر.
const _memberColCache = new Map();
async function membersHasCol(c, name) {
  if (_memberColCache.has(name)) return _memberColCache.get(name);
  let has = false;
  try {
    const r = await c.query(
      `select 1 from information_schema.columns
        where table_schema='public' and table_name='members' and column_name=$1 limit 1`,
      [name]
    );
    has = (r.rowCount || 0) > 0;
  } catch { has = false; }
  _memberColCache.set(name, has);
  return has;
}

app.post('/api/members', auth, async (req, res) => {
  try {
    const { displayName, groupIds, status, joinDate } = req.body || {};
    if (!displayName?.trim()) return res.status(400).json({ error: 'الاسم مطلوب' });
    // 🔁 مفتاح منع التكرار — الواجهة بتبعت مفتاح واحد لكل محاولة إضافة
    //    (نفس المفتاح مع الدابل-كليك والـ retry). السيرفر بيضمن إن أول طلب بس
    //    اللي بيتسجّل عبر ON CONFLICT DO NOTHING — فالسباق (race) بين طلبين
    //    متزامنين بيتحل على مستوى القاعدة، مش بفحص واجهة. شخص تاني بنفس الاسم
    //    عن قصد لسه مسموح (مفتاح جديد) — إحنا بنمنع التكرار غير المقصود بس.
    const idemRaw = (req.body || {}).idempotencyKey;
    const idemKey = typeof idemRaw === 'string' && idemRaw.trim() ? idemRaw.trim().slice(0, 100) : null;
    const phoneRaw = (req.body || {}).phone;
    const phone = typeof phoneRaw === 'string' && phoneRaw.trim() ? phoneRaw.trim().slice(0, 40) : null;
    // معاملة واحدة: العضو + عضويات المجموعات — أو لا شيء (Rollback كامل)
    const result = await asUser(req, async (c) => {
      // fallback آمن: لو migrations 0008/0009 لسه ماتطبّقوش، بنضيف الأعمدة
      // الموجودة بس من غير ما نكسر — المميزات بتتفعّل أول ما الأعمدة تبقى موجودة.
      const hasIdem = await membersHasCol(c, 'idempotency_key');
      const hasPhone = await membersHasCol(c, 'phone');
      await c.query('begin');
      try {
        const cols = ['display_name', 'status', 'join_date'];
        const vals = [displayName.trim(), status === 'inactive' ? 'inactive' : 'active', joinDate || null];
        if (hasIdem) { cols.push('idempotency_key'); vals.push(idemKey); }
        if (hasPhone) { cols.push('phone'); vals.push(phone); }
        const placeholders = vals.map((_, i) => `$${i + 1}`).join(',');
        // ON CONFLICT على المفتاح فقط (منع الدابل-كليك). تكرار الهاتف بيترفض
        // بالـ unique index ويترجّع كخطأ واضح تحت.
        const conflict = (hasIdem && idemKey)
          ? 'on conflict (idempotency_key) where idempotency_key is not null do nothing' : '';
        const ins = await c.query(
          `insert into public.members (${cols.join(', ')}) values (${placeholders}) ${conflict} returning id`,
          vals
        );

        let newId;
        let duplicate = false;
        if (ins.rows?.length) {
          newId = ins.rows[0].id;
        } else if (hasIdem && idemKey) {
          // تعارض على المفتاح = إعادة إرسال لنفس المحاولة → رجّع العضو الموجود
          const ex = await c.query('select id from public.members where idempotency_key=$1', [idemKey]);
          if (!ex.rows?.length) throw new Error('فشل حفظ العضو في القاعدة');
          newId = ex.rows[0].id;
          duplicate = true;
        } else {
          throw new Error('فشل حفظ العضو في القاعدة');
        }

        // ربط المجموعات idempotent (on conflict) — آمن حتى في حالة الإعادة
        for (const gid of groupIds || []) {
          await c.query(
            `insert into public.member_groups (member_id, group_id, added_by) values ($1,$2,$3)
             on conflict (member_id, group_id) do update set removed_at = null, removed_by = null`,
            [newId, gid, req.user.sub]
          );
        }
        await c.query('commit');
        return { id: newId, duplicate };
      } catch (e) {
        await c.query('rollback');
        throw e;
      }
    });
    // duplicate=true معناه إن الطلب ده كان إعادة لمحاولة سابقة (مفيش سجل جديد اتعمل)
    ok(res, { id: result.id, ok: true, duplicate: result.duplicate });
  } catch (e) {
    // تكرار رقم الهاتف → رسالة واضحة بدل نص القيد الخام
    if (e && e.code === '23505' && /members_phone_uidx|phone/.test(String(e.constraint || e.message || ''))) {
      return res.status(409).json({ error: 'فيه عضو مسجّل بنفس رقم الهاتف' });
    }
    fail(res, e);
  }
});

app.post('/api/member-update', auth, async (req, res) => {
  const memberUpdateId = (req.body || {}).id;
  try {
    const { displayName, status, groupIds, remove, phone } = req.body || {};
    if (remove) {
      // الحذف النهائي (غير قابل للتراجع) للأدمن فقط — متوافق مع قرار D-03
      if (!isAdmin(req)) return res.status(403).json({ error: 'حذف الأعضاء للأدمن فقط' });
      // حذف نهائي في معاملة واحدة (كله أو لا شيء) وبالترتيب الصحيح للـ FKs:
      //  ★ assignment_history بتشاور على task_assignments بقيد on delete restrict،
      //    فلازم تتمسح الأول — غير كده الحذف بيترفض بـ:
      //    "violates foreign key constraint assignment_history_assignment_id_fkey".
      if (!memberUpdateId) return res.status(400).json({ error: 'id مطلوب' });
      await asUser(req, async (c) => {
        await c.query('begin');
        try {
          await c.query('delete from public.member_score_events where member_id=$1', [memberUpdateId]);
          await c.query(
            `delete from public.assignment_history
              where assignment_id in (select id from public.task_assignments where member_id=$1)`,
            [memberUpdateId]
          );
          await c.query('delete from public.task_assignments where member_id=$1', [memberUpdateId]);
          await c.query('delete from public.bonus_adjustments where member_id=$1', [memberUpdateId]);
          await c.query('delete from public.member_groups where member_id=$1', [memberUpdateId]);
          await c.query('delete from public.members where id=$1', [memberUpdateId]);
          await c.query('commit');
        } catch (e) {
          await c.query('rollback');
          throw e;
        }
      });
      return ok(res, { ok: true });
    }
    const r = await asUser(req, async (c) => {
      if (displayName?.trim() || status)
        await c.query('update public.members set display_name=coalesce($2, display_name), status=coalesce($3, status) where id=$1',
          [memberUpdateId, displayName?.trim() || null, status || null]);
      // تحديث رقم الهاتف (لو العمود موجود) — '' بيصفّره
      if (typeof phone === 'string' && await membersHasCol(c, 'phone'))
        await c.query('update public.members set phone=$2 where id=$1', [memberUpdateId, phone.trim() || null]);
      if (Array.isArray(groupIds)) {
        await c.query('update public.member_groups set removed_at=now(), removed_by=$2 where member_id=$1 and removed_at is null', [memberUpdateId, req.user.sub]);
        for (const gid of groupIds)
          await c.query(`update public.member_groups set removed_at=null, removed_by=null where member_id=$1 and group_id=$2`,
            [memberUpdateId, gid]);
        await c.query(`insert into public.member_groups (member_id, group_id, added_by)
                       select $1, g, $3 from unnest($2::uuid[]) g on conflict do nothing`,
          [memberUpdateId, groupIds, req.user.sub]);
      }
      return true;
    });
    ok(res, { ok: r });
  } catch (e) {
    if (e && e.code === '23505' && /members_phone_uidx|phone/.test(String(e.constraint || e.message || ''))) {
      return res.status(409).json({ error: 'فيه عضو مسجّل بنفس رقم الهاتف' });
    }
    fail(res, e);
  }
});

// ---------- Tasks ----------
app.get('/api/tasks', auth, async (req, res) => {
  try {
    const tasks = await pool.query(
      `select t.id, t.title, t.description, t.deadline, t.points, t.status,
              t.sent_at as "sentAt",
              coalesce((select array_agg(tg.group_id::text order by tg.group_id)
                from public.task_groups tg where tg.task_id=t.id), '{}') as "groupIds"
         from public.tasks t order by t.sent_at desc`
    );
    const assignments = await pool.query(
      `select a.id, a.task_id as "taskId", a.member_id as "memberId", a.status,
              a.points_snapshot as "pointsSnapshot", a.points_earned as "pointsEarned",
              a.assigned_group_ids as "assignedGroupIds", a.completion_date as "completionDate",
              a.finalized_at as "finalizedAt", a.notes, a.updated_at as "updatedAt"
         from public.task_assignments a`
    );
    ok(res, { tasks: tasks.rows, assignments: assignments.rows });
  } catch (e) { fail(res, e); }
});

app.post('/api/tasks', auth, async (req, res) => {
  try {
    const { title, description, deadline, points, groupIds } = req.body || {};
    const { rows } = await asUser(req, (c) =>
      c.query('select * from public.send_task($1,$2,$3,$4,$5::uuid[])',
        [title, description || null, deadline || null, Number(points) || 1, groupIds])
    );
    ok(res, rows[0]);
  } catch (e) { fail(res, e); }
});

app.post('/api/task-delete', auth, async (req, res) => {
  try {
    const tid = (req.body || {}).id;
    if (!tid) return res.status(400).json({ error: 'id مطلوب' });
    // حذف نهائي كامل: الأحداث ← التاريخ ← السجلات ← الربط ← المهمة (صفر أثر)
    const c = await pool.connect();
    try {
      await c.query('begin');
      const ev = await c.query('delete from public.member_score_events where task_id=$1', [tid]);
      const ah = await c.query('delete from public.assignment_history where assignment_id in (select id from public.task_assignments where task_id=$1)', [tid]);
      const ta = await c.query('delete from public.task_assignments where task_id=$1', [tid]);
      const tg = await c.query('delete from public.task_groups where task_id=$1', [tid]);
      const t = await c.query('delete from public.tasks where id=$1 returning title', [tid]);
      if (!t.rowCount) { await c.query('rollback'); return res.status(404).json({ error: 'المهمة غير موجودة' }); }
      await c.query('commit');
      ok(res, { ok: true, title: t.rows[0].title, removed: { events: ev.rowCount, history: ah.rowCount, assignments: ta.rowCount, groups: tg.rowCount } });
    } catch (e) {
      await c.query('rollback');
      throw e;
    } finally {
      c.release();
    }
  } catch (e) { fail(res, e); }
});

app.post('/api/task-close', auth, async (req, res) => {
  try {
    await asUser(req, (c) => c.query('select public.close_task($1)', [(req.body || {}).id]));
    ok(res, { ok: true });
  } catch (e) { fail(res, e); }
});

app.post('/api/assignment-update', auth, async (req, res) => {
  try {
    const { id, status, completionDate, notes } = req.body || {};
    if (!['pending', 'completed', 'not_completed', 'excused'].includes(status))
      return res.status(400).json({ error: 'حالة غير صحيحة' });
    const { rows } = await asUser(req, (c) =>
      c.query(
        `update public.task_assignments set status=$2,
           completion_date = case when $2='completed' then $3::date else null end,
           notes = coalesce($4, notes)
         where id=$1 returning id, status, points_earned as "pointsEarned"`,
        [id, status, status === 'completed' ? (completionDate || new Date().toISOString().slice(0, 10)) : null, notes ?? null]
      )
    );
    if (!rows[0]) return res.status(404).json({ error: 'السجل غير موجود' });
    ok(res, rows[0]);
  } catch (e) { fail(res, e); }
});

// ---------- Adjustments (بونص/خصم) ----------
app.get('/api/adjustments', auth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `select b.id, b.member_id as "memberId", b.delta, b.reason, b.at,
              u.full_name as "by"
         from public.bonus_adjustments b join public.app_users u on u.id=b.by_user
         order by b.at desc limit 100`
    );
    ok(res, rows);
  } catch (e) { fail(res, e); }
});

app.post('/api/adjustments', auth, async (req, res) => {
  try {
    const { memberId, delta, reason } = req.body || {};
    const d = Number(delta);
    if (!memberId || !d) return res.status(400).json({ error: 'memberId و delta مطلوبان (±عدد)' });
    const { rows } = await pool.query(
      `insert into public.bonus_adjustments (member_id, delta, reason, by_user)
       values ($1,$2,$3,$4) returning id, delta`,
      [memberId, Math.round(d), reason?.trim() || null, req.user.sub]
    );
    ok(res, rows[0]);
  } catch (e) { fail(res, e); }
});

// ---------- Stats ----------
app.get('/api/stats-members', auth, async (req, res) => {
  try {
    const from = req.query.from || '1970-01-01';
    const to = req.query.to || '2999-01-01';
    const { rows } = await pool.query('select * from public.member_stats($1::timestamptz, $2::timestamptz) order by total_points desc nulls last', [from, to]);
    ok(res, rows);
  } catch (e) { fail(res, e); }
});

app.get('/api/stats-groups', auth, async (req, res) => {
  try {
    const from = req.query.from || '1970-01-01';
    const to = req.query.to || '2999-01-01';
    const { rows } = await pool.query(
      `select g.id, g.name,
              count(a.id) filter (where a.status in ('completed','not_completed','excused')) as finalized,
              count(a.id) filter (where a.status='completed') as completed,
              count(a.id) filter (where a.status='pending') as pending,
              coalesce(sum(a.points_earned) filter (where a.status='completed'),0) as "totalPoints",
              (select count(*) from public.member_groups mg join public.members m on m.id=mg.member_id and m.status='active'
                where mg.group_id=g.id and mg.removed_at is null)::int as "activeMembers",
              (select count(distinct t.id) from public.task_groups tg join public.tasks t on t.id=tg.task_id
                where tg.group_id=g.id and t.status='active')::int as "openTasks"
         from public.groups g
         left join public.task_assignments a on a.assigned_group_ids @> array[g.id]::uuid[]
          and ((a.status='completed' and a.completion_date::timestamptz >= $1::timestamptz and a.completion_date::timestamptz < $2::timestamptz)
            or (a.status in ('not_completed','excused') and a.finalized_at >= $1::timestamptz and a.finalized_at < $2::timestamptz))
         where g.status='active' group by g.id, g.name order by g.name`,
      [from, to]
    );
    ok(res, rows);
  } catch (e) { fail(res, e); }
});

// ---------- Score Events (Bonus/Minus Ledger) ----------
app.get('/api/events', auth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `select e.id, e.member_id as "memberId", e.task_id as "taskId", e.type, e.points,
              e.reason, e.created_at as "createdAt",
              t.title as "taskTitle", g.name as "groupName", u.full_name as "supervisor"
         from public.member_score_events e
         left join public.tasks t on t.id = e.task_id
         left join public.groups g on g.id = e.group_id
         left join public.app_users u on u.id = e.supervisor_id
        order by e.created_at desc limit 500`
    );
    ok(res, rows);
  } catch (e) { fail(res, e); }
});

app.post('/api/event', auth, async (req, res) => {
  try {
    const { memberId, type, points, reason, taskId, groupId } = req.body || {};
    if (!memberId) return res.status(400).json({ error: 'memberId مطلوب' });
    if (!['bonus', 'minus'].includes(type)) return res.status(400).json({ error: 'type يجب أن يكون bonus أو minus' });
    const pts = Number(points);
    if (!Number.isInteger(pts) || pts < 1 || pts > 100) return res.status(400).json({ error: 'النقاط: عدد صحيح 1..100' });
    const cleanReason = (reason || '').trim();
    if (type === 'minus' && !cleanReason) return res.status(400).json({ error: 'السبب مطلوب للخصم (Minus)' });
    // الجروب: مُعطى، أو مشتق من مهمة التقييم
    let gid = groupId || null;
    if (!gid && taskId) {
      const { rows } = await pool.query(
        'select assigned_group_ids[1] as g from public.task_assignments where task_id=$1 and member_id=$2',
        [taskId, memberId]
      );
      gid = rows[0]?.g || null;
    }
    const { rows } = await pool.query(
      `insert into public.member_score_events (member_id, task_id, group_id, type, points, reason, supervisor_id)
       values ($1,$2,$3,$4,$5,$6,$7) returning id, created_at as "createdAt"`,
      [memberId, taskId || null, gid, type, pts, cleanReason || null, req.user.sub]
    );
    ok(res, rows[0]);
  } catch (e) { fail(res, e); }
});

app.get('/api/health', (req, res) => {
  pool.query('select 1').then(() => res.json({ ok: true, db: 'up' })).catch((e) => res.status(500).json({ ok: false, error: e.message }));
});

// معالج الأخطاء العام
app.use((e, req, res, next) => fail(res, e));

// Vercel: default export — محليًا: node 'api/[...path].mjs'
export default app;
const isMain = process.argv[1] && process.argv[1].endsWith('[...path].mjs');
if (isMain) {
  const port = process.env.PORT || 3001;
  app.listen(port, () => console.log(`[ctpm-api] local on :${port}`));
}
