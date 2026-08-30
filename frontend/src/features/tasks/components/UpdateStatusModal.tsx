import { useEffect, useMemo, useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button, Input, Textarea } from '@/components/ui/primitives';
import { STATUS_LABELS } from '@/components/ui/StatusBadge';
import { useDemo } from '@/features/demo/DemoStore';
import { useAuth } from '@/features/auth/AuthContext';
import { useToast } from '@/app/toast';
import type { AssignmentStatus, Task } from '@/lib/types';
import { cn, fmtDateTime } from '@/lib/utils';

const QUICK_NOTES = ['لم يشارك في الـ Task', 'تأخر في التسليم', 'لديه عذر', 'لم يكن متاحاً', 'مشكلة في الإنترنت'];

const STATUS_OPTIONS: Array<{ value: AssignmentStatus; label: string; desc: string; cls: string }> = [
  { value: 'completed', label: 'Completed', desc: 'أنجز المهمة (يُحدد تاريخ التسليم — On Time أو Completed Late تلقائيًا)', cls: 'border-emerald-500 bg-emerald-50 text-emerald-700' },
  { value: 'not_completed', label: 'Not Completed ✕', desc: 'لم ينفذ المهمة', cls: 'border-rose-500 bg-rose-50 text-rose-700' },
  { value: 'excused', label: 'Excused', desc: 'عذر مقبول — لا يحسب فشلاً ولا خصمًا', cls: 'border-sky-500 bg-sky-50 text-sky-700' },
  { value: 'pending', label: 'Pending', desc: 'لم يُحسم بعد', cls: 'border-amber-500 bg-amber-50 text-amber-700' },
];

function toDateInput(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** نموذج التقييم: الحالة + Bonus/Minus اختياريان (يدويًا بالكامل) + معاينة وتأكيد قبل الحفظ */
export function UpdateStatusModal({
  assignmentId,
  onClose,
}: {
  assignmentId: string | null;
  onClose: () => void;
}) {
  const { assignments, tasks, members, groups, updateAssignment, addScoreEvent } = useDemo();
  const { user } = useAuth();
  const { push } = useToast();

  const assignment = assignments.find((a) => a.id === assignmentId) ?? null;
  const task: Task | undefined = assignment ? tasks.find((t) => t.id === assignment.taskId) : undefined;
  const member = assignment ? members.find((m) => m.id === assignment.memberId) : undefined;
  const group = assignment && groups.length ? groups.find((g) => assignment.assignedGroupIds.includes(g.id)) : undefined;

  const [status, setStatus] = useState<AssignmentStatus>('pending');
  const [dateStr, setDateStr] = useState('');
  const [notes, setNotes] = useState('');
  const [bonusOn, setBonusOn] = useState(false);
  const [bonusPts, setBonusPts] = useState('1');
  const [bonusReason, setBonusReason] = useState('');
  const [minusOn, setMinusOn] = useState(false);
  const [minusPts, setMinusPts] = useState('1');
  const [minusReason, setMinusReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [now] = useState(() => new Date());

  useEffect(() => {
    if (assignment && task) {
      setStatus(assignment.status === 'cancelled' ? 'pending' : assignment.status);
      setDateStr(assignment.completionDate ? toDateInput(assignment.completionDate) : toDateInput(new Date()));
      setNotes(assignment.notes ?? '');
      setBonusOn(assignment.status === 'completed');
      setBonusPts(String(task.points));
      setBonusReason(assignment.status === 'completed' ? 'تم التسليم في الموعد' : '');
      setMinusOn(false);
      setMinusPts(String(task.points));
      setMinusReason('');
      setError(null);
    }
  }, [assignmentId, assignment, task]);

  const timing = useMemo(() => {
    if (status !== 'completed' || !task) return null;
    const cd = dateStr ? new Date(`${dateStr}T12:00:00`) : null;
    const onTime = !task.deadline || !cd || cd.getTime() <= task.deadline.getTime();
    return { onTime, cd };
  }, [status, dateStr, task]);

  if (!assignment || !task || !member) return null;
  const locked = task.status !== 'active';

  async function onSave() {
    try {
      if (!assignment || !member) return;
      if (status === 'completed' && !dateStr) throw new Error('حالة Completed تتطلب تحديد تاريخ التسليم');
      const bPts = parseInt(bonusPts, 10);
      const mPts = parseInt(minusPts, 10);
      if (bonusOn && (!Number.isInteger(bPts) || bPts < 1)) throw new Error('نقاط Bonus: عدد صحيح 1 على الأقل');
      if (minusOn && (!Number.isInteger(mPts) || mPts < 1)) throw new Error('نقاط Minus: عدد صحيح 1 على الأقل');
      if (minusOn && !minusReason.trim()) throw new Error('سبب الخصم (Minus) إجباري');

      const result = await updateAssignment(assignment.id, {
        status,
        completionDate: status === 'completed' && dateStr ? new Date(`${dateStr}T12:00:00`) : null,
        notes,
      });

      const parts: string[] = [`${member.displayName} → ${STATUS_LABELS[status]}${result.pointsEarned ? '' : ''}`];
      if (status === 'completed' && timing) parts.push(timing.onTime ? '(On Time)' : '(Completed Late)');

      if (bonusOn) {
        await addScoreEvent({
          memberId: assignment.memberId, type: 'bonus', points: bPts,
          reason: bonusReason.trim() || 'أداء ممتاز', taskId: assignment.taskId,
          groupId: assignment.assignedGroupIds[0],
        });
        parts.push(`⭐ Bonus +${bPts}`);
      }
      if (minusOn) {
        await addScoreEvent({
          memberId: assignment.memberId, type: 'minus', points: mPts,
          reason: minusReason.trim(), taskId: assignment.taskId,
          groupId: assignment.assignedGroupIds[0],
        });
        parts.push(`➖ Minus -${mPts}`);
      }
      push(`تم الحفظ: ${parts.join(' · ')}`, 'success');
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
      wide
      footer={
        locked ? (
          <Button variant="secondary" onClick={onClose}>إغلاق</Button>
        ) : (
          <>
            <Button variant="primary" onClick={onSave}>✓ تأكيد وحفظ</Button>
            <Button variant="ghost" onClick={onClose}>إلغاء</Button>
          </>
        )
      }
    >
      {locked ? (
        <p className="rounded-lg bg-amber-50 p-4 text-sm text-amber-800">
          هذه المهمة {task.status === 'cancelled' ? 'ملغاة' : 'مغلقة'} — سجلاتها مقفلة.
        </p>
      ) : (
        <div className="space-y-4">
          {/* الحالة */}
          <div className="grid grid-cols-2 gap-2">
            {STATUS_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => { setStatus(opt.value); setError(null); if (opt.value === 'completed') setBonusOn(true); }}
                className={cn('rounded-xl border-2 p-3 text-start transition',
                  status === opt.value ? opt.cls : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300')}
              >
                <p className="text-sm font-bold">{opt.label}</p>
                <p className="mt-0.5 text-xs opacity-80">{opt.desc}</p>
              </button>
            ))}
          </div>

          {status === 'completed' && (
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">تاريخ التسليم *</label>
              <Input type="date" value={dateStr} max={toDateInput(new Date())} onChange={(e) => setDateStr(e.target.value)} />
              {timing && (
                <p className={cn('mt-2 rounded-lg px-3 py-2 text-xs font-medium',
                  timing.onTime ? 'bg-emerald-50 text-emerald-700' : 'bg-orange-50 text-orange-700')}>
                  {timing.onTime ? 'سيُحتسب On Time ✓' : 'سيُحتسب Completed Late (بعد الموعد)'}
                </p>
              )}
            </div>
          )}

          {/* Bonus اختياري */}
          <div className={cn('rounded-xl border-2 p-3 transition', bonusOn ? 'border-emerald-400 bg-emerald-50/40' : 'border-slate-200')}>
            <label className="flex cursor-pointer items-center justify-between">
              <span className="text-sm font-bold text-emerald-700">⭐ إضافة Bonus (اختياري)</span>
              <input type="checkbox" checked={bonusOn} onChange={(e) => setBonusOn(e.target.checked)} className="h-5 w-5 accent-emerald-600" />
            </label>
            {bonusOn && (
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">نقاط Bonus</label>
                  <Input type="number" min="1" max="100" value={bonusPts} onChange={(e) => setBonusPts(e.target.value)} />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-slate-600">سبب Bonus</label>
                  <Input value={bonusReason} onChange={(e) => setBonusReason(e.target.value)} placeholder="مثال: تم التسليم في الموعد وبجودة ممتازة" />
                </div>
              </div>
            )}
          </div>

          {/* Minus اختياري — يدوي بالكامل (لا تلقائي مع Overdue أبدًا) */}
          <div className={cn('rounded-xl border-2 p-3 transition', minusOn ? 'border-rose-400 bg-rose-50/40' : 'border-slate-200')}>
            <label className="flex cursor-pointer items-center justify-between">
              <span className="text-sm font-bold text-rose-700">➖ إضافة Minus (يدوي — قرارك)</span>
              <input type="checkbox" checked={minusOn} onChange={(e) => setMinusOn(e.target.checked)} className="h-5 w-5 accent-rose-600" />
            </label>
            {minusOn && (
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">نقاط Minus</label>
                  <Input type="number" min="1" max="100" value={minusPts} onChange={(e) => setMinusPts(e.target.value)} />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-slate-600">سبب الخصم <span className="text-rose-500">*</span> (إجباري)</label>
                  <Input value={minusReason} onChange={(e) => setMinusReason(e.target.value)} placeholder="مثال: تم التسليم بعد الموعد" />
                </div>
              </div>
            )}
          </div>

          {/* ملاحظة المهمة */}
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">ملاحظة على المهمة (اختياري)</label>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {QUICK_NOTES.map((qn) => (
                <button key={qn} type="button" onClick={() => setNotes(qn)}
                  className={cn('rounded-full border px-3 py-1 text-xs transition',
                    notes === qn ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300')}>
                  {qn}
                </button>
              ))}
            </div>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} className="min-h-16" placeholder="أو اكتب ملاحظة حرة…" />
          </div>

          {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

          {/* معاينة التأكيد */}
          <div className="rounded-xl bg-slate-900 p-3 text-xs text-slate-200">
            <p className="mb-1 font-bold text-white">سيتم حفظ ما يلي:</p>
            <p>الحالة: <b>{STATUS_LABELS[status]}</b>{status === 'completed' && timing ? (timing.onTime ? ' — On Time' : ' — Completed Late') : ''}</p>
            {bonusOn && <p>Bonus: <b className="text-emerald-400">+{bonusPts}</b> — {bonusReason || 'أداء ممتاز'}</p>}
            {minusOn && <p>Minus: <b className="text-rose-400">-{minusPts}</b> — {minusReason || '—'}</p>}
            <p className="mt-1 text-slate-400">
              Task: {task.title} · Group: {group?.name ?? '—'} · Supervisor: {user?.fullName ?? '—'} · {fmtDateTime(now)}
            </p>
          </div>
        </div>
      )}
    </Modal>
  );
}
