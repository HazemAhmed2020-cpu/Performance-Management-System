# 🚀 تشغيل بوابة واتساب على Northflank Sandbox (مجاني — always-on — بدون نوم)

> **القرار الرسمي (2026-10-21):** Northflank — خطة **Developer Sandbox** المجانية دايمًا:
> مشروع واحد، **2 خدمات always-on** (مش بتنام زي Railway/Render المجاني)، خدمة cron، وداتابيز.
> ملاحظة واحدة: Northflank بيطلب **بطاقة للتحقق من الهوية فقط — بدون أي خصم** على الخطة المجانية.

---

## 1) إنشاء الحساب والمشروع (مرة واحدة)

1. سجّل على **[northflank.com](https://northflank.com)** واختار خطة **Sandbox** (Free).
2. أضف البطاقة لما يطلبها — **للتحقق فقط، الخصم $0**.
3. أنشئ مشروعًا باسم `ctpm` — **المنطقة: أقرب حاجة لأوروبا** (London أو Netherlands؛ الداتابيز بتاعتنا في Frankfurt). ⚠️ المنطقة **مبتتغيرش بعد الإنشاء**.

## 2) إنشاء الخدمة (Combined Service)

1. **+ Create new ← Service ← Combined**.
2. **Repository:** اربط GitHub واختار `HazemAhmed2020-cpu/Performance-Management-System` — فرع **`main`**.
3. **Build options:**
   - Type: **Dockerfile**
   - Dockerfile path: **`wa-tools/Dockerfile`**
   - Build context: **`wa-tools`**
4. **Compute plan:** اختار **Micro (0.2 vCPU / 512 MB — مجاني)**.
5. **Ports ← Add port:**
   - Port: **`3978`** · Protocol: **HTTP** · Accessibility: **Public** · Name: `http`
   - Northflank هيديك عنوان عام على طول: `https://http--<اسم الخدمة>--<random>.code.run` (بشهادة TLS تلقائية)
6. **Environment variables (Runtime — مش Build):** أضف الخمسة دول بالظبط:

| الاسم | القيمة |
|---|---|
| `WA_MODE` | `persist` |
| `WA_IDLE_LOGOUT_MIN` | `0` |
| `WA_ALLOWED_ORIGINS` | `https://epnu-management.vercel.app,https://zoom-tech.vercel.app` |
| `WA_ADMIN_TOKEN` | *(التوكن الطويل المولّد — في رسالة الإعداد)* |
| `CREDS_DB_URL` | *(رابط دور `wa_creds_role` في Neon — في رسالة الإعداد)* |

7. **Create / Deploy** — أول بيلد بياخد 2–4 دقايق. كل push على `main` بعد كده بيعمل deploy تلقائي.

## 3) التأكد إنها حية

```bash
curl https://<الرابط>.code.run/health        # → {"ok":true,...}
curl https://<الرابط>.code.run/state         # → ماسك (بدون التوكن)
```

اللوغز في Service ← **Logs** لازم يظهر فيها:
```
[wa] Baileys Gateway on :3978
[wa] 🗄️ creds store (Neon) متصل
[wa] الوضع: persist (ربط دائم)
```

## 4) ربط واتساب (مرة واحدة — كود الاقتران)

الـ QR من IPs الداتاسنتر واتساب بيرفضه — **كود الاقتران هو الطريقة**:

```bash
curl -X POST https://<الرابط>.code.run/pairing-code \
  -H "Content-Type: application/json" \
  -H "X-Gateway-Token: <WA_ADMIN_TOKEN>" \
  -d '{"phone":"201XXXXXXXXX"}'
```

→ هيطلعلك كود `ABCD-1234` — على رقم الإرسال: **Settings ← Linked devices ← Link a device ← Link with phone number instead** ← اكتب الكود.

**بعد الربط:** الجلسة بتتحفظ تلقائيًا في Neon (`wa_creds`) — أي restart أو deploy جديد بيرجع يدخل **لوحده من غير مسح ولا كود تاني**.

## 5) الواجهة (Vercel) — 4 متغيرات

Vercel Project ← Settings ← Environment Variables:

| الاسم | القيمة |
|---|---|
| `VITE_GATEWAY_URL` | `https://<الرابط>.code.run` |
| `WA_GATEWAY_URL` | نفس القيمة |
| `VITE_GATEWAY_TOKEN` | قيمة `WA_ADMIN_TOKEN` |
| `WA_GATEWAY_TOKEN` | نفس القيمة |

بعدها **Redeploy** — كارت Settings هيظهر متصل + زر «🔗 اربط الجروبات تلقائيًا».

## 6) n8n — استيراد الـ workflowين

1. `n8n/ctpm-whatsapp-workflow.json` → استيراد في n8n Cloud ← تعديل HTTP Node بعنوان البوابة والتوكن ← Activate.
2. `n8n/ctpm-gateway-keep-awake.json` → نفس الخطوات (بينغز `/health` كل 10 دقايق — احتياط إضافي رغم إن الخدمة always-on).

---

## استرجاع / طوارئ

- **الخدمة ماتت؟** Northflank بيرجّعها لوحدها (restart policy) والجلسة بترجع من Neon.
- **البطاقة:** الخطة Sandbox مبيتخصمش منها حاجة؛ أي خصم = غلط، اعمل pause للخدمة فورًا.
- **نقل لمضيف تاني بعدين:** نفس الـ Dockerfile يشتغل على أي Docker host — انسخ الخمس متغيرات وغير `VITE_GATEWAY_URL` على Vercel وخلاص.
