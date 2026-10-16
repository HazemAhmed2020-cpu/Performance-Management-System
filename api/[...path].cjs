/**
 * CTPM API — Express على Vercel Serverless (نفس أصل الموقع: /api/*)
 * الدخول: JWT | البيانات: Neon PostgreSQL | الأمان مطبق هنا (بدل RLS)
 */
const express = require('express');
const { Pool } = require('pg');
const jwt = require('jsonwebtoken');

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
const ok = (res, data) => res.json(data);
const fail = (res, e) => {
  const msg = String(e.message || e);
  const status = /42501|Forbidden|Not authenticated/.test(msg) ? 403
    : /23514|23505|23503|55006|Title|Points|group/i.test(msg) ? 400 : 500;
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

app.post('/api/auth/login', async (req, res) => {
  try {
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
    ok(res, {
      token: sign(u),
      user: { userId: u.id, email: u.email, fullName: u.full_name, role: u.role },
    });
  } catch (e) { fail(res, e); }
});

app.get('/api/auth/me', auth, async (req, res) => {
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
app.get('/api/auth/users', auth, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'Admin فقط' });
  try {
    const { rows } = await pool.query(
      'select id, email, full_name, role, is_active from public.app_users order by created_at'
    );
    ok(res, rows);
  } catch (e) { fail(res, e); }
});

app.post('/api/auth/users', auth, async (req, res) => {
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

app.delete('/api/auth/users/:id', auth, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'Admin فقط' });
  if (req.params.id === req.user.sub) return res.status(400).json({ error: 'لا يمكن حذف حسابك الحالي' });
  try {
    const { rowCount } = await pool.query('delete from public.app_users where id=$1', [req.params.id]);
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

app.patch('/api/groups/:id', auth, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'تعديل الجروبات للأدمن فقط' });
  try {
    const { waTargetId } = req.body || {};
    const { rows } = await pool.query(
      'update public.groups set wa_target_id=$2, updated_at=now() where id=$1 returning id, wa_target_id',
      [req.params.id, waTargetId?.trim() || null]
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
              coalesce((select array_agg(mg.group_id::text order by mg.group_id)
                from public.member_groups mg where mg.member_id=m.id and mg.removed_at is null), '{}') as "groupIds"
         from public.members m where m.status <> 'archived' order by m.display_name`
    );
    ok(res, rows);
  } catch (e) { fail(res, e); }
});

app.post('/api/members', auth, async (req, res) => {
  try {
    const { displayName, groupIds, status, joinDate } = req.body || {};
    if (!displayName?.trim()) return res.status(400).json({ error: 'الاسم مطلوب' });
    const r = await asUser(req, async (c) => {
      const { rows } = await c.query(
        `insert into public.members (display_name, status, join_date) values ($1,$2,$3) returning id`,
        [displayName.trim(), status === 'inactive' ? 'inactive' : 'active', joinDate || null]
      );
      const id = rows[0].id;
      for (const gid of groupIds || []) {
        await c.query('insert into public.member_groups (member_id, group_id, added_by) values ($1,$2,$3) on conflict do nothing',
          [id, gid, req.user.sub]);
      }
      return id;
    });
    ok(res, { id: r, ok: true });
  } catch (e) { fail(res, e); }
});

app.patch('/api/members/:id', auth, async (req, res) => {
  try {
    const { displayName, status, groupIds, remove } = req.body || {};
    if (remove) {
      await asUser(req, (c) => c.query('delete from public.task_assignments where member_id=$1', [req.params.id]));
      await asUser(req, (c) => c.query('delete from public.bonus_adjustments where member_id=$1', [req.params.id]));
      await asUser(req, (c) => c.query('delete from public.member_groups where member_id=$1', [req.params.id]));
      await asUser(req, (c) => c.query('delete from public.members where id=$1', [req.params.id]));
      return ok(res, { ok: true });
    }
    const r = await asUser(req, async (c) => {
      if (displayName?.trim() || status)
        await c.query('update public.members set display_name=coalesce($2, display_name), status=coalesce($3, status) where id=$1',
          [req.params.id, displayName?.trim() || null, status || null]);
      if (Array.isArray(groupIds)) {
        await c.query('update public.member_groups set removed_at=now(), removed_by=$2 where member_id=$1 and removed_at is null', [req.params.id, req.user.sub]);
        for (const gid of groupIds)
          await c.query(`update public.member_groups set removed_at=null, removed_by=null where member_id=$1 and group_id=$2`,
            [req.params.id, gid]);
        await c.query(`insert into public.member_groups (member_id, group_id, added_by)
                       select $1, g, $3 from unnest($2::uuid[]) g on conflict do nothing`,
          [req.params.id, groupIds, req.user.sub]);
      }
      return true;
    });
    ok(res, { ok: r });
  } catch (e) { fail(res, e); }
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

app.post('/api/tasks/:id/cancel', auth, async (req, res) => {
  try {
    const { rows } = await asUser(req, (c) => c.query('select public.cancel_task($1) as cancelled', [req.params.id]));
    ok(res, { cancelled: rows[0].cancelled });
  } catch (e) { fail(res, e); }
});

app.post('/api/tasks/:id/close', auth, async (req, res) => {
  try {
    await asUser(req, (c) => c.query('select public.close_task($1)', [req.params.id]));
    ok(res, { ok: true });
  } catch (e) { fail(res, e); }
});

app.patch('/api/assignments/:id', auth, async (req, res) => {
  try {
    const { status, completionDate, notes } = req.body || {};
    if (!['pending', 'completed', 'not_completed', 'excused'].includes(status))
      return res.status(400).json({ error: 'حالة غير صحيحة' });
    const { rows } = await asUser(req, (c) =>
      c.query(
        `update public.task_assignments set status=$2,
           completion_date = case when $2='completed' then $3::date else null end,
           notes = coalesce($4, notes)
         where id=$1 returning id, status, points_earned as "pointsEarned"`,
        [req.params.id, status, status === 'completed' ? (completionDate || new Date().toISOString().slice(0, 10)) : null, notes ?? null]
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
app.get('/api/stats/members', auth, async (req, res) => {
  try {
    const from = req.query.from || '1970-01-01';
    const to = req.query.to || '2999-01-01';
    const { rows } = await pool.query('select * from public.member_stats($1::timestamptz, $2::timestamptz) order by total_points desc nulls last', [from, to]);
    ok(res, rows);
  } catch (e) { fail(res, e); }
});

app.get('/api/stats/groups', auth, async (req, res) => {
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

app.get('/api/health', (req, res) => {
  pool.query('select 1').then(() => res.json({ ok: true, db: 'up' })).catch((e) => res.status(500).json({ ok: false, error: e.message }));
});

// معالج الأخطاء العام
app.use((e, req, res, next) => fail(res, e));

// Vercel export + تشغيل محلي للاختبار
module.exports = app;
if (require.main === module) {
  const port = process.env.PORT || 3001;
  app.listen(port, () => console.log(`[ctpm-api] local on :${port}`));
}
