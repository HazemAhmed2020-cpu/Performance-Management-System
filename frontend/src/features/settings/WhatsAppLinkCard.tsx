import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';
import { useDemo } from '@/features/demo/DemoStore';
import { useToast } from '@/app/toast';
import type { Group } from '@/lib/types';

/**
 * كارت ربط الواتساب داخل Settings (أدمن فقط):
 * - يعرض الـ QR مباشرة من البوابة (3978) لمسحه من الموبايل
 * - بعد الربط: تعبئة تلقائية للـ Webhook + API Key + JIDs للجروبات المطابقة
 */
function gatewayBase(): string {
  const o = window.location.origin;
  if (o.includes('5173-')) return o.replace('5173-', '3978-');
  return 'http://localhost:3978';
}

interface GatewayState {
  status: string;
  qr: string | null;
  isReady: boolean;
  groups: Array<{ name: string; jid: string }>;
  required: Array<{ name: string; jid: string | null }>;
  webhookUrl: string;
  apiKey: string;
}

export default function WhatsAppLinkCard() {
  const { groups, notificationConfig, saveNotificationConfig, updateGroupTarget } = useDemo();
  const { push } = useToast();
  const [gw, setGw] = useState<GatewayState | null>(null);
  const [reachable, setReachable] = useState<boolean | null>(null);

  const poll = useCallback(async () => {
    try {
      const res = await fetch(`${gatewayBase()}/state`);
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
    saveNotificationConfig({ webhookUrl: gw.webhookUrl, apiKey: gw.apiKey, dryRun: false });
    push(
      `⚡ تم التفعيل التلقائي: Webhook + API Key${targets ? ` + ${targets} جروب Target` : ''} — جاهز للإرسال الحقيقي`,
      'success',
    );
  }

  const linked = !!gw?.isReady;
  const allJids = (gw?.required ?? []).every((r) => r.jid);
  const canAutoFill = linked && allJids;

  return (
    <Card className="space-y-4 md:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold text-slate-800">📲 ربط WhatsApp — من هنا مباشرة</h2>
        <Badge tone={reachable === false ? 'rose' : linked ? 'green' : 'amber'}>
          {reachable === false ? 'البوابة غير شغالة' : linked ? 'مربوط ✅' : 'في انتظار المسح'}
        </Badge>
      </div>

      {reachable === false && (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
          بوابة الواتساب مش شغالة حالياً — اطلب تشغيلها ثم حدّث الصفحة.
        </p>
      )}

      {reachable && !linked && (
        <div className="flex flex-col items-center gap-3 rounded-xl bg-slate-50 p-4">
          {gw?.qr ? (
            <img src={gw.qr} alt="WhatsApp QR" className="rounded-xl bg-white p-2 shadow" width={280} height={280} />
          ) : (
            <div className="h-[280px] w-[280px] animate-pulse rounded-xl bg-slate-200" />
          )}
          <p className="text-center text-sm text-slate-600">
            من الموبايل: واتساب ← الإعدادات ← <b>الأجهزة المرتبطة</b> ← ربط جهاز ← امسح الكود
          </p>
          <p className="text-xs text-slate-400">{gw?.status}</p>
        </div>
      )}

      {linked && (
        <div className="space-y-3">
          <div className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
            ✅ الرقم مربوط — {gw?.groups.length ?? 0} جروب متاح. الجروبات المطلوبة:
            <ul className="mt-2 space-y-1">
              {(gw?.required ?? []).map((r) => (
                <li key={r.name} className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium">{r.name}</span>
                  {r.jid ? (
                    <span dir="ltr" className="font-mono text-slate-500">{r.jid}</span>
                  ) : (
                    <span className="text-amber-600">لم يتم العثور عليه بعد…</span>
                  )}
                </li>
              ))}
            </ul>
          </div>

          <Button variant="primary" fullWidth disabled={!canAutoFill} onClick={autoFill}>
            {canAutoFill ? '⚡ تعبئة تلقائية + تفعيل الإرسال الحقيقي' : 'استني كل الجروبات تظهر…'}
          </Button>

          {canAutoFill && (
            <p className="text-xs leading-relaxed text-slate-400">
              الزر ده هيحط الـ Webhook + API Key ويشيل الـ Dry-Run ويعبّي WhatsApp Target لكل جروب
              مطابق بالاسم — كل حاجة جاهزة من غير نسخ ولصق.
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
