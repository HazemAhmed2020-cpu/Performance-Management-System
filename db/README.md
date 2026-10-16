# 🗄️ CTPM Database — دليل التنفيذ والتشغيل

قاعدة بيانات **Community Task & Performance Management System** (MVP) — مطابقة تماماً لمواصفات `docs/02-architecture-and-erd.md`، ومُختبرة محلياً على PostgreSQL 17 بـ **50 اختباراً ناجحاً** ✅.

---

## 📁 الملفات

| الملف | المحتوى |
|---|---|
| `migrations/0001_schema.sql` | الجداول العشرة + كل القيود والفهارس والـ Unique Constraints |
| `migrations/0002_triggers.sql` | الحارسان (المهام/السجلات) + منطق النقاط والحسم + سجل التغييرات + updated_at |
| `migrations/0003_rls.sql` | كل سياسات RLS + سحب صلاحيات الكتابة من سجلات التدقيق (Defense in Depth) |
| `migrations/0004_functions.sql` | الـ RPCs: `send_task` / `cancel_task` / `close_task` / `add_task_member` |
| `migrations/0005_views.sql` | `v_active_memberships` / `v_overdue_assignments` / `member_stats` / `group_stats` / `top_contributors_simple` |
| `seed.sql` | الإعدادات الافتراضية + الـ 8 Groups للـ Media Committee \| 2026–27 |
| `migrations/0006_media_committee_2026_27_groups.sql` | الانتقال من Media Community: أرشفة الـ 5 القديمة + تصفير كل `wa_target_id` قديم + إدراج الـ 8 الجديدة |
| `local_tests/` | بيئة اختبار محلية تحاكي Supabase + 50 سيناريو اختبار |

---

## 🚀 التنفيذ على Supabase (مرة واحدة)

1. أنشئ مشروع Supabase جديداً.
2. من **SQL Editor** نفّذ الملفات **بالترتيب**:
   `0001` → `0002` → `0003` → `0004` → `0005` → `0006` → `seed.sql`
   *(أو عبر CLI: `supabase db push` بعد وضعها في `supabase/migrations`)*.
3. **إنشاء أول Admin:**
   - من **Authentication → Users → Add user**: أنشئ المستخدم الأول (Email + Password).
   - من **SQL Editor**:
     ```sql
     insert into public.app_users (id, email, full_name, role)
     select u.id, u.email, 'اسم الأدمن', 'admin'
     from auth.users u where u.email = 'admin@example.com';
     ```
   - بعد ذلك: كل إدارة المشرفين تتم من صفحة Settings داخل التطبيق.

## 🔒 ملاحظات أمنية مطبقة (مُختبرة)

- **RLS مفعّلة على كل الجداول** — `anon` لا يرى أي شيء، والكتابة موزعة حسب الدور (مصفوفة §8 في وثيقة المعمارية).
- **الإنشاء الذرّي فقط:** لا يمكن إنشاء Task/Assignment مباشرة من العميل — فقط عبر `send_task()`.
- **الحالات المحمية:** `cancelled` تُضبط حصراً عبر `cancel_task()`، والإغلاق عبر `close_task()` (علم معاملة داخلي لا يمكن للعميل تزويره عبر PostgREST).
- **نقاط المهمة مجمدة بعد الإرسال**، وسجلات مهمة مغلقة/ملغاة مقفلة.
- **سجلات التدقيق** (`notification_logs`, `assignment_history`): قراءة فقط للجميع — الكتابة لـ service_role/التريغر.
- **التفريد الجذري:** `UNIQUE(task_id, member_id)` — عضو في 3 مجموعات مستهدفة = سجل واحد.
- **Idempotency للإشعارات:** `UNIQUE(task_id, event, attempt)`.

## ✅ تغطية الاختبارات المحلية (50 Check)

تفريد التخصيص واستثناء غير النشطين • snapshot النقاط والمجموعات • صلاحيات RLS لكل دور • رفض الحالات غير الصحيحة • Late بنقاط كاملة (D-01) • تصفير الحسم عند العودة لـ pending • معادلات member_stats/group_stats/top_contributors (أمثلة رقمية 0.5 / 0.6667 / NULL-for-excused) • cancel/close_task وكل ما يترتب عليهما • جمود النقاط • assignment_history • add_task_member • كتابة service_role للـ logs + Idempotency.

**تشغيلها محلياً (تتطلب PostgreSQL):**
```bash
sudo -u postgres createdb ctpm_test
sudo -u postgres psql -v ON_ERROR_STOP=1 -d ctpm_test \
  -f local_tests/00_test_env.sql -f migrations/000*.sql -f local_tests/10_seed_test_data.sql
sudo -u postgres psql -v ON_ERROR_STOP=1 -d ctpm_test -f local_tests/20_tests.sql
```

## 📲 ربط WhatsApp (M5)

العمود اللي بيوجّه رسالة الـ Task فعليًا هو **`groups.wa_target_id`** (JID الجروب)،
ويُملأ من بوابة واتساب في `wa-tools/` — بثلاث طرق:

1. **الاكتشاف التلقائي بالاسم** — اربط الرقم بمسح QR، والبوابة تطابق أسماء الجروبات
   في واتساب مع أسماء المجموعات **مطابقة تامة** وتستخرج الـ JIDs بنفسها
2. **الربط اليدوي** `POST /bind` — عند تعارض الأسماء (جروبين بنفس الاسم)
3. **`PATCH /api/groups/:id`** من صفحة Groups في الموقع (للأدمن)

> 🛡️ **منع التسريب للموسم القديم:** الـ JIDs الخمسة الخاصة بـ Media Community
> موجودة في قائمة حظر صريحة (`LEGACY_BLOCKED_JIDS` في `wa-tools/server.js`)،
> وأي رسالة هدفها واحد منها تُرفض بـ 403. ومفيش تخمين بالاسم إطلاقًا —
> التفاصيل والاختبارات في `docs/03-community-migration-plan.md`.

> ⚠️ **Schema Drift معلوم:** `db/neon-schema.sql` هو snapshot للقاعدة الحية على Neon،
> وهو **متقدم** على `db/migrations/`. الفروق الحالية: `groups.wa_target_id` (أُضيف في
> migration 0006)، `app_users.password_hash`، جدول `bonus_adjustments`، وجدول
> `member_score_events` — الثلاثة الأخيرة **لسه مش في الـ migrations**، بينما
> `notification_logs` موجود في الـ migrations ومش في Neon. مشروع جديد يُبنى من
> `db/migrations/` وحدها هيطلع ناقص والـ API هيكسر. راجع §7 في `docs/03`.
