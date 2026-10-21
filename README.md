# Community Task & Performance Management System

نظام ويب داخلي للمشرفين لإدارة الـ Community (حاليًا: **Media Committee | 2026–27**): Groups/Members/Tasks ديناميكية + متابعة تنفيذ كل عضو + نقاط وإحصائيات تلقائية + إشعارات n8n/WhatsApp.

## حالة المشروع

| المرحلة | الحالة | المخرجات |
|---|---|---|
| **M0** تحليل المتطلبات | ✅ معتمد (v0.2) | `docs/01-requirements-analysis.md` |
| **M1** المعمارية + ERD | ✅ معتمد (v0.2) | `docs/02-architecture-and-erd.md` |
| **M2** قاعدة البيانات | ✅ مكتملة — 50 اختباراً ناجحاً | `db/` (Migrations + RLS + RPCs + Views + Seed + Tests) |
| **M3** أساس الـ Frontend | ✅ مكتملة — معاينة حية **تفاعلية** | React + TS + Vite + RTL + Auth (Demo/Supabase-ready) + Layout + UI Kit + مصفوفة تقييم Group Details + نافذة تقييم + Send Task حقيقي على الديمو |
| **M4** Groups + Members | ✅ مكتملة | صفحات Groups/Members + CRUD + منع تكرار العضو (idempotency) |
| **M5** Tasks + الإشعارات | ✅ مكتملة | Send Task + توزيع إشعار لكل جروب عبر بوابة واتساب (Baileys) + Dry-Run + Idempotency |
| **M6** الحالات + النقاط + Overdue | ✅ مكتملة | حالات التخصيص + النقاط التلقائية + الحسم + سجل التغييرات |
| **M7** Dashboard + التقارير | ✅ مكتملة | لوحة الإحصائيات + member_stats/group_stats + أعلى المساهمين |
| **M8** Settings + Polish + القبول | ✅ مكتملة | إدارة المشرفين + ربط واتساب + مزامنة JIDs |

## القرارات المعتمدة
- **D-01:** نقاط Late = كاملة (المحاسبة عبر On-Time Rate والتقارير)
- **D-02:** قناة الإشعار = WhatsApp عبر n8n — **Evolution API self-hosted** (بدء Dry-Run)
- **D-03:** Supervisor = صلاحية شاملة عدا Settings/المشرفين + **إنشاء Group مسموح للأدمن والمشرف** (تحديث 2026-08-26 — التعديل/الأرشفة للأدمن فقط)
- **Q-2:** تفعيل assignment_history ✅
- الـ Stack: React + TypeScript + Supabase (Postgres + Auth + RLS) + n8n

## هيكل المجلدات
```
community-task-system/
├── docs/     وثائق التحليل والمعمارية
├── db/       Migrations + RLS + RPCs + Views + Seed + اختبارات محلية
├── wa-tools/ بوابة WhatsApp (Baileys) — ربط الجروبات + استخراج JIDs + درع الإرسال
└── frontend/ تطبيق React + TS — التشغيل: bash start.sh
```

## 🚀 النشر على Vercel

1. ارفع الريبو لـ GitHub (تم بالفعل) ثم Vercel → **Add New Project** → اختر الريبو
2. **Root Directory:** `frontend` (مهم!)
3. Framework Detect: **Vite** تلقائي — Build: `npm run build` — Output: `dist`
4. **Environment Variables** (التفاصيل الكاملة في `frontend/.env.example`):
   - `DATABASE_URL` — رابط Neon **المباشر** (بدون `-pooler`) — قاعدة البيانات + الـ API
   - `JWT_SECRET` — سر الجلسات (مثال قوي: `ctpm-prod-9f4e2b7a1c8d3f6e`)
   - `WA_GATEWAY_URL` — رابط بوابة الواتساب على Railway **(سيرفر-سايد، بدون `VITE_`)**
   - `WA_GATEWAY_TOKEN` — نفس `WA_ADMIN_TOKEN` على Railway **(سيرفر-سايد)**
     → مطلوبين لزر «🔗 اربط الجروبات تلقائيًا» في Settings
   - `VITE_GATEWAY_URL` — نفس رابط البوابة (للفتحة من المتصفح: QR وحالة الربط)
   - `VITE_GATEWAY_TOKEN` — اختياري: لكشف أسماء الجروبات والـ JIDs في Settings
   - (اختياري للديمو المحلي فقط: `VITE_ADMIN_*` — ⚠️ بتتخبز في الـ bundle المنشور،
     فـ**لازم تختلف** عن كلمة سر الأدمن الحقيقية في Neon)
5. Deploy — إعدادات SPA جاهزة في `frontend/vercel.json` (كل المسارات ترجع للتطبيق)

> **ملاحظة معمارية:** Vercel يشغّل واجهة الموقع فقط. بوابة الواتساب (`wa-tools/`)
> خدمة Node دائمة التشغيل — تُستضاف على VPS وتُربط عبر `VITE_GATEWAY_URL`.

## 🗄️ قاعدة البيانات: Neon PostgreSQL
- الـ Schema الكامل في `db/neon-schema.sql` (مطبق بالفعل على مشروع Neon)
- الـ API في `frontend/api/[...path].mjs` — Express على Vercel Serverless (JWT + bcrypt داخل PG)
- الدخول الحقيقي: بريد حساب الأدمن (مخزن bcrypt داخل Neon) — **لا يُكتب في الريبو**.
  أنشئه من SQL Editor بالخطوات في `db/README.md`، واضبط `VITE_BUILTIN_ADMIN_EMAIL` لو محتاج الواجهة تعرفه.
