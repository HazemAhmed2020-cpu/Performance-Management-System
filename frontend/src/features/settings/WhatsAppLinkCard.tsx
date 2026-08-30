import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';
import { useDemo } from '@/features/demo/DemoStore';
import { useToast } from '@/app/toast';
import type { Group } from '@/lib/types';

/**
 * كارت ربط الواتساب داخل Settings (أدمن فقط):
 * - يعرض الـ QR مباشرة من البوابة (عبر بروكسي نفس النطاق /gateway)
 * - بعد الربط: تعبئة تلقائية للـ Webhook + API Key + JIDs للجروبات المطابقة
 */
const GATEWAY_BASE = (import.meta.env.VITE_GATEWAY_URL as string | undefined || '').replace(/\/+$/, '');
const STATE_URL = GATEWAY_BASE ? `${GATEWAY_BASE}/state` : '/gateway/state';
const SEND_URL = GATEWAY_BASE ? `${GATEWAY_BASE}/site-send` : '/gateway/site-send';

interface GatewayState {
  status: string;
  qr: string | null;
  isReady: boolean;
  groups: Array<{ name: string; jid: string }>;
  required: Array<{ name: string; jid: string | null }>;
  webhookUrl: string;
  apiKey: string;
  senderLinked?: boolean;
}

export default function WhatsAppLinkCard() {
  const { groups, notificationConfig, saveNotificationConfig, updateGroupTarget } = useDemo();
  const { push } = useToast();
  const [gw, setGw] = useState<GatewayState | null>(null);
  const [reachable, setReachable] = useState<boolean | null>(null);

  const poll = useCallback(async () => {
    try {
      const res = await fetch(STATE_URL);
      setGw(await res.json());
      setReachable(true);
    } catch {
      setReachable(false);
    }
  }, []);

  useEffect(() => {
    poll();
    const t = setInterval(poll, 3000);
    return () => clearInterval(t);
  }, [poll]);

  // التعبئة التلقائية: Webhook + Key + كل الـ JIDs المطابقة بالاسم
  function autoFill() {
    if (!gw) return;
    let targets = 0;
    for (const r of gw.required) {
      if (!r.jid) continue;
      const match: Group | undefined = groups.find(
        (g) => g.name.trim().toLowerCase() === r.name.trim().toLowerCase(),
      );
      if (match) {
        updateGroupTarget(match.id, r.jid);
        targets++;
      }
    }
    saveNotificationConfig({ webhookUrl: SEND_URL, apiKey: '', dryRun: false });
    push(
      `⚡ تم التفعيل التلقائي: Webhook + API Key${targets ? ` + ${targets} جروب Target` : ''} — جاهز للإرسال الحقيقي`,
      'success',
    );
  }

  // وضع "بدون بوابة": إنتاج (Vercel) بدون VITE_GATEWAY_URL — البوابة اختيارية وتحتاج VPS
  const localDev = ['localhost', '127.0.0.1'].includes(window.location.hostname);
  const gatewayConfigured = !!(import.meta.env.VITE_GATEWAY_URL as string | undefined);
  const noGateway = reachable === false && !localDev && !gatewayConfigured;

  const linked = !!gw?.isReady;
  const allJids = (gw?.required ?? []).every((r) => r.jid) && (gw?.required ?? []).length > 0;
  const extracted = allJids && !linked;
  const senderLinked = !!gw?.senderLinked;

  return (
    <Card className="space-y-4 md:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold text-slate-800">📲 ربط WhatsApp — رقم الإرسال</h2>
        <Badge tone={noGateway ? 'slate' : reachable === false ? 'rose' : senderLinked ? 'green' : extracted ? 'green' : 'amber'}>
          {noGateway
            ? 'الإرسال غير مفعّل (اختياري)'
            : reachable === false
              ? 'البوابة غير شغالة'
              : senderLinked
              ? '🟢 الإرسال مفعّل — مهام المشرفين توصل تلقائياً'
              : extracted
                ? 'تم الاستخراج ✅ · حسابك غير مربوط'
                : linked
                  ? 'استخراج جارٍ…'
                  : 'في انتظار المسح'}
        </Badge>
      </div>

      <p className="rounded-lg bg-sky-50 px-3 py-2 text-xs leading-relaxed text-sky-800">
        ✅ معرفات الجروبات <b>مستخرجة ومحفوظة خلاص</b> — مش محتاجين أي مسح ليها تاني.
        الـ QR ده لوظيفة واحدة بس: <b>ربط رقم الإرسال المخصص للمجتمع</b> اللي هيوصل إشعارات
        المهام للجروبات تلقائياً. حسابك الشخصي غير متوصل بأي شكل.
      </p>

      {noGateway && (
        <div className="space-y-3">
          <p className="rounded-lg bg-sky-50 px-3 py-2 text-xs leading-relaxed text-sky-800">
            🟢 <b>الموقع شغال بكل وظائفه</b> (مهام، تقييم، بونص، تقارير) — إشعارات الواتساب ميزة اختيارية
            تحتاج <b>بوابة إرسال على VPS</b> (خدمة دائمة التشغيل لا تعمل على Vercel).
            أول ما تجهّز البوابة: أضف رابطها في متغير <span dir="ltr" className="font-mono">VITE_GATEWAY_URL</span>
            وهيشتغل كل شيء تلقائياً.
          </p>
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
        </div>
      )}

      {reachable === false && !noGateway && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          ⏳ بوابة الإرسال غير متصلة حالياً — أول ما ترجع، الـ QR يظهر هنا تلقائياً (الصفحة بتتحرك كل 3 ثواني).
        </p>
      )}

      {/* الـ QR دائم العرض — للربط أو إعادة الربط في أي وقت */}
      {!noGateway && (
      <div className="flex flex-col items-center gap-2 rounded-xl bg-slate-50 p-4">
        {gw?.qr ? (
          <img src={gw.qr} alt="WhatsApp QR" className="rounded-xl bg-white p-2 shadow" width={280} height={280} />
        ) : (
          <div className="grid h-[280px] w-[280px] place-items-center rounded-xl bg-white/60 text-center text-xs text-slate-400">
            {senderLinked
              ? 'الـ QR هيظهر هنا تلقائياً لو انقطع الاتصال — حالياً رقم الإرسال متصل ✅'
              : 'جارٍ تجهيز الـ QR…'}
          </div>
        )}
        <p className="text-center text-xs leading-relaxed text-slate-600">
          امسح <b>برقم المجتمع المخصص</b> (مش حسابك الشخصي): واتساب ← الإعدادات ← <b>الأجهزة المرتبطة</b> ← ربط جهاز
        </p>
        {gw?.status && <p className="text-[11px] text-slate-400">{gw.status}</p>}
      </div>
      )}

      {reachable && !allJids && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {gw?.status ?? 'جارٍ تجهيز الجروبات…'} — امسح الـ QR أعلاه لإتمام الاستخراج
        </p>
      )}

      {reachable && allJids && (
        <div className="space-y-3">
          <div className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
            {extracted ? '🔒 الجروبات مُستخرجة والحساب غير مربوط (آمن).' : '⏳ جارٍ الاستخراج…'} الجروبات المطلوبة:
            <ul className="mt-2 space-y-1">
              {(gw?.required ?? []).map((r) => (
                <li key={r.name} className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium">{r.name}</span>
                  {r.jid ? (
                    <span dir="ltr" className="font-mono text-slate-500">{r.jid}</span>
                  ) : (
                    <span className="text-amber-600">جارٍ…</span>
                  )}
                </li>
              ))}
            </ul>
          </div>

          <Button variant="primary" fullWidth onClick={autoFill}>
            ⚡ تعبئة تلقائية للجروبات في الموقع
          </Button>

          {/* حالة رقم الإرسال المخصص */}
          {senderLinked ? (
            <p className="rounded-lg bg-emerald-100 px-3 py-2 text-sm font-medium text-emerald-800">
              🟢 رقم الإرسال متصل — أي Send Task من أي مشرف بيوصل الجروبات المحددة تلقائياً
            </p>
          ) : (
            <p className="rounded-lg bg-slate-100 px-3 py-2 text-xs leading-relaxed text-slate-600">
              رقم الإرسال لسه مش مربوط — امسح الـ QR أعلاه <b>برقم واتساب مخصص للمجتمع</b> (مش حسابك الشخصي)
              لتفعيل توصيل المهام للجروبات تلقائياً
            </p>
          )}
        </div>
      )}

      <div className="border-t border-slate-100 pt-3">
        <p className="mb-1 text-xs font-semibold text-slate-500">الإعدادات الحالية</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <Input dir="ltr" readOnly value={notificationConfig.webhookUrl || '—'} className="text-xs" />
          <Input dir="ltr" readOnly type="password" value={notificationConfig.apiKey || '—'} className="text-xs" />
        </div>
      </div>
    </Card>
  );
}
