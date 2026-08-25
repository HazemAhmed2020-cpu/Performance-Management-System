import { useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { AssignmentStatusBadge } from '@/components/ui/StatusBadge';
import { UpdateStatusModal } from './UpdateStatusModal';
import { useDemo } from '@/features/demo/DemoStore';
import type { Task, TaskAssignment } from '@/lib/types';
import { cn, fmtDateTime, fmtDeadline } from '@/lib/utils';

/**
 * تفصيل تنفيذ المهمة لكل Group على حدة:
 * "جروب الميديا: مكتملة ✓ — جروب الجرافيك: غير مكتملة ✕"
 * الضغط على أي مجموعة يفتح أعضاءها في هذه المهمة للتقييم المباشر
 */

type GState = 'complete' | 'failed' | 'in_progress' | 'overdue' | 'partial' | 'empty';

export function groupTaskState(
  task: Task,
  rows: TaskAssignment[],
): { state: GState; done: number; total: number; pending: number; excused: number } {
  const total = rows.length;
  const done = rows.filter((r) => r.status === 'completed').length;
  const pending = rows.filter((r) => r.status === 'pending').length;
  const excused = rows.filter((r) => r.status === 'excused').length;

  let state: GState;
  if (total === 0) state = 'empty';
  else if (done === total) state = 'complete';
  else if (pending > 0)
    state = task.status === 'active' && task.deadline && task.deadline < new Date()
      ? 'overdue'
      : 'in_progress';
  else if (done === 0) state = 'failed';
  else state = 'partial';

  return { state, done, total, pending, excused };
}

const STATE_META: Record<GState, { label: string; cls: string }> = {
  complete: { label: 'مكتملة ✓', cls: 'bg-emerald-100 text-emerald-700' },
  failed: { label: 'غير مكتملة ✕', cls: 'bg-rose-100 text-rose-700' },
  in_progress: { label: 'جارية', cls: 'bg-amber-100 text-amber-800' },
  overdue: { label: 'متأخرة ⏰', cls: 'bg-rose-100 text-rose-700' },
  partial: { label: 'أنجزت جزئياً', cls: 'bg-orange-100 text-orange-700' },
  empty: { label: 'لا أعضاء', cls: 'bg-slate-100 text-slate-400' },
};

/** خلية المهمة: شريحة لكل Group بحالتها في هذه المهمة */
export function TaskGroupCell({ task }: { task: Task }) {
  const { groups, assignments } = useDemo();
  const [openGroup, setOpenGroup] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-1.5">
      {task.groupIds.map((gid) => {
        const g = groups.find((x) => x.id === gid);
        if (!g) return null;
        const rows = assignments.filter(
          (a) => a.taskId === task.id && a.assignedGroupIds.includes(gid) && a.status !== 'cancelled',
        );
        const { state, done, total } = groupTaskState(task, rows);
        const meta = STATE_META[state];
        return (
          <button
            key={gid}
            onClick={() => setOpenGroup(gid)}
            title="انقر لعرض أعضاء هذه المجموعة في المهمة وتقييمهم"
            className="group/chip flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-start transition hover:border-brand-400 hover:bg-brand-50/40"
          >
            <span className="truncate text-xs font-medium text-slate-600">{g.name}</span>
            <span className="flex shrink-0 items-center gap-1.5">
              {state !== 'empty' && (
                <span className={cn('text-[10px] font-bold', done === total ? 'text-emerald-600' : 'text-slate-400')}>
                  {done}/{total}
                </span>
              )}
              <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', meta.cls)}>
                {meta.label}
              </span>
            </span>
          </button>
        );
      })}
      {openGroup && (
        <TaskGroupModal task={task} groupId={openGroup} onClose={() => setOpenGroup(null)} />
      )}
    </div>
  );
}

/** نافذة: أعضاء مجموعة معينة داخل مهمة معينة — تقييم مباشر */
function TaskGroupModal({
  task,
  groupId,
  onClose,
}: {
  task: Task;
  groupId: string;
  onClose: () => void;
}) {
  const { groups, members, assignments } = useDemo();
  const [editId, setEditId] = useState<string | null>(null);

  const group = groups.find((g) => g.id === groupId)!;
  const rows = assignments
    .filter(
      (a) => a.taskId === task.id && a.assignedGroupIds.includes(groupId) && a.status !== 'cancelled',
    )
    .map((a) => ({ a, m: members.find((m) => m.id === a.memberId)! }))
    .filter((r) => r.m);
  const { done, total, pending, excused } = groupTaskState(task, rows.map((r) => r.a));
  const canEvaluate = task.status === 'active';

  return (
    <>
      <Modal open onClose={onClose} title={`${group.name} — ${task.title}`} wide>
        {/* ملخص المجموعة في المهمة */}
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <SummaryBox label="أنجز" value={`${done}/${total}`} tone={done === total && total > 0 ? 'green' : 'brand'} />
          <SummaryBox label="معلق" value={String(pending)} tone={pending > 0 ? 'amber' : 'slate'} />
          <SummaryBox label="Excused" value={String(excused)} tone="slate" />
          <SummaryBox label="Deadline" value={<span className="text-xs">{fmtDeadline(task.deadline, { short: true })}</span>} tone="slate" />
        </div>

        {rows.length === 0 ? (
          <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">
            لا يوجد أعضاء من هذه المجموعة مستهدفون في المهمة.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {rows.map(({ a, m }) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-slate-100 text-sm font-bold text-slate-600">
                  {m.displayName.charAt(0)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-slate-800">{m.displayName}</p>
                  {a.notes && <p className="text-xs text-slate-400">{a.notes}</p>}
                  {a.updatedBy && a.updatedAt && (
                    <p className="text-[10px] text-slate-400">آخر تحديث: {a.updatedBy} · {fmtDateTime(a.updatedAt)}</p>
                  )}
                </div>
                {canEvaluate ? (
                  <button
                    onClick={() => setEditId(a.id)}
                    title="انقر للتقييم"
                    className="transition hover:scale-110"
                  >
                    <AssignmentStatusBadge assignment={a} task={task} />
                  </button>
                ) : (
                  <AssignmentStatusBadge assignment={a} task={task} />
                )}
                {a.pointsEarned > 0 && (
                  <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-bold text-brand-700">
                    +{a.pointsEarned}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}

        {!canEvaluate && (
          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
            هذه المهمة {task.status === 'cancelled' ? 'ملغاة' : 'مغلقة'} — العرض فقط.
          </p>
        )}
      </Modal>

      <UpdateStatusModal assignmentId={editId} onClose={() => setEditId(null)} />
    </>
  );
}

function SummaryBox({
  label,
  value,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  tone: 'green' | 'brand' | 'amber' | 'slate';
}) {
  const tones = {
    green: 'text-emerald-600',
    brand: 'text-brand-600',
    amber: 'text-amber-600',
    slate: 'text-slate-600',
  } as const;
  return (
    <div className="rounded-lg bg-slate-50 px-3 py-2 text-center">
      <p className="text-[10px] font-medium text-slate-400">{label}</p>
      <p className={cn('text-sm font-black', tones[tone])}>{value}</p>
    </div>
  );
}
