import { useEffect, useMemo, useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button, Input, Textarea } from '@/components/ui/primitives';
import { STATUS_LABELS } from '@/components/ui/StatusBadge';
import { useDemo } from '@/features/demo/DemoStore';
import { useToast } from '@/app/toast';
import type { AssignmentStatus, Task } from '@/lib/types';
import { cn, fmtDeadline } from '@/lib/utils';

const QUICK_NOTES = [
  'لم يشارك في الـ Task',
  'تأخر في التسليم',
  'لديه عذر',
  'لم يكن متاحاً',
  'مشكلة في الإنترنت',
];

const STATUS_OPTIONS: Array<{
  value: AssignmentStatus;
  label: string;
  desc: string;
  cls: string;
}> = [
  { value: 'completed', label: 'Completed ✓', desc: 'أنجز المهمة', cls: 'border-emerald-500 bg-emerald-50 text-emerald-700' },
  { value: 'not_completed', label: 'Not Completed ✕', desc: 'لم ينفذ — يتخصم نقاط المهمة من رصيده', cls: 'border-rose-500 bg-rose-50 text-rose-700' },
  { value: 'excused', label: 'Excused', desc: 'عذر مقبول — بلا نقاط ولا يُحسب فشلاً', cls: 'border-sky-500 bg-sky-50 text-sky-700' },
  { value: 'pending', label: 'Pending', desc: 'لم يُحسم بعد', cls: 'border-amber-500 bg-amber-50 text-amber-700' },
];

function toDateInput(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** نافذة تقييم عضو في مهمة — F-06: الحالة + تاريخ التسليم + Quick Notes */
export function UpdateStatusModal({
  assignmentId,
  onClose,
}: {
  assignmentId: string | null;
  onClose: () => void;
}) {
  const { assignments, tasks, members, updateAssignment } = useDemo();
  const { push } = useToast();

  const assignment = assignments.find((a) => a.id === assignmentId) ?? null;
  const task: Task | undefined = assignment ? tasks.find((t) => t.id === assignment.taskId) : undefined;
  const member = assignment ? members.find((m) => m.id === assignment.memberId) : undefined;

  const [status, setStatus] = useState<AssignmentStatus>('pending');
  const [dateStr, setDateStr] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (assignment) {
      setStatus(assignment.status === 'cancelled' ? 'pending' : assignment.status);
      setDateStr(assignment.completionDate ? toDateInput(assignment.completionDate) : toDateInput(new Date()));
      setNotes(assignment.notes ?? '');
      setError(null);
    }
  }, [assignmentId, assignment]);

  const preview = useMemo(() => {
    if (status !== 'completed' || !task) return null;
    const cd = dateStr ? new Date(`${dateStr}T12:00:00`) : null;
    const onTime =
      !task.deadline || !cd || cd.getTime() <= task.deadline.getTime();
    return {
      onTime,
      points: assignment ? assignment.pointsSnapshot : 0,
      deadline: task.deadline,
    };
  }, [status, dateStr, task, assignment]);

  if (!assignment || !task || !member) return null;
  const locked = task.status !== 'active';

  async function onSave() {
    if (!assignment) return;
    try {
      const result = await updateAssignment(assignment.id, {
        status,
        completionDate: status === 'completed' && dateStr ? new Date(`${dateStr}T12:00:00`) : null,
        notes,
      });
      const pointsMsg =
        status === 'completed'
          ? ` (+${result.pointsEarned} نقطة${result.onTime ? ' — On Time' : ' — Late'})`
          : status === 'not_completed'
            ? ` (خصم ${result.pointsEarned} نقطة من رصيده)`
            : '';
      push(`تم تحديث ${member!.displayName} → ${STATUS_LABELS[status]}${pointsMsg}`, 'success');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'خطأ غير متوقع');
    }
  }

  return (
    <Modal
      open={!!assignmentId}
      onClose={onClose}
      title={`تقييم: ${member.displayName} — ${task.title}`}
      footer={
        locked ? (
          <Button variant="secondary" onClick={onClose}>إغلاق</Button>
        ) : (
          <>
            <Button variant="primary" onClick={onSave}>حفظ التقييم</Button>
            <Button variant="ghost" onClick={onClose}>إلغاء</Button>
          </>
        )
      }
    >
      {locked ? (
        <p className="rounded-lg bg-amber-50 p-4 text-sm text-amber-800">
          هذه المهمة {task.status === 'cancelled' ? 'ملغاة' : 'مغلقة'} — سجلاتها مقفلة ولا يمكن تقييمها.
        </p>
      ) : (
        <div className="space-y-4">
          {/* الحالة */}
          <div className="grid grid-cols-2 gap-2">
            {STATUS_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => { setStatus(opt.value); setError(null); }}
                className={cn(
                  'rounded-xl border-2 p-3 text-start transition',
                  status === opt.value ? opt.cls : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300',
                )}
              >
                <p className="text-sm font-bold">{opt.label}</p>
                <p className="mt-0.5 text-xs opacity-80">{opt.desc}</p>
              </button>
            ))}
          </div>

          {/* تاريخ التسليم */}
          {status === 'completed' && (
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">
                تاريخ التسليم <span className="text-rose-500">*</span>
              </label>
              <Input
                type="date"
                value={dateStr}
                max={toDateInput(new Date())}
                onChange={(e) => setDateStr(e.target.value)}
              />
              {preview && (
                <p className={cn('mt-2 rounded-lg px-3 py-2 text-xs font-medium',
                  preview.onTime ? 'bg-emerald-50 text-emerald-700' : 'bg-orange-50 text-orange-700')}>
                {preview.onTime
                  ? `سيُحتسب On Time — النقاط كاملة: ${preview.points}`
                  : `التسليم بعد الموعد (${fmtDeadline(preview.deadline)}) — سيُحتسب Late والنقاط كاملة: ${preview.points} (D-01)`}
                </p>
              )}
            </div>
          )}

          {/* Quick Notes */}
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">ملاحظة (اختياري)</label>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {QUICK_NOTES.map((qn) => (
                <button
                  key={qn}
                  type="button"
                  onClick={() => setNotes(qn)}
                  className={cn(
                    'rounded-full border px-3 py-1 text-xs transition',
                    notes === qn
                      ? 'border-brand-500 bg-brand-50 text-brand-700'
                      : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300',
                  )}
                >
                  {qn}
                </button>
              ))}
            </div>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="أو اكتب ملاحظة حرة…"
              className="min-h-16"
            />
          </div>

          {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

          <p className="text-xs text-slate-400">
            النقاط تُحتسب تلقائياً — لا حسبة يدوية. المهمة: {task.points} نقاط ·{' '}
            {fmtDeadline(task.deadline)}
          </p>
        </div>
      )}
    </Modal>
  );
}
