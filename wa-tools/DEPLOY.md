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

## بعد النشر (مرة واحدة)
1. **Vercel** → المشروع → Environment Variables:
   - `VITE_GATEWAY_URL` = رابط البوابة الجديد (بدون / في النهاية)
2. **Deployments → Redeploy**
3. الموقع → Settings → كارت الواتساب:
   - «QR متاح للمسح» 🟡 → امسح **برقم المجتمع المخصص** → «الرقم مربوط» 🟢
4. أي Send Task من أي مشرف يصل الجروبات المحددة تلقائيًا

## الأمان المدمج (جاهز — لا تضبط شيئًا)
- `/site-send` محمي بدرع: قالب رسائل المهام فقط + الجروبات الخمسة فقط + حد إرسال
- لا توجد أي مفاتيح في الواجهة أو المتصفح
