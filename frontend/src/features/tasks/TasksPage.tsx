import { useMemo, useState } from 'react';
import { Badge, Button, Input, PageHeader, ProgressBar, Select, Textarea } from '@/components/ui/primitives';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/Modal';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { TaskStatusBadge } from '@/components/ui/StatusBadge';
import { TaskGroupCell } from '@/features/tasks/components/TaskGroupBreakdown';
import { useDemo } from '@/features/demo/DemoStore';
import { useToast } from '@/app/toast';
import type { Task } from '@/lib/types';
import { fmtDateTime, fmtDeadline } from '@/lib/utils';

export default function TasksPage() {
  const { groups, tasks, assignments, sendTask, cancelTask, closeTask, dispatchTaskNotifications } = useDemo();
  const { push } = useToast();
  const [filter, setFilter] = useState('all');
  const [sendOpen, setSendOpen] = useState(false);
  const [confirm, setConfirm] = useState<{ type: 'cancel' | 'close'; task: Task } | null>(null);

  const rows = useMemo(
    () =>
      tasks
        .filter((t) => filter === 'all' || t.status === filter)
        .sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime()),
    [tasks, filter],
  );

  const cols: Column<Task>[] = [
    {
      key: 'title',
      header: 'المهمة',
      render: (t) => (
        <div>
          <p className="font-medium text-slate-800">{t.title}</p>
          <p className="mt-0.5 text-xs text-slate-400">أُرسلت {fmtDateTime(t.sentAt)}</p>
        </div>
      ),
    },
    {
      key: 'groups',
      header: 'المجموعات',
      render: (t) => (
        <div className="flex flex-wrap gap-1">
          {t.groupIds.map((gid) => (
            <Badge key={gid} tone="slate">{groups.find((g) => g.id === gid)?.name ?? '—'}</Badge>
          ))}
        </div>
      ),
    },
    {
      key: 'deadline',
      header: 'Deadline',
      render: (t) =>
        t.deadline ? (
          <span className={t.deadline < new Date() ? 'font-semibold text-rose-600' : 'text-slate-600'}>
            {fmtDeadline(t.deadline)}
          </span>
        ) : (
          <span className="text-slate-400">بلا موعد</span>
        ),
    },
    { key: 'points', header: 'النقاط', align: 'center', render: (t) => <Badge tone="brand">{t.points}</Badge> },
    { key: 'status', header: 'الحالة', render: (t) => <TaskStatusBadge status={t.status} deadline={t.deadline} /> },
    {
      key: 'progress',
      header: 'الإنجاز',
      render: (t) => {
        const list = assignments.filter((a) => a.taskId === t.id && a.status !== 'cancelled');
        const done = list.filter((a) => a.status === 'completed').length;
        return list.length > 0 ? (
          <div className="min-w-36">
            <ProgressBar value={done / list.length} tone={done === list.length ? 'green' : 'brand'} />
          </div>
        ) : (
          <span className="text-xs text-slate-400">—</span>
        );
      },
    },
    {
      key: 'groupsPerf',
      header: 'تنفيذ المجموعات (انقر للتقييم)',
      render: (t) => <TaskGroupCell task={t} />,
    },
    {
      key: 'actions',
      header: 'إجراءات',
      align: 'end',
      render: (t) =>
        t.status === 'active' ? (
          <div className="flex justify-end gap-1">
            <Button variant="ghost" className="!px-2 !py-1 text-xs" onClick={() => setConfirm({ type: 'close', task: t })}>
              إغلاق
            </Button>
            <Button variant="ghost" className="!px-2 !py-1 text-xs !text-rose-600 hover:!bg-rose-50" onClick={() => setConfirm({ type: 'cancel', task: t })}>
              إلغاء
            </Button>
          </div>
        ) : (
          <span className="text-xs text-slate-300">{t.status === 'completed' ? 'مكتملة' : 'ملغاة'}</span>
        ),
    },
  ];

  function onConfirm() {
    if (!confirm) return;
    const target = confirm;
    try {
      if (target.type === 'cancel') {
        const n = cancelTask(target.task.id);
        push(`أُلغيت المهمة "${target.task.title}" — ${n} سجلاً معلقاً استُبعدت من الإحصائيات`, 'info');
      } else {
        closeTask(target.task.id);
        push(`أُغلقت المهمة "${target.task.title}" — سجلاتها مقفلة الآن`, 'success');
      }
    } catch (e) {
      push(e instanceof Error ? e.message : 'خطأ غير متوقع', 'error');
    }
  }

  return (
    <>
      <PageHeader
        title="Tasks"
        subtitle="كل المهام — قيّم بالضغط على شارات الأعضاء"
        actions={
          <Button variant="primary" onClick={() => setSendOpen(true)}>⚡ Send Task</Button>
        }
      />

      <div className="mb-4 flex gap-1 rounded-lg border border-slate-200 bg-white p-1 text-sm sm:w-fit">
        {[
          { v: 'all', l: 'الكل' },
          { v: 'active', l: 'نشطة' },
          { v: 'completed', l: 'مكتملة' },
          { v: 'cancelled', l: 'ملغاة' },
        ].map((f) => (
          <button
            key={f.v}
            onClick={() => setFilter(f.v)}
            className={`flex-1 rounded-md px-4 py-1.5 font-medium transition ${
              filter === f.v ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            {f.l}
          </button>
        ))}
      </div>

      <DataTable columns={cols} rows={rows} keyOf={(t) => t.id} emptyTitle="لا توجد مهام" emptyHint="ابدأ بإنشاء مهمة جديدة" />

      <SendTaskModal
        open={sendOpen}
        onClose={() => setSendOpen(false)}
        onSend={(input) => {
          try {
            const res = sendTask(input);
            push(`✅ أُرسلت "${res.task.title}" — ${res.created} سجلاً لأعضاء ${res.groupsCount} مجموعات`, 'success');
            setSendOpen(false);
            // 📢 توزيع الإشعارات: رسالة مستقلة لكل Group مستهدفة
            dispatchTaskNotifications(res.task).then((s) => {
              const parts: string[] = [];
              if (s.sent) parts.push(`${s.sent} أُرسلت فعلياً ✓`);
              if (s.dryRun) parts.push(`${s.dryRun} Dry-Run`);
              if (s.configRequired) parts.push(`${s.configRequired} تحتاج إعداداً ⚙️`);
              if (s.failed) parts.push(`${s.failed} فشلت ✕`);
              if (parts.length === 0) parts.push('لا جديد — الإشعارات مسجلة مسبقاً (Idempotency)');
              push(`🔔 إشعارات الجروبات: ${parts.join(' · ')}`, s.failed ? 'error' : 'info');
            });
          } catch (e) {
            push(e instanceof Error ? e.message : 'خطأ', 'error');
          }
        }}
      />

      <ConfirmDialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        onConfirm={onConfirm}
        title={confirm?.type === 'cancel' ? 'إلغاء المهمة' : 'إغلاق المهمة'}
        confirmLabel={confirm?.type === 'cancel' ? 'نعم، إلغاء' : 'نعم، إغلاق'}
        danger={confirm?.type === 'cancel'}
        message={
          confirm?.type === 'cancel'
            ? `سيتم إلغاء "${confirm.task.title}" — كل السجلات المعلقة ستُستبعد من الإحصائيات، والسجلات المحسومة تحتفظ بنقاطها. لا يمكن التراجع.`
            : `سيتم إغلاق "${confirm?.task.title ?? ''}" — لن يمكن تقييم أي عضو فيها بعد الآن. أكمل تقييم المعلقين أولاً.`
        }
      />
    </>
  );
}

// ---------- Send Task Modal (F-03) — ينشئ مهمة حقيقية في الديمو ----------
function SendTaskModal({
  open,
  onClose,
  onSend,
}: {
  open: boolean;
  onClose: () => void;
  onSend: (input: { title: string; description: string; deadline: Date | null; points: number; groupIds: string[] }) => void;
}) {
  const { groups } = useDemo();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [deadline, setDeadline] = useState('');
  const [points, setPoints] = useState('1');
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  function toggleGroup(id: string) {
    setGroupIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function handleSend() {
    if (!title.trim()) return setError('العنوان مطلوب');
    if (groupIds.length === 0) return setError('اختر مجموعة واحدة على الأقل');
    setError(null);
    onSend({
      title: title.trim(),
      description,
      deadline: deadline ? new Date(deadline) : null,
      points: Number(points),
      groupIds,
    });
    setTitle(''); setDescription(''); setDeadline(''); setPoints('1'); setGroupIds([]);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="⚡ Send Task — إنشاء وإرسال مهمة"
      wide
      footer={
        <>
          <Button variant="primary" onClick={handleSend}>⚡ Send Task</Button>
          <Button variant="ghost" onClick={onClose}>إلغاء</Button>
        </>
      }
    >
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">Task Title *</label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="مثال: تصميم بوستر الحملة الجديدة" />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">Description</label>
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="تفاصيل التسليم والمخرجات المطلوبة (اختياري)" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">
                Deadline (اختياري) <span className="text-xs text-slate-400">اليوم + الساعة</span>
              </label>
              <Input
                type="datetime-local"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Points</label>
              <Select value={points} onChange={(e) => setPoints(e.target.value)}>
                <option value="1">1 — Task عادية</option>
                <option value="3">3 — Task كبيرة</option>
                <option value="5">5 — Task مهمة جداً</option>
              </Select>
            </div>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium text-slate-700">
            المجموعات المستهدفة * <span className="text-xs text-slate-400">(الإشعار يذهب إليها فقط)</span>
          </label>
          <div className="space-y-2 rounded-lg border border-slate-200 p-3">
            {groups.filter((g) => g.status === 'active').map((g) => (
              <label key={g.id} className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-1.5 transition hover:bg-slate-50">
                <span className="text-sm text-slate-700">{g.name}</span>
                <input type="checkbox" checked={groupIds.includes(g.id)} onChange={() => toggleGroup(g.id)} className="h-4 w-4 accent-brand-600" />
              </label>
            ))}
          </div>
          {error && <p className="mt-2 text-sm text-rose-600">{error}</p>}
          <p className="mt-2 text-xs leading-relaxed text-slate-400">
            سيُنشأ سجل مستقل لكل عضو نشط في المجموعات المختارة (سجل واحد لأي عضو مشترك بينها) بحالة Pending.
          </p>
        </div>
      </div>
    </Modal>
  );
}
