# 🏗️ M1 — System Architecture & Database Design (ERD)
## Community Task & Performance Management System — Media Community (MVP)

| | |
|---|---|
| **الإصدار** | 0.2 — ✅ **معتمد** |
| **التاريخ** | 2026-08-25 — v0.1 للاستعراض ثم الاعتماد وحسم Q-1→Q-3 |
| **تعتمد على** | `01-requirements-analysis.md` v0.2 (معتمدة) — بقراراتها D-01→D-04 |
| **النطاق** | Architecture + ERD + مواصفة الجداول + RLS + n8n/WhatsApp + هيكل الـ Frontend — **بدون كود** |
| **المرحلة التالية** | M2: تنفيذ الـ Schema على Supabase → `db/` ✅ **مكتملة ومعتمدة** (50 اختباراً ناجحاً) |

> **بنود تحتاج قرارك قبل M2:** §13 (طريقة إرسال WhatsApp + جدول سجل التغييرات). الباقي جاهز للتنفيذ.

---

## 1. نظرة عامة على الـ Architecture

### 1.1 المخطط العام

```
┌──────────────────────────────────────┐
│     SPA — React + TypeScript (Vite)  │
│      متصفح المشرفين (RTL عربي)       │
└──────────┬───────────────┬───────────┘
           │ Auth (PKCE)   │ Data: PostgREST + RPC
           ▼               ▼
┌──────────────────────────────────────────────────┐
│                    SUPABASE                      │
│  • Auth: Email+Password للمشرفين فقط             │
│  • PostgreSQL + RLS (كل الجداول محمية)           │
│  • RPC: send_task() — إنشاء+ربط+تخصيص ذرّي       │
│         cancel_task() / close_task()             │
│  • Views/Functions: الإحصائيات والمؤشرات         │
│  • Edge Function: notify_task() — توقيع HMAC     │
│                   وإرسال الـ Webhook + اللوج     │
└──────────────────────┬───────────────────────────┘
                       │ HTTPS + Webhook موقّع (HMAC-SHA256)
                       ▼
┌─────────────────────────────┐        ┌───────────────────────────┐
│             n8n             │───────▶│  WhatsApp Bridge          │
│  Webhook → تحقق التوقيع →   │        │  (Evolution API أو SaaS)  │
│  إرسال للجروبات المختارة    │        │  → جروبات المجتمع فعلياً   │
└─────────────────────────────┘        └───────────────────────────┘
```

### 1.2 القرارات المعمارية (Architecture Decisions)

| # | القرار | لماذا |
|---|---|---|
| AD-01 | **بلا Backend مخصص** — SPA + Supabase (RLS + RPC) + Edge Function واحدة فقط | حجم الـ MVP لا يبرر خدمة خاصة؛ RLS يحل الصلاحيات، RPC يحل الذرّية، EF تحل الأسرار. أقل Surface ممكن للصيانة والتطفل |
| AD-02 | **`send_task()` كـ Postgres Function (RPC)** تُنفّذ: إنشاء المهمة + ربط الـ Groups + إنشاء الـ Assignments بـ `ON CONFLICT DO NOTHING` | ذرّية كاملة في معاملة واحدة — يستحيل وجود مهمة بلا سجلات أو سجلات يتيمة، والتفرید يفرضه Unique Constraint في القاعدة نفسها (BR-06) وليس منطق تطبيق |
| AD-03 | **الإشعار يخرج من Edge Function وليس من المتصفح** | سر الـ HMAC ورابط n8n لا يُكشفان للعميل أبداً، وسجل المحاولة (`notification_logs`) يُنشأ خادمياً ولا يمكن التلاعب به من المتصفح |
| AD-04 | **النظام لا يتحدث مع WhatsApp مباشرة إطلاقاً** — n8n فقط | فصل كامل: تغيير القناة/المزود لاحقاً = Workflow جديد في n8n دون نشر جديد للتطبيق (BR-28) |
| AD-05 | **Snapshot داخل كل Assignment:** النقاط (`points_snapshot`) + المجموعات (`assigned_group_ids`) | التاريخ لا يتغير رجعياً (BR-04, BR-08) وأداء الـ Groups يُحسب من بيانات مجمّدة مستقرة |
| AD-06 | **Late مشتقة وقت العرض** ولا تُخزَّن أبداً (BR-11) | مصدر حقيقة واحد (التواريخ) = استحالة التناقض |
| AD-07 | **RLS-first** — كل جدول محمٍ؛ `service_role` مستخدم فقط داخل Edge Function | الأمان على مستوى البيانات نفسها مهما تغيّرت واجهات الوصول |
| AD-08 | **SPA شبه Stateless** — كل المؤشرات مشتقة من الـ DB عبر Views/Functions؛ TanStack Query للـ Caching | لا حالة قابلة للفقدان أو التعارض؛ أي عميل يرى نفس الحقيقة فوراً |
| AD-09 | **لا DELETE لأي جدول** — لا سياسة RLS تسمح بالحذف؛ الأرشفة/الإلغاء تحديثات فقط (BR-03) | حماية مطلقة للتاريخ التقييمي |
| AD-10 | **UTC في التخزين، Africa/Cairo في الحساب والعرض** (BR-29) | سلامة الفترات والأسبوع رغم تغييرات DST |

---

## 2. المسارات الأساسية (Key Flows)

### Flow A — Login
1. المشرف يفتح الرابط → SPA يتحقق من الجلسة (Supabase PKCE).
2. لا جلسة → Login (Email+Password) → `app_users.is_active = true` مطلوب (المعطَّل يُرفض فوراً).
3. تحميل دور المستخدم (admin/supervisor) → توجيه الـ UI وحجب ما لا يملكه (والـ RLS خط الدفاع الثاني خلفه).

### Flow B — Send Task (القلب)
1. المشرف يملأ الـ Modal: Title / Description / Deadline اختياري / Points / Groups.
2. الـ SPA يستدعي RPC **`send_task(payload)`** الذي في معاملة واحدة:
   a. يتحقق: الدور admin/supervisor + كل الـ Groups المختارة `active`.
   b. `INSERT INTO tasks` (status=active, created_by, sent_at=now()).
   c. `INSERT INTO task_groups` للمجموعات المختارة.
   d. يختار أعضاء `status='active'` بخصوصية نشطة في أي من المجموعات المختارة.
   e. `INSERT INTO task_assignments` لكل عضو: `points_snapshot = task.points`، `assigned_group_ids = تقاطع عضويات العضو النشطة مع المجموعات المستهدفة`، status=pending — **`ON CONFLICT (task_id, member_id) DO NOTHING`** (التفرید الجذري حتى مع التزامن).
   f. يعيد `{task_id, assignments_created, groups}`.
3. الـ SPA يستدعي Edge Function **`notify_task(task_id)`** (بمفتاح جلسة المستخدم):
   a. تتحقق EF من الدور + أن المهمة لم يسبق إشعارها بنجاح لنفس الحدث (Idempotency).
   b. تنشئ سطر `notification_logs` (status=pending, attempt=N, payload كامل، unique key = task_id+event+attempt).
   c. تبني الـ Payload (§9.1) وتوقّعه **HMAC-SHA256** وتضيف Timestamp.
   d. POST إلى n8n → يقرأ الرد ويثبّت اللوج: `sent` أو `failed` + نص الخطأ.
4. **فشل n8n لا يفشل المهمة أبداً** (BR-05) — تظهر علامة فشل الإشعار على المهمة + زر **Resend** (attempt=N+1).
5. الـ SPA يعرض رسالة نجاح/تحذير مركّبة: "أُنشئت المهمة ووُزّعت على X عضو — الإشعار: أُرسل / فشل (أعد الإرسال)".

### Flow C — تحديث حالة عضو في مهمة
1. من جدول الـ Group Details → نقر على الـ Status Badge → اختيار الحالة (+ Completion Date افتراضياً اليوم وقابل للتعديل + Note اختيارية أو Quick Note).
2. `UPDATE task_assignments` — وتريغر `before update` يفرض سلامة البيانات:
   - `completed` يتطلب `completion_date` ويلغيه لأي حالة أخرى (تصفيره).
   - `points_earned = points_snapshot` عند completed (نقاط كاملة — D-01)، وإلا 0.
   - `finalized_at = now()` عند أول انتقال لحالة محسومة، ويُصفَّر عند العودة إلى pending.
   - يمنع التعديل إذا المهمة `completed` (مغلقة) أو `cancelled`.
   - يكتب سطراً في `assignment_history` (إن فُعّل — §13).
3. يُحدَّث `updated_by / updated_at` تلقائياً (هوية المستخدم من `auth.uid()`).

### Flow D — إلغاء/إغلاق مهمة
- **`cancel_task(task_id)`** (RPC ذرّي): المهمة → cancelled + كل سجلاتها `pending` → `cancelled` (خارج كل الإحصائيات)، والمحسومة تحتفظ بنقاطها (BR-18).
- **`close_task(task_id)`**: المهمة → completed + closed_at/by — يجمّد تحديث السجلات (الـ UI يعرض اقتراح "جاهزة للإغلاق" عندما تكون كل السجلات محسومة — BR-17).

### Flow E — التقرير الأسبوعي
استعلام واحد على `task_assignments` مع نافذة [من، إلى] بتوقيت Cairo (بداية الأسبوع من Settings — افتراضاً السبت):
- completed → شروط النسب على `completion_date`.
- not_completed / excused → على `finalized_at`.
- pending → مستبعد من الجدول، يظهر في قسم "مهام مفتوحة الآن" (قاعدة 10.5 في وثيقة المتطلبات).

---

## 3. ERD — مخطط الكيانات والعلاقات

### 3.1 المخطط

```
                        ┌───────────────────┐
                        │    auth.users     │  (Supabase Auth — المشرفون فقط)
                        └─────────┬─────────┘
                                  │ 1:1
                        ┌─────────▼─────────┐
                        │     app_users     │  role: admin | supervisor
                        └──┬──────┬──────┬──┘
              created_by/   │      │      │ updated_by / changed_by /
              closed_by /   │      │      │ added_by / removed_by / created_by
                            │      │      │
        ┌───────────────────▼──┐ ┌─▼──────────────┐ ┌▼──────────────────────┐
        │        tasks          │ │ notification_  │ │  assignment_history   │
        │ status: active/       │ │ logs           │ │  (اختياري — §13)      │
        │  completed/cancelled  │ │ UNIQUE(task_id,│ │  from→to, who, when   │
        └──┬──────────┬────────┘ │  event,attempt)│ └───────────┬───────────┘
           │1:N       │1:N       └───────┬───────┘             │N:1
           │          └──────────────────┼─────────────────────┘
           │                             │N:1 (task_id)
   ┌───────▼────────┐            ┌───────▼────────────┐
   │   task_groups   │            │  task_assignments  │ ★ جدول قلب النظام
   │ UNIQUE(task_id, │            │ UNIQUE(task_id,    │   status: pending/completed/
   │        group_id)│            │        member_id)  │   not_completed/excused/cancelled
   └───────┬────────┘            │ points_snapshot,   │
           │N:1                   │ assigned_group_ids │
   ┌───────▼────────┐            └───┬──────────┬─────┘
   │     groups      │                │N:1       │N:1
   │ channel_type +  │◄───────┐      │          │
   │ channel_config  │        │      │          │
   │ status: active/ │        │      │          │
   │  archived       │        │      │          │
   └──┬──────────────┘        │      │          │
      │1:N                    │      │          │
   ┌──▼──────────────┐   1:N   │   ┌──▼─────────▼──┐
   │  member_groups   │────────┘   │    members     │
   │ PK(member_id,    │            │ status: active/
   │     group_id)    │            │  inactive/archived
   │ removed_at null  │            └────────────────┘
   └──────────────────┘
                                              ┌──────────────┐
   settings (key-value) — مستقلة              │   (Views)    │
   week_start_day, default_points_presets...  │ v_member_stats│
                                              │ v_group_stats │
                                              │ v_overdue...  │
                                              └──────────────┘
```

### 3.2 جدول العلاقات

| العلاقة | النوع | التفصيل |
|---|---|---|
| app_users ↔ auth.users | 1:1 | `app_users.id = auth.users.id` — المشرفون فقط |
| groups ↔ members | N:M | عبر `member_groups` (PK مركّب + `removed_at` لإيقاف العضوية مع حفظ آخر حالة) |
| tasks ↔ groups | N:M | عبر `task_groups` — **المجموعات المختارة عند الإرسال فقط** |
| tasks ↔ task_assignments | 1:N | سجل لكل عضو مستهدف — التفريد `UNIQUE(task_id, member_id)` |
| members ↔ task_assignments | 1:N | كل تاريخ تقييم العضو |
| tasks ↔ notification_logs | 1:N | محاولة لكل (حدث، رقم) — `UNIQUE(task_id, event, attempt)` |
| task_assignments ↔ assignment_history | 1:N | (اختياري) سطر لكل تغيير حالة |

---

## 4. مواصفة الجداول التفصيلية

> الاتفاقيات العامة: كل PK من نوع `uuid` (باستثناء history) بـ `gen_random_uuid()`، كل الطوابع الزمنية `timestamptz` بالـ UTC، وكل FK بـ `ON DELETE RESTRICT` (لا حذف أصلاً — AD-09)، وعمود `updated_at` تُديره Triggers تلقائياً. ENUMs تُنفَّذ كـ `text + CHECK` لسهولة التوسع مستقبلاً.

### 4.1 `app_users` — المشرفون

| العمود | النوع | القيود | ملاحظات |
|---|---|---|---|
| id | uuid | PK, FK → auth.users | نفس معرف الـ Auth |
| email | text | NOT NULL, UNIQUE | مرآة لـ Auth للعرض فقط |
| full_name | text | NOT NULL | |
| role | text | CHECK in (`admin`,`supervisor`), default `supervisor` | |
| is_active | boolean | default true | التعطيل بدل الحذف — يمنع الدخول فوراً |
| created_at / updated_at | timestamptz | default now() | |

### 4.2 `groups` — المجموعات

| العمود | النوع | القيود | ملاحظات |
|---|---|---|---|
| id | uuid | PK | |
| name | text | NOT NULL | **UNIQUE (lower(name)) WHERE status='active'** — لا اسمان متطابقان بين النشطة |
| description | text | | اختياري |
| channel_type | text | NOT NULL, default `'whatsapp'` | قابل للتوسع: `telegram`, `discord`, `email` |
| channel_config | jsonb | NOT NULL, default `'{}'` | حسب القناة — لـ WhatsApp: `{"target": "<group JID أو معرف>"}` (§9.3) |
| status | text | CHECK in (`active`,`archived`), default `active` | الأرشفة تخفيها من التخصيص وتُبقي كل تاريخها |
| created_at / updated_at / archived_at | timestamptz | | |

**Indexes:** `(status)`؛ partial unique كما أعلاه.

### 4.3 `members` — الأعضاء (صفوف بيانات بلا حسابات — BR-01)

| العمود | النوع | القيود | ملاحظات |
|---|---|---|---|
| id | uuid | PK | **Member ID** |
| display_name | text | NOT NULL | الاسم الظاهر — الحد الأدنى من البيانات (BR-02) |
| status | text | CHECK in (`active`,`inactive`,`archived`), default `active` | active يُخصَّص للمهام الجديدة؛ inactive موقوف مؤقتاً؛ archived مخفي من القوائم |
| join_date | date | NULL | اختياري |
| created_at / updated_at / archived_at | timestamptz | | |

**Indexes:** `(status)`؛ *(اختياري لاحقاً: GIN trigram على display_name لبحث O-01).*

### 4.4 `member_groups` — العضويات

| العمود | النوع | القيود | ملاحظات |
|---|---|---|---|
| member_id | uuid | PK جزء, FK → members | |
| group_id | uuid | PK جزء, FK → groups | |
| added_at | timestamptz | default now() | |
| added_by | uuid | FK → app_users, NULL | |
| removed_at | timestamptz | NULL | وجود الصف مع removed_at=NULL = عضوية نشطة. الإزالة تُثبّت الوقت فقط (لا حذف) |
| removed_by | uuid | FK → app_users, NULL | |

**القاعدة:** كل الاستعلامات تستخدم View **`v_active_memberships`** (`WHERE removed_at IS NULL`). إعادة إضافة عضو سبق إزالته = تحديث نفس الصف (PK يمنع التكرار أصلاً). *(تاريخ عضوية كامل متعدد الفترات = v2 عبر جدول membership_log — غير مطلوب الآن لأن إحصائيات الـ Groups تعتمد على `assigned_group_ids` المجمّدة — AD-05.)*

### 4.5 `tasks` — المهام

| العمود | النوع | القيود | ملاحظات |
|---|---|---|---|
| id | uuid | PK | **Task ID** |
| title | text | NOT NULL, length ≤ 200 | |
| description | text | NULL | اختياري |
| deadline | timestamptz | NULL | اختياري — عدم وجوده = لا Late (BR-12) |
| points | integer | NOT NULL, CHECK 1..100 | النقاط الأساسية |
| status | text | CHECK in (`active`,`completed`,`cancelled`), default `active` | الحالة الصريحة المحدودة (BR-16) |
| created_by | uuid | NOT NULL, FK → app_users | |
| sent_at | timestamptz | default now() | تاريخ الإرسال — مرجع "متوسط زمن الإنجاز" |
| closed_at / closed_by | timestamptz / uuid | NULL, FK | عند الإغلاق فقط |
| updated_at | timestamptz | | |

**Indexes:** `(status, sent_at DESC)`؛ `(deadline)` WHERE status='active' AND deadline IS NOT NULL (استعلام Overdue)؛ `(created_by)`.

### 4.6 `task_groups` — ربط المهام بالمجموعات

| العمود | النوع | القيود |
|---|---|---|
| task_id | uuid | PK جزء, FK → tasks |
| group_id | uuid | PK جزء, FK → groups |
| assigned_at | timestamptz | default now() |

**Indexes:** PK يغطي البحث بالـ task؛ يُضاف `(group_id)` لصفحة الـ Group.

### 4.7 `task_assignments` ★ — سجل كل عضو في كل مهمة

| العمود | النوع | القيود | ملاحظات |
|---|---|---|---|
| id | uuid | PK | |
| task_id | uuid | NOT NULL, FK → tasks | |
| member_id | uuid | NOT NULL, FK → members | |
| status | text | CHECK in (`pending`,`completed`,`not_completed`,`excused`,`cancelled`), default `pending` | **Late ليست هنا أبداً** — مشتقة (AD-06) |
| points_snapshot | integer | NOT NULL, CHECK ≥ 1 | نسخة نقاط المهمة وقت الإرسال (BR-08) |
| points_earned | integer | NOT NULL, default 0, CHECK ≥ 0 | يحسبها التريغر: completed → كامل (D-01)، غير ذلك → 0 |
| assigned_group_ids | uuid[] | NOT NULL | Snapshot تقاطع عضويات العضو مع المجموعات المستهدفة — أساس إحصائيات الـ Groups المستقرة |
| completion_date | date | NULL | إلزامي عند completed ومحرَّم لغيره (يفرضه التريغر) — مقارنة Late: `completion_date > deadline::date` |
| finalized_at | timestamptz | NULL | أول وقت حسم (لنسب not_completed/excused في التقارير) |
| notes | text | NULL | Quick Notes أو نص حر |
| updated_by | uuid | FK → app_users, NULL | آخر من عدّل |
| updated_at / created_at | timestamptz | default now() | |

**القيود والفهارس:**
- **`UNIQUE (task_id, member_id)`** ← التفريد الجذري حتى مع التزامن والتداخل بين المجموعات (BR-06).
- Indexes: `(member_id, status)` — ملف العضو؛ `(task_id)`؛ `(finalized_at)` — التقارير الأسبوعية؛ `(completion_date)`؛ GIN `(assigned_group_ids)` — أداء الـ Groups.

### 4.8 `notification_logs` — سجل الإشعارات

| العمود | النوع | القيود | ملاحظات |
|---|---|---|---|
| id | uuid | PK | |
| task_id | uuid | NOT NULL, FK → tasks | |
| event | text | NOT NULL, default `'task.sent'` | قابل للتوسع لأحداث مستقبلية (تمديد Deadline مثلاً) |
| attempt | integer | NOT NULL, default 1, CHECK ≥ 1 | |
| status | text | CHECK in (`pending`,`sent`,`failed`), default `pending` | pending = أُنشئ ولم يصل رد بعد |
| payload | jsonb | NOT NULL | ما أُرسل فعلاً — مرجع تدقيق |
| response_summary | text | NULL | رد n8n المختصر |
| error | text | NULL | نص الخطأ عند الفشل |
| created_by | uuid | NOT NULL, FK → app_users | من أطلق المحاولة |
| created_at / sent_at | timestamptz | | |

- **`UNIQUE (task_id, event, attempt)`** ← Idempotency (BR-26).
- Indexes: `(task_id)`؛ partial `(status)` WHERE status IN (`pending`,`failed`) — زر Resend.

### 4.9 `settings` — إعدادات سلوكية (Key-Value)

| العمود | النوع | ملاحظات |
|---|---|---|
| key | text | PK |
| value | jsonb | NOT NULL |
| updated_by / updated_at | | |

**المفاتيح المعروفة في الـ MVP:** `week_start_day` (default `"sat"` — D-07)، `default_points_presets` (default `[1,3,5]`). *(رابط وسر n8n في Environment Variables وليس هنا — §11.)*

### 4.10 `assignment_history` — سجل تغيير الحالات (اختياري O-03 — بانتظار قرارك §13)

| العمود | النوع | القيود |
|---|---|---|
| id | bigint | PK, GENERATED ALWAYS AS IDENTITY |
| assignment_id | uuid | NOT NULL, FK → task_assignments |
| from_status | text | NULL (أول إنشاء = null) |
| to_status | text | NOT NULL |
| completion_date | date | NULL |
| notes | text | NULL |
| changed_by | uuid | NOT NULL, FK → app_users |
| changed_at | timestamptz | default now() |

**Index:** `(assignment_id, changed_at)`. يُكتب بتريغر — إلغاؤه لاحقاً بلا أي أثر على غيره.

### 4.11 Views / Functions للمؤشرات

| الكائن | الغرض |
|---|---|
| `v_active_memberships` | العضويات النشطة فقط (removed_at IS NULL) |
| `v_overdue_assignments` | pending + مهمة active + deadline < now — قائمة Overdue اليومية (اقتراح تحسين #1) |
| `member_stats(from, to)` (SQL Function) | كل مؤشرات قسم 10.1/10.2 لكل عضو داخل نافذة — يعتمد قاعدة النسب (10.5) |
| `group_stats(from, to)` | أداء الـ Groups من `assigned_group_ids` (completed/(total−excused−pending)) + متوسط نقاط العضو |
| `top_contributors(from, to, limit)` | الترتيب: points DESC → completed DESC → on_time_rate DESC → name ASC |

---

## 5. قواعد سلامة البيانات — الملخص التنفيذي

1. **التفريد:** `UNIQUE(task_id, member_id)` للسجلات + `UNIQUE(task_id, event, attempt)` للإشعارات + Unique اسم الـ Group النشطة — الثلاثة على مستوى القاعدة.
2. **FK RESTRICT partout** + لا سياسات DELETE إطلاقاً (AD-09).
3. **CHECKs** على كل الـ ENUMs والنطاقات (points 1..100، attempt ≥ 1...).
4. **Triggers تفرض الثوابت:** updated_at تلقائياً؛ منطق points_earned/completion_date/finalized_at (Flow C)؛ منع تعديل سجلات مهمة مغلقة/ملغاة؛ كتابة history.
5. **الذرّية:** send_task / cancel_task / close_task معاملات واحدة — لا حالة وسيطة ممكنة.
6. **التعديل بعد الإرسال:** Title/Description دائماً؛ Deadline مسموح مع إعادة اشتقاق Late تلقائياً (المشتق أصلاً — لا شيء يُعاد تخزينه سوى لا شيء لأن Late غير مخزنة ✅)؛ **Points غير مسموح بعد الإرسال** (السجلات تحمل Snapshot — تعديلها كان سيكسر مبدأ ثبات التاريخ، والقرار: منع التعديل بدل السماح بإعادة حساب رجعية).

## 6. سياسة تغيّر العضوية بعد إنشاء Task (نص صريح)

| السيناريو | ما يحدث |
|---|---|
| عضو يغادر Group بعد إرسال مهمة لها | سجلاته القائمة **لا تتغير** — يظل مطلوباً منه التسليم والمشرف يقيّمه. المهام الجديدة فقط تتأثر |
| عضو ينضم لـ Group بعد إرسال مهمة | **لا يُضاف تلقائياً** للمهمة القائمة (التخصيص لقطة زمنية لحظة الإرسال). المشرف يمكنه — إن أراد — إضافة السجل يدوياً (زر "إضافة عضو للمهمة" في Group Details — ضمن MVP بحجم صغير) |
| عضو يُأرشف | يختفي من التخصيصات الجديدة؛ سجلاته التاريخية والتقارير كما هي تماماً |
| أرشفة Group بها مهام active | تُمنع (رسالة واضحة) حتى تُغلق أو تُلغى مهامها — أو تُسمح مع تحويل سجلات أعضائها الـ pending إلى cancelled تلقائياً *(Default: المنع — أبسط وأوضح)* |

## 7. الـ Audit — هل نحتاج Audit Log؟ (إجابة سؤال البرييف)

- **الحد الأدنى الكافي في الـ MVP (معتمد):** `updated_by/updated_at` على كل سجل + `payload` كامل في `notification_logs` + `created_by` على المهام + `added_by/removed_by` على العضويات.
- **الموصى به إضافته:** `assignment_history` (جدول 4.10) — لأن الطعن الوحيد المتوقع ("أنا سلّمت بدري وغيّرتَ حالتي") يحتاج تتبع تغييرات الحالات تحديداً، لا Audit عام. تكلفته تريغر واحد.
- **Audit Log شامل لكل العمليات:** مؤجل لـ v2 (متطلبات قسم 8) — لا قيمة له الآن مقابل تعقيده.

---

## 8. نموذج الأمان والصلاحيات (RLS)

### 8.1 مصفوفة السياسات

| الجدول | SELECT | INSERT | UPDATE | ملاحظات |
|---|---|---|---|---|
| app_users | authenticated | **admin فقط** | **admin فقط** | Supervisor يرى الأسماء فقط (لعرض "من عدّل") |
| groups | authenticated | authenticated *(إنشاء مجموعة — تحديث 2026-08-26: للأدمن والمشرف)* | **admin فقط** (تعديل/أرشفة) | Supervisor: قراءة + إضافة |
| members / member_groups | authenticated | authenticated | authenticated | |
| tasks / task_groups | authenticated | authenticated | authenticated | إنشاء/إغلاق/إلغاء عبر RPC فقط |
| task_assignments | authenticated | عبر RPC أو admin | authenticated | الإدراج الجماعي عبر `send_task()` فقط |
| notification_logs | authenticated | **service_role فقط** (EF) | **service_role فقط** | غير قابلة للكتابة من المتصفح إطلاقاً — سجل تدقيق |
| assignment_history | authenticated | **تريغر فقط** | ❌ | غير قابل للتعديل من أي أحد |
| settings | authenticated | **admin فقط** | **admin فقط** | |

- **DELETE: لا سياسة على أي جدول** — الحذف مغلق لغوياً للجميع (AD-09).
- فحص الدور داخل السياسات عبر دالة `is_admin()` (تقرأ role من app_users لـ `auth.uid()`).
- `send_task/cancel_task/close_task`: تتحقق داخلياً من الدور قبل أي تنفيذ.

### 8.2 الأسرار والفصل

| السر | مكانه | من يراه |
|---|---|---|
| Anon key + URL | Env الـ SPA | عام (محمي بـ RLS) |
| Service Role key | Env الـ Edge Function فقط | لا يغادر الخادم أبداً |
| N8N Webhook URL | Env الـ Edge Function | لا يغادر الخادم |
| N8N Webhook Secret (HMAC) | Env الـ Edge Function + Env n8n | مشترك بين الطرفين فقط |
| WhatsApp credentials | داخل n8n فقط | النظام لا يعرفها أصلاً (AD-04) |

---

## 9. تكامل n8n + WhatsApp (المواصفة الكاملة)

### 9.1 الـ Payload (مثال حقيقي)

```json
{
  "event": "task.sent",
  "event_id": "task_uuid|task.sent|1",
  "timestamp": "2026-08-25T18:03:00Z",
  "task": {
    "id": "9f2c…",
    "title": "تصميم بوستر حملة رمضان",
    "description": "مطلوب 3 مقاسات…",
    "deadline": "2026-09-04T21:00:00+03:00",
    "points": 3,
    "sent_at": "2026-08-25T18:03:00+03:00",
    "app_url": "https://<app-domain>/tasks/9f2c…",
    "assigned_count": 12
  },
  "groups": [
    {
      "id": "a1b2…",
      "name": "Graphic Design",
      "channel_type": "whatsapp",
      "channel_config": { "target": "<wa-group-jid>" }
    }
  ]
}
```

- **Headers:** `X-CTPM-Event-Id` (للـ Idempotency) + `X-CTPM-Timestamp` + `X-CTPM-Signature: sha256=<HMAC-SHA256(secret, timestamp + "." + rawBody)>`.
- **لا أسماء أعضاء ولا بيانات شخصية في الإشعار** (BR-24).

### 9.2 دور الـ Workflow في n8n

1. **Webhook node** (raw body) → 2. **Code node:** تحقق التوقيع + عمر الـ Timestamp ≤ 5 دقائق + فحص `event_id` غير مكرر (Static Data) → 3. **Switch حسب `channel_type`** → 4. عقدة الإرسال (WhatsApp) **لكل Group على حدة** بديلها من `channel_config` — لا إرسال لأي جهة غير المذكورة في `groups` حصراً → 5. **Respond:** `{ok:true}` أو كود خطأ + رسالة — الـ Edge Function تثبّت النتيجة في اللوج.
- فشل عقدة إرسال لمجموعة واحدة: تُرسل البقية وتُرجع رسالة تفصيلية بالمتعثر (يظهر في اللوج).
- إضافة قناة جديدة مستقبلاً = فرع Switch جديد — **صفر تغيير في التطبيق** (AD-04).

### 9.3 ⚠️ قرار WhatsApp: كيف نرسل فعلياً؟ (مطلوب قبل M5 — لا يؤثر على M2)

نتيجة البحث (أغسطس 2026): الـ **Groups API الرسمي** في Cloud API أصبح متاحاً لكنه **يتطلب حساب Official Business Account ويسقّف المجموعة عند 8 مشاركين** ويُحاسب لكل رسالة — **غير عملي لجروبات Community**. المسارات الواقعية:

| الخيار | كيف يعمل | المزايا | العيوب |
|---|---|---|---|
| **A — Bridge مفتوح المصدر (موصى به): Evolution API** self-hosted على VPS صغير (يمكن أن يستضيف n8n نفسه) | حساب واتساب حقيقي (رقم مخصص) يرتبط بـ QR مثل WhatsApp Web، ونرسل عبر API للجروبات الفعلية | مجاني؛ يرسل **داخل جروباتكم الحقيقية**؛ n8n يتكامل معه مباشرة | مخاطرة حظر الرقم (ToS غير رسمي) — تُدار برقم مخصص وحجم إرسال منخفض (إشعارات فقط) |
| **B — SaaS مدفوع (Wassenger / Unipile ونحوها)** | نفس مبدأ A لكن مُدار | لا سيرفر تديره | اشتراك شهري |
| **C — الرسمي Cloud API 1:1** | إشعار على هواتف المشرفين فقط (بأرقامهم) | ملتزم تماماً بـ ToS | **لا يصل للجروبات نفسها** (يتحول المفهوم من إشعار جروب لإشعار أشخاص) + يحتاج Meta Business واعتماد Templates وتكلفة/رسالة |
| **D — Dry-Run الآن** | البنية كاملة والـ Workflow يسجل فقط دون إرسال فعلي حتى الحسم | لا قرارات مستعجلة | لا إشعارات في البداية |

**توصيتي:** **A** برقم واتساب مخصص للمجتمع (عزل مخاطرة الحظر عن أرقامكم الشخصية)، وD كوضع تشغيلي مؤقت حتى تجهّز الرقم والسيرفر. القرار لا يمس الـ Schema إطلاقاً — `channel_config` يحمل معرف الجروب أياً كان المرسل.

---

## 10. Frontend Architecture

### 10.1 الـ Stack

| الطبقة | الاختيار | السبب |
|---|---|---|
| الإطار | React 18 + TypeScript + Vite | متطلب البرييف + سرعة Dev |
| الـ Styling | Tailwind CSS + مكونات UI مبنية داخلياً (Button, Modal, Badge, DataTable, ConfirmDialog, EmptyState…) | اتساق + سرعة + Reusable (قواعد الجودة) |
| البيانات | TanStack Query (Server State) + Zod للتحقق | Caching/Invalidation بدل State يدوي (AD-08) |
| التوجيه | React Router | 8 مسارات (قسم 7.2 في المتطلبات) |
| الاتصال | `@supabase/supabase-js` — جلسة PKCE | |
| الاتجاه | `dir="rtl"` عربي أولاً (D-08) | |

### 10.2 هيكل المجلدات (Clean, Feature-based)

```
src/
├── app/                    # Router, Providers, Layout (Sidebar+Topbar), Guards
├── features/
│   ├── auth/               # Login, session, role guard
│   ├── dashboard/          # Cards, ActiveTasks, TopContributors, GroupsPerf
│   ├── groups/             # القائمة + Group Details (مصفوفة الحالات ★)
│   ├── members/            # القائمة + Member Performance
│   ├── tasks/              # القائمة + SendTaskModal + Resend
│   ├── performance/        # Weekly Performance
│   └── settings/           # admin فقط
│   └── <feature>/api/  components/  hooks/  types.ts
├── components/ui/          # المكونات القابلة لإعادة الاستخدام
├── lib/                    # supabase client, date/cairo tz, format, constants
├── types/                  # أنواع DB المولدة (Database types)
└── styles/
```

### 10.3 اتفاقيات الجودة (تُطبَّق من M3)
- كل استعلام/تعديل عبر Hooks باسم واضح (`useMemberStats`) — لا استدعاءات مبعثرة.
- كل Mutation حساس خلف ConfirmDialog (إرسال/إلغاء/إغلاق/أرشفة).
- Loading Skeletons + Empty States مصمَّمة + Error Boundaries مع Retry.
- تعامل موحد مع أخطاء RLS/الشبكة (Toast موحّد).
- Type Safety كامل: لا `any`؛ الأنواع مولدة من الـ Schema.

---

## 11. Environment Variables

| المتغير | أين | مثال |
|---|---|---|
| `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` | SPA | من Supabase |
| `APP_URL` | Edge Function | رابط الـ SPA (للـ app_url في الإشعار) |
| `N8N_WEBHOOK_URL` | Edge Function | `https://n8n…/webhook/ctpm-task` |
| `N8N_WEBHOOK_SECRET` | EF + n8n | سر HMAC المشترك |
| `SUPABASE_SERVICE_ROLE_KEY` | Edge Function فقط | لا يغادر الخادم |
| WhatsApp creds | داخل n8n فقط | حسب الخيار A/B/C |

## 12. الأداء والتوسع
- حجم الـ MVP المتوقع (مئات الأعضاء، آلاف السجلات/سنة): استعلامات مباشرة + الفهارس المذكورة = أداء فوري بلا أي تحسين مسبق.
- قوائم بـ Pagination (20/50) + عدّادات من الـ Views.
- نقاط التوسع المؤجلة عمداً: Materialized Views، Read Replicas، تعداد المهام المجدولة — **لا حاجة الآن** (Avoid Unnecessary Complexity).

## 13. 🔲 بنود تحتاج قرارك (قبل M2/M5)

| # | البند | الخيارات | توصيتي |
|---|---|---|---|
| Q-1 | طريقة إرسال WhatsApp (§9.3) | A Evolution self-host / B SaaS / C رسمي 1:1 / D Dry-Run | **A + D مؤقتاً** |
| Q-2 | تفعيل `assignment_history` (O-03) | مفعّل / معطّل | **مفعّل** (تريغر واحد — يحمي المشرفين) |
| Q-3 | اعتماد وثيقة M1 والانتقال إلى M2 (تنفيذ الـ Schema) | نعم / تعديلات | — |

*(يبقى D-05→D-10 على الـ Defaults المعتمدة في وثيقة المتطلبات ما لم تعترض.)*

## 14. خريطة التنفيذ القادمة

| المرحلة | ما يُبنى من هذه الوثيقة |
|---|---|
| **M2** | ✅ **مكتملة** — `db/`: Migrations للجداول/القيود/الفهارس/التريغرات + RPCs + Views + RLS + Seed + 50 اختباراً محلياً ناجحاً |
| **M3** | §10: الهيكل، Auth، الـ Layout، مكونات الـ UI |
| **M4** | جداول 4.2/4.3/4.4 في الواجهة (Groups/Members/العضويات/الأرشفة) |
| **M5** | §2 Flow B + §9: Send Task + الإشعار + اللوج + Resend |
| **M6** | §2 Flow C/D: الحالات + النقاط + Overdue |
| **M7** | الـ Views (4.11) في Dashboard وWeekly وMember Performance |
| **M8** | Settings + Polish + سيناريوهات القبول (ملحق B في المتطلبات) |

---
*مراجع §9.3 (أغسطس 2026): قيود Groups API الرسمي (OBA + سقف 8 مشاركين + فوترة لكل رسالة): unipile.com/whatsapp-group-api — حالة الإرسال للجروبات عبر API الرسمي وبدائله: unipile.com/whatsapp-api-a-complete-guide + نقاشات مطوري WhatsApp API.*
