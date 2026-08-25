# Performance Management System

**CTPM** — Community Task & Performance Management System: نظام ويب داخلي للمشرفين لإدارة الـ Community (Media Community أولاً): Groups/Members/Tasks ديناميكية + متابعة تنفيذ كل عضو + نقاط وإحصائيات تلقائية + إشعارات n8n/WhatsApp.

## حالة المشروع

| المرحلة | الحالة | المخرجات |
|---|---|---|
| **M0** تحليل المتطلبات | ✅ معتمد (v0.2) | `docs/01-requirements-analysis.md` |
| **M1** المعمارية + ERD | ✅ معتمد (v0.2) | `docs/02-architecture-and-erd.md` |
| **M2** قاعدة البيانات | ✅ مكتملة — 50 اختباراً ناجحاً | `db/` (Migrations + RLS + RPCs + Views + Seed + Tests) |
| **M3** أساس الـ Frontend | ✅ مكتملة — معاينة حية **تفاعلية** | React + TS + Vite + RTL + Auth (Demo/Supabase-ready) + Layout + UI Kit + مصفوفة تقييم Group Details + نافذة تقييم + Send Task حقيقي على الديمو |
| **M4** Groups + Members | ⬜ | |
| **M5** Tasks + إشعارات n8n | ⬜ | Evolution API (Dry-Run أولاً) |
| **M6** الحالات + النقاط + Overdue | ⬜ | |
| **M7** Dashboard + التقارير | ⬜ | |
| **M8** Settings + Polish + القبول | ⬜ | |

## القرارات المعتمدة
- **D-01:** نقاط Late = كاملة (المحاسبة عبر On-Time Rate والتقارير)
- **D-02:** قناة الإشعار = WhatsApp عبر n8n — **Evolution API self-hosted** (بدء Dry-Run)
- **D-03:** Supervisor = صلاحية شاملة عدا Settings/المشرفين/الـ Groups
- **Q-2:** تفعيل assignment_history ✅
- الـ Stack: React + TypeScript + Supabase (Postgres + Auth + RLS) + n8n

## هيكل المجلدات
```
community-task-system/
├── docs/     وثائق التحليل والمعمارية
├── db/       Migrations + RLS + RPCs + Views + Seed + اختبارات محلية
└── frontend/ تطبيق React + TS — التشغيل: bash start.sh
```

## ⚠️ ملاحظة تشغيل مهمة (بيئة المعاينة)
بيئة الـ Sandbox **لا تحفظ** `node_modules` ولا العمليات الخلفية بين الجلسات.
لإعادة تشغيل المعاينة في أي وقت: `bash frontend/start.sh` — يثبّت الاعتماديات تلقائياً عند غيابها ثم يشغّل Vite على `0.0.0.0:5173` (متوافق مع البروكسي عبر `allowedHosts: true`).
