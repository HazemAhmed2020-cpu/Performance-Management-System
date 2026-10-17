# 🏠 استضافة البوابة من جهازك (ماك) — مجاني 100% ومن غير كارت

ليه ده أفضل خيار مجاني؟ ديسك دائم (جلسة الواتساب بتفضل حتى بعد تحديث الكود)،
مفيش spin-down، ومفيش نوم طالما الخدمة شغالة — والـ KeepAlive بيقيمها لوحدها لو وقعت.

## ١) نزّل الكود (من غير توكن)
من المتصفح وأنت داخل على GitHub: صفحة الريبو ← **Code ← Download ZIP** ← فك الضغط.

## ٢) حساب ngrok مجاني (إيميل بس — من غير كارت)
ngrok.com ← سجّل ← Dashboard:
- **Your Authtoken** ← انسخه
- **Domains ← Create/Claim Domain** ← خد الدومين الثابت المجاني (شكله `xxxx.ngrok-free.app`)

## ٣) ثبّت (أمرة واحدة)
```bash
bash wa-tools/home-host/install-mac.sh /path/to/wa-tools <AUTHTOKEN> <xxxx.ngrok-free.app>
```
هيطبعلك في الآخر: الرابط الثابت + توكن الأدمن. احتفظ بيهم.

## ٤) الماك مينامش (وهو على الشاحن)
```bash
sudo pmset -c sleep 0 disksleep 0
```

## ٥) متغيرات Vercel (4) — يدوي أو سلّملي توكن Vercel وأعملهم
VITE_GATEWAY_URL / WA_GATEWAY_URL = https://<الدومين الثابت>
VITE_GATEWAY_TOKEN / WA_GATEWAY_TOKEN = <توكن الأدمن>
وبعدين Redeploy.

## ٦) الاقتران
افتح https://<الدومين الثابت>/?token=<توكن الأدمن> ← كارت «🔑 الربط بكود الاقتران» ← الرقم ← الكود في واتساب.

## تشغيل/إيقاف/لوجات
- إيقاف كامل: `bash wa-tools/home-host/uninstall-mac.sh`
- لوجات: `wa-tools/logs/gateway.log` و`ngrok.log`
- بعد أي تحديث للكود: `launchctl kickstart -k gui/$(id -u)/com.ctpm.wa-gateway` (الجلسة بتفضل — الديسك دائم)

## ⚠️ حدود الخيار ده
- الإرسال شغال طول ما الجهاز شغال وصاحي. لو الجهاز قفل: المهام بتتسجل عادي، والإرسال يستنى لحد ما يقوم.
- بديل لو عايز 24/7 من غير ما تسيب جهازك: نفس السكربت على أي جهاز قديم فاضي في البيت، أو Termux على موبايل أندرويد احتياطي (بنفس الخطوات تقريبًا).
