import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Card } from '@/components/ui/primitives';
import { useDemo } from '@/features/demo/DemoStore';
import { useAuth } from '@/features/auth/AuthContext';
import { useToast } from '@/app/toast';
import type { SyncJidsReport } from '@/lib/types';

/**
 * كارت ربط رقم الإرسال — يتصل ببوابة الواتساب (VITE_GATEWAY_URL أو /gateway محليًا)
 * الحالات: offline (غير متصلة) | qr (متاح للمسح) | linked (الرقم مربوط) | notlinked (غير متصل)
 */

// 🔐 توكن أدمن البوابة — اختياري. من غيره /state بترجع الأسماء والـ JIDs مُقنّعة
//    (الـ QR وحالة الربط لسه شغّالين عادي). حطّه في Vercel لو عايز تشوف التفاصيل.
const GW_TOKEN = ((import.meta.env.VITE_GATEWAY_TOKEN as string | undefined) || '').trim();
const RAW_GW = (
  (import.meta.env.VITE_GATEWAY_URL as string | undefined)
  || 'https://performance-management-system-production-9599.up.railway.app'
).trim();
const GATEWAY_URL = RAW_GW.replace(/\/+$/, ''); // بدون تكرار slash
const STATE_URL = GATEWAY_URL
  ? `${GATEWAY_URL}/state${GW_TOKEN ? `?token=${encodeURIComponent(GW_TOKEN)}` : ''}`
  : '/gateway/state';

type Phase = 'checking' | 'offline' | 'qr' | 'linked' | 'notlinked';

interface GwData {
  isReady?: boolean;
  senderLinked?: boolean;
  qr?: string | null;
  mode?: 'oneshot' | 'persist';
  community?: string | null;
  resolved?: number;
  total?: number;
  required?: Array<{ name: string; jid: string | null; resolved?: boolean }>;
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
  const { groups, syncGroupTargets } = useDemo();
  const { user } = useAuth();
  const { push } = useToast();
  const isAdmin = user?.role === 'admin';
  const [phase, setPhase] = useState<Phase>('checking');
  const [data, setData] = useState<GwData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [report, setReport] = useState<SyncJidsReport | null>(null);

  /**
   * 🔗 الربط الأوتوماتيك: يسحب الـ JIDs اللي البوابة حلّتها من واتساب
   * ويكتبها في مجموعات المنصة — من غير نسخ يدوي.
   */
  async function onSync() {
    setSyncing(true);
    try {
      const r = await syncGroupTargets();
      setReport(r);
      const n = r.bound?.length ?? 0;
      if (n > 0) push(`✅ اتربط ${n} مجموعة بالـ JIDs الجديدة من واتساب`, 'success');
      else if ((r.alreadyOk?.length ?? 0) > 0) push('كل المجموعات مربوطة صح بالفعل', 'success');
      else push('مفيش مجموعة اتربطت — راجع التقرير تحت (تعارض أسماء أو الجروب مش موجود)', 'error');
      poll();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'فشلت المزامنة';
      setReport(null);
      push(msg, 'error');
    } finally {
      setSyncing(false);
    }
  }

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
          {isAdmin && (
            <Button variant="primary" className="!px-3 !py-1 text-xs" disabled={syncing} onClick={onSync}>
              {syncing ? 'جارٍ الربط…' : '🔗 اربط الجروبات تلقائيًا'}
            </Button>
          )}
        </div>
      </div>

      <p className="rounded-lg bg-sky-50 px-3 py-2 text-xs leading-relaxed text-sky-800">
        📲 الربط هنا بيتم بـ <b>كود الاقتران</b> (مش QR — واتساب بيرفض الـ QR من IPs السحابة):
        رقم الإرسال المخصص للكوميونيتي بيتربط مرة واحدة، والبوابة بتجيب كل جروبات الرقم
        وبتحلّ الـ JID لكل مجموعة <b>بالمطابقة التامة لاسمها</b> تلقائيًا — من غير ما تعرف الـ JIDs beforehand.
        <br />
        🔒 الوضع <b>{data?.mode === 'persist' ? 'الدائم (persist)' : 'الاستخراج ثم الفصل (oneshot)'}</b>
        {data?.mode !== 'persist' && ' — بعد اكتمال الاستخراج البوابة بتفصل الربط وتمسح الجلسة، فرقمك مايفضلش ظاهر كجهاز مرتبط.'}
        <br />
        🧠 جلسة الربط محفوظة في Neon: أي restart للاستضافة بيرجّع الدخول لوحده من غير كود جديد.
      </p>

      {/* تقدم حلّ المجموعات */}
      {typeof data?.total === 'number' && data.total > 0 && (
        <div className="rounded-lg bg-slate-50 px-3 py-2">
          <div className="mb-1 flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-600">
              🎯 مجموعات {(data.community) || 'الكوميونيتي'} المحلولة
            </span>
            <span dir="ltr" className="font-mono text-slate-500">
              {data.resolved ?? 0}/{data.total}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all"
              style={{ width: `${Math.round(((data.resolved ?? 0) / data.total) * 100)}%` }}
            />
          </div>
          {(data.resolved ?? 0) < data.total && (
            <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
              الباقي بيتحلّ تلقائيًا لو اسم الجروب في واتساب مطابق تمامًا لاسم المجموعة.
              لو فيه تعارض أسماء (مثلاً جروبين بنفس الاسم) اربطه يدويًا:
              <code dir="ltr" className="mx-1 font-mono text-[10px]">POST /bind</code>
              بتوكن الأدمن — التفاصيل في <b>wa-tools/DEPLOY.md</b>.
            </p>
          )}
        </div>
      )}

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

      {/* تقرير آخر مزامنة */}
      {report && (
        <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-slate-700">📋 تقرير آخر مزامنة</p>
            <span dir="ltr" className="font-mono text-[11px] text-slate-500">
              {report.bound?.length ?? 0}/{report.totalGroups ?? groups.length} مربوط
            </span>
          </div>

          {!!report.bound?.length && (
            <ul className="space-y-1">
              {report.bound.map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-2 rounded-lg bg-emerald-50 px-2 py-1 text-xs">
                  <span className="font-medium text-emerald-900">✅ {b.name}</span>
                  <span dir="ltr" className="font-mono text-[10px] text-emerald-700">{b.jid}</span>
                </li>
              ))}
            </ul>
          )}

          {!!report.ambiguous?.length && (
            <ul className="space-y-1">
              {report.ambiguous.map((a) => (
                <li key={a.name} className="rounded-lg bg-amber-50 px-2 py-1 text-xs text-amber-900">
                  ⚠️ <b>{a.name}</b> — فيه {a.candidates.length} جروبات واتساب بنفس الاسم، فماتربطتش تلقائيًا.
                  اربطها يدويًا: <code dir="ltr" className="font-mono text-[10px]">POST /bind</code>
                </li>
              ))}
            </ul>
          )}

          {!!report.noMatch?.length && (
            <p className="rounded-lg bg-slate-50 px-2 py-1 text-xs text-slate-600">
              🔍 مالهاش جروب مطابق في واتساب: {report.noMatch.join('، ')} —
              تأكد إن اسم الجروب في واتساب مطابق تمامًا لاسم المجموعة.
            </p>
          )}

          {!!report.clearedBlocked?.length && (
            <p className="rounded-lg bg-rose-50 px-2 py-1 text-xs text-rose-800">
              🛡️ اتصفّرت أهداف قديمة (جروبات الكوميونيتي السابق): {report.clearedBlocked.map((c) => c.name).join('، ')}
            </p>
          )}

          {!report.gatewayReady && (
            <p className="rounded-lg bg-rose-50 px-2 py-1 text-xs text-rose-800">
              ⚠️ رقم الإرسال مش متصل بالبوابة حاليًا — اربطه بكود الاقتران من صفحة البوابة ثم أعد المزامنة.
            </p>
          )}
        </div>
      )}

      {/* المعرفات المحفوظة في Neon + المجموعات اللي لسه من غير target */}
      <div className="rounded-xl bg-slate-50 p-3">
        <p className="mb-2 text-xs font-semibold text-slate-600">🎯 معرفات الجروبات المحفوظة في قاعدة البيانات:</p>
        {groups.some((g) => g.waTargetId) ? (
          <ul className="space-y-1">
            {groups.filter((g) => g.waTargetId).map((g) => (
              <li key={g.id} className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-slate-700">{g.name}</span>
                <span dir="ltr" className="font-mono text-slate-500">{g.waTargetId}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-slate-500">مفيش معرفات محفوظة لسه — البوابة هتحلّها تلقائيًا بعد الربط.</p>
        )}

        {groups.some((g) => !g.waTargetId) && (
          <p className="mt-2 rounded-lg bg-amber-50 px-2 py-1.5 text-[11px] leading-relaxed text-amber-800">
            ⚠️ مجموعات من غير <code dir="ltr" className="font-mono">wa_target_id</code>:{' '}
            {groups.filter((g) => !g.waTargetId).map((g) => g.name).join('، ')} — الإرسال عليها
            بيعتمد على حلّ البوابة التلقائي بالاسم، ولو فشل هيرجع بخطأ واضح بدل ما يروح لجروب غلط.
          </p>
        )}
      </div>
    </Card>
  );
}
