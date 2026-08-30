import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Card } from '@/components/ui/primitives';
import { useDemo } from '@/features/demo/DemoStore';

/**
 * كارت ربط رقم الإرسال — يتصل ببوابة الواتساب (VITE_GATEWAY_URL أو /gateway محليًا)
 * الحالات: offline (غير متصلة) | qr (متاح للمسح) | linked (الرقم مربوط) | notlinked (غير متصل)
 */

// رابط البوابة: من متغير البيئة، أو القيمة الافتراضية (بوابة Railway الدائمة — رابط عام محمي بالدرع)
const RAW_GW = (
  (import.meta.env.VITE_GATEWAY_URL as string | undefined)
  || 'https://performance-management-system-production-9599.up.railway.app'
).trim();
const GATEWAY_URL = RAW_GW.replace(/\/+$/, ''); // بدون تكرار slash
const STATE_URL = GATEWAY_URL ? `${GATEWAY_URL}/state` : '/gateway/state';

type Phase = 'checking' | 'offline' | 'qr' | 'linked' | 'notlinked';

interface GwData {
  isReady?: boolean;
  senderLinked?: boolean;
  qr?: string | null;
  required?: Array<{ name: string; jid: string | null }>;
  status?: string;
}

const PHASE_META: Record<Phase, { tone: 'rose' | 'amber' | 'green' | 'slate' | 'brand'; label: string }> = {
  checking: { tone: 'slate', label: 'جارٍ فحص البوابة…' },
  offline: { tone: 'rose', label: 'البوابة غير متصلة' },
  qr: { tone: 'amber', label: 'QR متاح للمسح' },
  linked: { tone: 'green', label: 'الرقم مربوط — الإرسال شغّال' },
  notlinked: { tone: 'slate', label: 'الرقم غير متصل' },
};

export default function WhatsAppLinkCard() {
  const { groups } = useDemo();
  const [phase, setPhase] = useState<Phase>('checking');
  const [data, setData] = useState<GwData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const poll = useCallback(async () => {
    setBusy(true);
    try {
      const res = await fetch(STATE_URL, { signal: AbortSignal.timeout(8000) });
      const text = await res.text();
      let json: GwData;
      try {
        json = JSON.parse(text) as GwData;
      } catch {
        // رجع HTML أو أي شيء غير JSON — لا نعرض QR ولا وعود تلقائية
        setPhase('offline');
        setError(
          GATEWAY_URL
            ? 'رابط البوابة لا يُرجع JSON صالحًا — تأكد من صحة VITE_GATEWAY_URL'
            : 'Vercel يستضيف الواجهة فقط — أضف رابط البوابة في VITE_GATEWAY_URL',
        );
        setData(null);
        return;
      }
      setError(null);
      setData(json);
      if (json.senderLinked) setPhase('linked');
      else if (json.qr) setPhase('qr');
      else setPhase('notlinked');
    } catch (e) {
      setPhase('offline');
      setError(e instanceof Error ? `تعذر الوصول للبوابة: ${e.message}` : 'تعذر الوصول للبوابة');
      setData(null);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    poll();
    const t = setInterval(poll, 4000);
    return () => clearInterval(t);
  }, [poll]);

  const meta = PHASE_META[phase];

  return (
    <Card className="space-y-4 md:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold text-slate-800">📲 ربط WhatsApp — رقم الإرسال</h2>
        <div className="flex items-center gap-2">
          <Badge tone={meta.tone}>{meta.label}</Badge>
          <Button variant="secondary" className="!px-3 !py-1 text-xs" disabled={busy} onClick={poll}>
            {busy ? '…' : '↻ تحديث'}
          </Button>
        </div>
      </div>

      <p className="rounded-lg bg-sky-50 px-3 py-2 text-xs leading-relaxed text-sky-800">
        ✅ معرفات الجروبات الخمسة محفوظة في قاعدة Neon. الـ QR هنا لوظيفة واحدة: ربط
        <b> رقم الإرسال المخصص للمجتمع</b> الذي يوصل إشعارات المهام للجروبات — حسابك الشخصي غير متوصل.
      </p>

      {/* منطقة الحالة */}
      {phase === 'offline' && (
        <div className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800">
          <p className="font-semibold">البوابة غير متصلة</p>
          {error && <p className="mt-1 text-xs">{error}</p>}
          {!RAW_GW && (
            <p className="mt-2 text-xs leading-relaxed">
              البوابة تحتاج استضافة دائمة (Railway/Koyeb/VPS) — الخطوات كاملة في
              <b> wa-tools/DEPLOY.md</b> بالريبو. بعد النشر: أضف
              <code dir="ltr" className="font-mono"> VITE_GATEWAY_URL </code> في Vercel ← Redeploy.
            </p>
          )}
        </div>
      )}

      {phase === 'checking' && (
        <div className="grid h-40 place-items-center rounded-xl bg-slate-50 text-sm text-slate-400">
          <span className="h-6 w-6 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
        </div>
      )}

      {phase === 'qr' && data?.qr && (
        <div className="flex flex-col items-center gap-2 rounded-xl bg-slate-50 p-4">
          <img src={data.qr} alt="WhatsApp QR" className="rounded-xl bg-white p-2 shadow" width={280} height={280} />
          <p className="text-center text-xs leading-relaxed text-slate-600">
            امسح <b>برقم المجتمع المخصص</b>: واتساب ← الإعدادات ← الأجهزة المرتبطة ← ربط جهاز
          </p>
          {data.status && <p className="text-[11px] text-slate-400">{data.status}</p>}
          <p className="text-[10px] text-slate-400">يتجدد تلقائيًا كل 4 ثوانٍ</p>
        </div>
      )}

      {phase === 'linked' && (
        <p className="rounded-lg bg-emerald-100 px-3 py-2 text-sm font-medium text-emerald-800">
          🟢 رقم الإرسال مربوط — أي Send Task من أي مشرف يوصل الجروبات المحددة تلقائيًا
        </p>
      )}

      {phase === 'notlinked' && (
        <div className="rounded-xl bg-slate-100 p-4 text-sm text-slate-700">
          <p className="font-semibold">الرقم غير متصل حاليًا</p>
          <p className="mt-1 text-xs text-slate-500">
            {data?.status || 'في انتظار QR جديد…'} — الإشعارات ستُسجل كفاشلة حتى إعادة الربط.
          </p>
        </div>
      )}

      {/* المعرفات المحفوظة في Neon */}
      <div className="rounded-xl bg-slate-50 p-3">
        <p className="mb-2 text-xs font-semibold text-slate-600">🎯 معرفات الجروبات المحفوظة في قاعدة البيانات:</p>
        <ul className="space-y-1">
          {groups.filter((g) => g.waTargetId).map((g) => (
            <li key={g.id} className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-700">{g.name}</span>
              <span dir="ltr" className="font-mono text-slate-500">{g.waTargetId}</span>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}
