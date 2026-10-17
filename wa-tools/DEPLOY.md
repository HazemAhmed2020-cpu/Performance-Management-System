# 🚀 نشر بوابة WhatsApp بشكل دائم (24/7)

البوابة **يجب** أن تعمل على استضافة دائمة (WhatsApp session تحتاج عملية حية دائمًا).
Vercel والبيئات المؤقتة **لا تصلح** — وهذه الحزمة جاهزة للنشر في دقائق.

## الطريقة الموصى بها: Railway (~5$/شهر، أسهل وأدق)

1. **railway.app** → سجّل بحساب GitHub
2. **New Project → Deploy from GitHub Repo** → اختر `Performance-Management-System`
3. **Settings → Root Directory** → اكتب: `wa-tools`
4. (مهم لثبات الجلسة) **Settings → Volumes → New Volume** → Mount path: `/app/.baileys_auth`
   - بدون الفوليوم: كل إعادة نشر تحتاج مسح QR من جديد
5. **Settings → Networking → Generate Domain** → انسخ الرابط (شكله `https://xxx.up.railway.app`)
6. تحقق: افتح `https://رابطك/state` → لازم JSON فيه `isReady` و `qr` و `required`

## بديل مجاني: Koyeb
- koyeb.com → Create App → GitHub → نفس الريبو → **Dockerfile** → Service port: `3978`
- ملاحظة: الفري تاير بدون Volume دائم → إعادة النشر تتطلب مسح QR جديد

## بديل VPS (Hetzner/Contabo ~4€/شهر — الأقوى)
```bash
git clone https://github.com/HazemAhmed2020-cpu/Performance-Management-System
cd Performance-Management-System/wa-tools
docker build -t ctpm-wa .
docker run -d --name ctpm-wa --restart unless-stopped \
  -p 3978:3978 -v wa-session:/app/.baileys_auth ctpm-wa
# أمامه Nginx/Caddy بشهادة HTTPS
```

## ⚙️ متغيرات البيئة على Railway (Settings → Variables)

| المتغير | مطلوب؟ | الوظيفة |
|---|---|---|
| `WA_ALLOWED_ORIGINS` | **إلزامي** | نطاق المنصة المسموح له يستدعي `/site-send` من المتصفح. مفصول بفواصل. مثال: `https://ctpm.vercel.app,http://localhost:5173` — **لو فاضي، كل إرسال من الموقع هيترفض** (Fail Closed) |
| `WA_ADMIN_TOKEN` | مستحسن | توكن أدمن البوابة — مطلوب لـ `POST /bind` ولكشف الأسماء والـ JIDs الكاملة في `/state`. لو محطّتش، البوابة بتولّده عشوائيًا وبتطبعه **مرة واحدة في اللوج** عند أول تشغيل |
| `WA_MODE` | اختياري | `oneshot` (الافتراضي — استخراج الـ JIDs ثم **فصل الربط ومسح الجلسة**، وهو الأعلى خصوصية) أو `persist` (يفضل مربوط للإرسال المستمر) |
| `WA_INITIAL_JIDS` | اختياري | override للـ JIDs المثبتة بصيغة JSON (اسم→jid). `{}` = تصفير التثبيت والاكتشاف بالاسم فقط. الافتراضي = الـ 8 JIDs المستخرجة من اقتران 2026-10-17. |
| `WA_IDLE_LOGOUT_MIN` | اختياري | في وضع `persist` بس: فصل تلقائي بعد N دقيقة خمول (الافتراضي 30، و0 = تعطيل) |
| `WA_RATE_MAX_PER_WINDOW` | اختياري | أقصى رسالة في 5 دقائق (الافتراضي 15) |
| `WA_PER_TARGET_COOLDOWN_MS` | اختياري | مهلة بين رسالتين لنفس الجروب (الافتراضي 30000) |
| `WA_MAX_PER_TARGET_PER_DAY` | اختياري | سقف يومي لكل جروب (الافتراضي 60) |

> 🔑 **أول تشغيل:** افتح Logs على Railway وانسخ `توكن أدمن البوابة: …` ثم ضعه في
> `WA_ADMIN_TOKEN` (Railway) و `VITE_GATEWAY_TOKEN` (Vercel) عشان يبقى ثابت عبر إعادة النشر.

---

## 🎯 ربط الجروبات الجديدة — 3 طرق

البوابة **مش محتاجة تعرف الـ JIDs مسبقًا**. الترتيب المفضّل:

### 1) الاكتشاف التلقائي بالاسم (الأسهل — مفيش حاجة تكتبها)
1. تأكد إن أسماء الجروبات في واتساب **مطابقة تمامًا** لأسماء المجموعات في `GROUPS` بـ `server.js`
2. اربط الرقم بمسح الـ QR
3. البوابة بتنفّذ `groupFetchAllParticipating()` وبتطابق **مطابقة تامة** (بعد تطبيع المسافات وحالة الأحرف)
4. لو فيه **جروبين بنفس الاسم** → لا تُربط تلقائيًا (غامضة) وتظهر في اللوج — استخدم الطريقة 2

> 🛡️ جروبات الكوميونيتي القديم (`LEGACY_BLOCKED_JIDS`) مستبعدة من القائمة أصلًا،
> فمستحيل تتربط بالغلط حتى لو لسه الرقم عضو فيها.

### 2) الربط اليدوي (عند تعارض الأسماء)
```bash
HOST="https://xxx.up.railway.app"
TOK="<WA_ADMIN_TOKEN>"

# شوف كل الجروبات المتاحة بأسمائها والـ JIDs (مقنّعة من غير التوكن)
curl -s "$HOST/state?token=$TOK" | jq '.groups'

# اربط مجموعة بجروب محدد
curl -s -X POST "$HOST/bind" \
  -H 'Content-Type: application/json' -H "X-Gateway-Token: $TOK" \
  -d '{"name":"Photography","jid":"120363xxxxxxxxxxx@g.us"}'

# فكّ الربط
curl -s -X DELETE "$HOST/bind/Photography" -H "X-Gateway-Token: $TOK"
```

### 3) روابط الدعوة
املأ `link` في `GROUPS` بـ `server.js` — البوابة هتنضم للجروب وتستخرج الـ JID بنفسها.
> ⚠️ الرابط بيكون مكتوب في الكود، فأزله بعد الاستخراج واعمل **Reset invite link** من واتساب.

---

## بعد النشر (مرة واحدة)
1. **Vercel** → المشروع → Environment Variables:
   - `VITE_GATEWAY_URL` = رابط البوابة الجديد (بدون / في النهاية)
   - `VITE_GATEWAY_TOKEN` = نفس قيمة `WA_ADMIN_TOKEN` (اختياري — لكشف الأسماء في Settings)
2. **Deployments → Redeploy**
3. الموقع → Settings → كارت الواتساب:
   - «QR متاح للمسح» 🟡 → امسح **برقم مخصص للكوميونيتي** → «الرقم مربوط» 🟢
4. تابع مؤشر **«مجموعات … المحلولة» (0/8 → 8/8)** في نفس الكارت
5. أي Send Task من أي مشرف يصل الجروبات المحددة تلقائيًا

## 🔒 الأمان والخصوصية المدمجة

**منع التسريب لجروبات الكوميونيتي القديم:**
- `LEGACY_BLOCKED_JIDS` — قائمة حظر صريحة، أي رسالة هدفها واحد منهم تُرفض **403**
- مفيش تخمين بالاسم — مطابقة تامة وغير غامضة فقط، والربط اليدوي مقدَّم دايمًا
- `required.json` بيتنضّف عند كل إقلاع من أي JID قديم أو مجموعة خارج الكوميونيتي الحالي
- التحقق من صيغة الـ JID (`^\d{10,25}@g\.us$`) — أرقام الأفراد مرفوضة

**حماية البوابة:**
- `/state` بترجع الأسماء والـ JIDs **مُقنّعة** من غير توكن الأدمن (كانت مكشوفة بالكامل لأي حد)
- `POST /bind` و `DELETE /bind/:name` محميّين بتوكن الأدمن
- CORS بقى **Origin allowlist** بدل `*`
- `/site-send` بيرفض أي طلب من نطاق مش في `WA_ALLOWED_ORIGINS`
- درع الإرسال: قالب رسائل المهام فقط + قائمة الجروبات المستخرجة فقط + سقف لكل جروب

**خصوصية رقم واتساب:**
- `markOnlineOnConnect: false` — الرقم مايبانش أونلاين من الربط
- الوضع الافتراضي `oneshot` بيفصل الربط ويمسح `.baileys_auth` بعد الاستخراج →
  **رقمك مايفضلش ظاهر كجهاز مرتبط** في واتساب
- في وضع `persist`: فصل تلقائي بعد خمول (`WA_IDLE_LOGOUT_MIN`)
- البوابة **لا تُرجع رقم الهاتف** في أي استجابة، ولا بتكشف أسماء الجروبات من غير توكن

> 💡 **أقوى إجراء خصوصية:** استخدم **رقم مخصص للكوميونيتي** للإرسال مش رقمك الشخصي.
> أعضاء الجروبات يقدروا يشوفوا رقم أي عضو بيبعت — دي طبيعة واتساب، مش ثغرة في البوابة.
> ورقم مخصص يعني رقمك الشخصي مايتكشفش لحد خالص.

> ⚠️ **لا تعمل commit لـ** `.baileys_auth/` أو `groups.json` أو `required.json` أو `.api-key`
> أو `.gw-admin-token` — كلها في `.gitignore`.


---

## 🆓 وصفة Render.com (الخطة المجانية المعتمدة 2026-10-17)

1. dashboard.render.com ← **New → Web Service** ← اربط GitHub ← اختر الريبو.
2. Branch: `main` — **Root Directory: `wa-tools`** — Name: `ctpm-wa-gateway` — Region: Frankfurt.
3. Instance type: **Free**.
4. Environment variables:
   | Var | Value |
   |---|---|
   | `WA_MODE` | `persist` |
   | `WA_ADMIN_TOKEN` | توكن عشوائي قوي (مثلاً `openssl rand -hex 24`) |
   | `WA_ALLOWED_ORIGINS` | `https://epnu-management.vercel.app,https://zoom-tech.vercel.app` |
   | `WA_IDLE_LOGOUT_MIN` | `0` |
5. Create Web Service ← استنى Deploy ← الرابط هيكون `https://ctpm-wa-gateway.onrender.com`.
6. **Vercel** (مشروع epnu-management ← Settings ← Environment Variables) أضف 4 وأعمل Redeploy:
   `VITE_GATEWAY_URL` + `VITE_GATEWAY_TOKEN` (للواجهة) و`WA_GATEWAY_URL` + `WA_GATEWAY_TOKEN` (للـ API server-side لزر المزامنة).
7. **منبّه ضد النوم:** UptimeRobot (مجاني) ← HTTP(S) monitor على `…/state` كل 5 دقايق — بيمنع spin-down بتاع الـ 15 دقيقة.
8. **الاقتران:** افتح `https://ctpm-wa-gateway.onrender.com/?token=<توكنك>` ← كارت «🔑 الربط بكود الاقتران» ← الرقم بصيغة دولية ← اكتب الكود في واتساب (Link with phone number instead).
   ⚠️ ديسك Render ephemeral: بعد **كل Deploy جديد** الجلسة بتتمسح → إعادة اقتران بكود جديد (دقيقتين). المنبّه بيمنع النوم مش الـ deploys.
9. اختبار: أنشئ مهمة في المنصة لفريق موجود ← الرسالة توصل للجروب.

ملاحظات: الـ QR مش مستخدم (واتساب بيرفضه من IPs السحابة) — الكود هو الطريقة الوحيدة المعتمدة.
البورت بقى ديناميكي (`PORT` من المنصة، fallback محلي 3978).

---

## 🤗 وصفة Hugging Face Spaces + Neon (المعتمدة 2026-10-18 — مجاني من غير كارت)

1. نفّذ `db/migrations/0007_wa_session_store.sql` في Neon SQL Editor (بيعمل جدول `wa_creds` + دور محدود `wa_creds_role`).
2. جهّز `CREDS_DB_URL`: من Neon ← Connection details ← انسخ الـ host وابني:
   `postgresql://wa_creds_role:a3f8c1d9e2b746509c8d1e2f3a4b5c6d@<HOST>/neondb?sslmode=require`
3. huggingface.co ← حساب بالإيميل (من غير كارت) ← **New Space**:
   SDK = **Docker** · Visibility = **Public** (المجاني) · الاسم `ctpm-wa-gateway`.
4. Space ← Settings ← **Variables and secrets** ضيف:
   `WA_MODE=persist` · `WA_IDLE_LOGOUT_MIN=0` ·
   `WA_ALLOWED_ORIGINS=https://epnu-management.vercel.app,https://zoom-tech.vercel.app` ·
   `WA_ADMIN_TOKEN=<توكنك>` · `CREDS_DB_URL=<من خطوة 2>`
5. ارفع للـ Space: Dockerfile + server.js + package.json + package-lock.json
   (git push من مجلد فاضي على الـ Space repo، أو Upload من الويب، أو سلّم الوكيل HF write token).
6. الرابط الثابت: `https://<user>-ctpm-wa-gateway.hf.space` ← حطه في Vercel:
   `VITE_GATEWAY_URL` + `WA_GATEWAY_URL` و`VITE_GATEWAY_TOKEN` + `WA_GATEWAY_TOKEN` = توكن الأدمن ← Redeploy.
7. اقتران **مرة واحدة** بكود الاقتران. بعدها أي restart للـ Space = دخول تلقائي من Neon (من غير QR/كود).
