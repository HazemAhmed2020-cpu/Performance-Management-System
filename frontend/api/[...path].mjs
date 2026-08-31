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

app.post('/api/login', async (req, res) => {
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
    // معاملة واحدة: العضو + عضويات المجموعات — أو لا شيء (Rollback كامل)
    const id = await asUser(req, async (c) => {
      await c.query('begin');
      try {
        const ins = await c.query(
          `insert into public.members (display_name, status, join_date) values ($1,$2,$3) returning id, display_name`,
          [displayName.trim(), status === 'inactive' ? 'inactive' : 'active', joinDate || null]
        );
        if (!ins.rowCount || !ins.rows?.length) throw new Error('فشل حفظ العضو في القاعدة');
        const newId = ins.rows[0].id;
        for (const gid of groupIds || []) {
          const g = await c.query(
            `insert into public.member_groups (member_id, group_id, added_by) values ($1,$2,$3)
             on conflict (member_id, group_id) do update set removed_at = null, removed_by = null
             returning member_id`,
            [newId, gid, req.user.sub]
          );
          if (!g.rowCount) throw new Error('فشل ربط العضو بالمجموعة');
        }
        await c.query('commit');
        return newId;
      } catch (e) {
        await c.query('rollback');
        throw e;
      }
    });
    // لا نصل هنا إلا بعد INSERT مؤكد (rowCount + returning) و commit ناجح
    ok(res, { id, ok: true });
  } catch (e) { fail(res, e); }
});

app.post('/api/member-update', auth, async (req, res) => {
  const memberUpdateId = (req.body || {}).id;
  try {
    const { displayName, status, groupIds, remove } = req.body || {};
    if (remove) {
      await asUser(req, (c) => c.query('delete from public.member_score_events where member_id=$1', [memberUpdateId]));
      await asUser(req, (c) => c.query('delete from public.task_assignments where member_id=$1', [memberUpdateId]));
      await asUser(req, (c) => c.query('delete from public.bonus_adjustments where member_id=$1', [memberUpdateId]));
      await asUser(req, (c) => c.query('delete from public.member_groups where member_id=$1', [memberUpdateId]));
      await asUser(req, (c) => c.query('delete from public.members where id=$1', [memberUpdateId]));
      return ok(res, { ok: true });
    }
    const r = await asUser(req, async (c) => {
      if (displayName?.trim() || status)
        await c.query('update public.members set display_name=coalesce($2, display_name), status=coalesce($3, status) where id=$1',
          [memberUpdateId, displayName?.trim() || null, status || null]);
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
