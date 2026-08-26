import { useMemo, useState } from 'react';
import { Badge, Button, Card, PageHeader } from '@/components/ui/primitives';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Modal } from '@/components/ui/Modal';
import { NotificationStatusBadge } from '@/components/ui/StatusBadge';
import { useDemo } from '@/features/demo/DemoStore';
import { useToast } from '@/app/toast';
import type { NotificationOutbox } from '@/lib/types';
import { fmtDateTime } from '@/lib/utils';

/** Notification Outbox & Logs — سجل إشعار مستقل لكل Group مستهدفة */
export default function NotificationsPage() {
  const { outbox, notificationConfig, resendNotification } = useDemo();
  const { push } = useToast();
  const [filter, setFilter] = useState('all');
  const [viewing, setViewing] = useState<NotificationOutbox | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const counts = useMemo(
    () => ({
      all: outbox.length,
      sent: outbox.filter((o) => o.status === 'sent').length,
      dry_run: outbox.filter((o) => o.status === 'dry_run').length,
      pending: outbox.filter((o) => o.status === 'pending').length,
      failed: outbox.filter((o) => o.status === 'failed').length,
      config_required: outbox.filter((o) => o.status === 'config_required').length,
    }),
    [outbox],
  );

  const rows = useMemo(
    () => (filter === 'all' ? outbox : outbox.filter((o) => o.status === filter)),
    [outbox, filter],
  );

  async function onResend(id: string) {
    setBusyId(id);
    try {
      await resendNotification(id);
      push('أُعيدت المحاولة — راقب الحالة في السجل', 'info');
    } catch (e) {
      push(e instanceof Error ? e.message : 'خطأ', 'error');
    } finally {
      setBusyId(null);
    }
  }

  const cols: Column<NotificationOutbox>[] = [
    { key: 'status', header: 'الحالة', render: (o) => <NotificationStatusBadge status={o.status} /> },
    {
      key: 'task',
      header: 'المهمة',
      render: (o) => <span className="font-medium text-slate-800">{o.taskTitle}</span>,
    },
    { key: 'group', header: 'الجروب المستهدف', render: (o) => <Badge tone="slate">{o.groupName}</Badge> },
    {
      key: 'target',
      header: 'WhatsApp Target',
      render: (o) =>
        o.waTargetId ? (
          <span dir="ltr" className="font-mono text-[11px] text-slate-500">{o.waTargetId}</span>
        ) : (
          <span className="text-xs text-rose-500">غير محدد ⚠️</span>
        ),
    },
    { key: 'attempt', header: 'محاولة', align: 'center', render: (o) => o.attempt },
    { key: 'created', header: 'أُنشئ', render: (o) => <span className="text-xs text-slate-500">{fmtDateTime(o.createdAt)}</span> },
    {
      key: 'sentAt',
      header: 'أُرسل',
      render: (o) => (o.sentAt ? <span className="text-xs text-emerald-600">{fmtDateTime(o.sentAt)}</span> : <span className="text-slate-300">—</span>),
    },
    {
      key: 'actions',
      header: 'إجراءات',
      align: 'end',
      render: (o) => (
        <div className="flex justify-end gap-1">
          <Button variant="ghost" className="!px-2 !py-1 text-xs" onClick={() => setViewing(o)}>
            عرض الرسالة
          </Button>
          {(o.status === 'failed' || o.status === 'config_required') && (
            <Button
              variant="ghost"
              className="!px-2 !py-1 text-xs !text-brand-600 hover:!bg-brand-50"
              disabled={busyId === o.id}
              onClick={() => onResend(o.id)}
            >
              {busyId === o.id ? 'جارٍ…' : '↻ Resend'}
            </Button>
          )}
        </div>
      ),
    },
  ];

  const filters = [
    { v: 'all', l: `الكل (${counts.all})` },
    { v: 'sent', l: `Sent (${counts.sent})` },
    { v: 'dry_run', l: `Dry-Run (${counts.dry_run})` },
    { v: 'failed', l: `Failed (${counts.failed})` },
    { v: 'config_required', l: `Setup (${counts.config_required})` },
    { v: 'pending', l: `Pending (${counts.pending})` },
  ];

  const configured = !!notificationConfig.webhookUrl && !!notificationConfig.apiKey;

  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle="Outbox & Logs — إشعار مستقل لكل Group مستهدفة + Idempotency"
      />

      {/* حالة التهيئة */}
      <Card className={`mb-4 ${configured ? 'border-emerald-200 bg-emerald-50/50' : 'border-orange-200 bg-orange-50/50'}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className={configured ? 'text-emerald-800' : 'text-orange-800'}>
            {configured
              ? notificationConfig.dryRun
                ? '⚡ Webhook مضبوط — لكن الوضع Dry-Run: الرسائل تُبنى وتُسجَّل بدون إرسال فعلي'
                : '⚡ Webhook مضبوط والإرسال الحقيقي مفعّل — سيتم الإرسال للجروبات المحددة فقط عند Send Task'
              : '⚙️ أضف Webhook URL و API Key من Settings لتفعيل الإرسال الحقيقي للجروبات'}
          </span>
          <Badge tone={configured ? (notificationConfig.dryRun ? 'sky' : 'green') : 'orange'}>
            {configured ? (notificationConfig.dryRun ? 'Dry-Run Mode' : 'Live') : 'Configuration Required'}
          </Badge>
        </div>
      </Card>

      <div className="mb-4 flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-white p-1 text-xs sm:w-fit">
        {filters.map((f) => (
          <button
            key={f.v}
            onClick={() => setFilter(f.v)}
            className={`rounded-md px-3 py-1.5 font-medium transition ${
              filter === f.v ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            {f.l}
          </button>
        ))}
      </div>

      <DataTable
        columns={cols}
        rows={rows}
        keyOf={(o) => o.id}
        emptyTitle="لا إشعارات بعد"
        emptyHint="أرسل مهمة من صفحة Tasks وسيُسجَّل إشعار مستقل لكل Group مستهدفة"
      />

      {/* عرض الرسالة والـ Payload */}
      <Modal
        open={!!viewing}
        onClose={() => setViewing(null)}
        title={`رسالة → ${viewing?.groupName ?? ''}`}
        wide
      >
        {viewing && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <NotificationStatusBadge status={viewing.status} />
              <span>محاولة {viewing.attempt}</span>
              <span dir="ltr" className="font-mono">{viewing.idempotencyKey}</span>
            </div>
            {viewing.error && (
              <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">⚠️ {viewing.error}</p>
            )}
            <div>
              <p className="mb-1 text-xs font-semibold text-slate-500">نص الرسالة (WhatsApp)</p>
              <pre className="whitespace-pre-wrap rounded-xl bg-emerald-50 p-4 text-sm text-slate-800" dir="rtl">
                {viewing.message}
              </pre>
            </div>
            <div>
              <p className="mb-1 text-xs font-semibold text-slate-500">Webhook Payload</p>
              <pre className="max-h-64 overflow-auto rounded-xl bg-slate-900 p-4 text-xs leading-relaxed text-emerald-300" dir="ltr">
                {JSON.stringify(viewing.payload, null, 2)}
            </pre>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
