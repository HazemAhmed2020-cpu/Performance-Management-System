import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Badge, Card, EmptyState, PageHeader, ProgressBar, StatCard } from '@/components/ui/primitives';
import { AssignmentStatusBadge } from '@/components/ui/StatusBadge';
import { UpdateStatusModal } from '@/features/tasks/components/UpdateStatusModal';
import { useDemo } from '@/features/demo/DemoStore';
import { fmtDeadline, pctText } from '@/lib/utils';

/**
 * Group Details — مصفوفة المتابعة: قلب الاستخدام اليومي (F-06)
 * صفوف = أعضاء المجموعة النشطون | أعمدة = المهام النشطة للمجموعة
 * انقر أي شارة لفتح نافذة التقييم
 */
export default function GroupDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const { groups, members, tasks, assignments, groupStatsList } = useDemo();
  const [editId, setEditId] = useState<string | null>(null);

  const group = groups.find((g) => g.id === id);
  if (!group) {
    return (
      <EmptyState
        title="المجموعة غير موجودة"
        action={<Link to="/groups" className="text-sm font-medium text-brand-600 hover:underline">العودة إلى Groups ←</Link>}
      />
    );
  }

  const stats = groupStatsList().find((s) => s.groupId === group.id)!;
  const groupMembers = members.filter(
    (m) => m.status === 'active' && m.groupIds.includes(group.id),
  );
  const groupTasks = tasks
    .filter((t) => t.status === 'active' && t.groupIds.includes(group.id))
    .sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime());

  return (
    <>
      <PageHeader
        title={group.name}
        subtitle={group.description}
        actions={<Link to="/groups" className="text-sm font-medium text-brand-600 hover:underline">→ كل المجموعات</Link>}
      />

      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        <StatCard label="أعضاء نشطون" value={stats.activeMembers} tone="slate" />
        <StatCard label="نسبة الإنجاز" value={pctText(stats.completionRate)} tone="green" hint="completed ÷ (completed + not_completed)" />
        <StatCard label="نقاط الفترة" value={stats.totalPoints} tone="brand" />
        <StatCard label="مهام مفتوحة" value={stats.openTasks} tone="amber" />
      </div>

      <Card className="mb-4">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-bold text-slate-800">مصفوفة المتابعة</h2>
            <p className="text-xs text-slate-500">انقر أي حالة لتقييمها — On Time/Late تُشتق تلقائياً من التواريخ</p>
          </div>
          <div className="flex flex-wrap gap-1.5 text-xs">
            <Badge tone="green">On Time ✓</Badge>
            <Badge tone="orange">Late ✓</Badge>
            <Badge tone="amber">Pending</Badge>
            <Badge tone="rose">Not Completed / Overdue</Badge>
            <Badge tone="sky">Excused</Badge>
          </div>
        </div>

        {groupTasks.length === 0 ? (
          <EmptyState
            title="لا توجد مهام نشطة لهذه المجموعة"
            hint="أنشئ مهمة جديدة من صفحة Tasks واختر هذه المجموعة"
          />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-max text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50">
                  <th className="sticky right-0 z-10 bg-slate-50 px-4 py-3 text-start text-xs font-semibold text-slate-500">
                    العضو
                  </th>
                  {groupTasks.map((t) => (
                    <th key={t.id} className="max-w-44 px-3 py-3 text-center align-top">
                      <p className="text-xs font-bold text-slate-700">{t.title}</p>
                      <p className="mt-1 text-[10px] font-normal text-slate-400">
                        {t.points} نقاط · {fmtDeadline(t.deadline, { short: true })}
                      </p>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {groupMembers.map((m) => (
                  <tr key={m.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/50">
                    <td className="sticky right-0 z-10 bg-white px-4 py-2.5 font-medium text-slate-800">
                      {m.displayName}
                    </td>
                    {groupTasks.map((t) => {
                      const a = assignments.find(
                        (x) => x.taskId === t.id && x.memberId === m.id && x.assignedGroupIds.includes(group.id),
                      );
                      return (
                        <td key={t.id} className="px-3 py-2.5 text-center">
                          {a ? (
                            <button
                              onClick={() => setEditId(a.id)}
                              title="انقر للتقييم"
                              className="rounded-full transition hover:scale-110 hover:shadow"
                            >
                              <AssignmentStatusBadge assignment={a} task={t} />
                            </button>
                          ) : (
                            <span className="text-xs text-slate-300" title="لم يكن مستهدفاً عند إرسال المهمة">—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <h2 className="mb-3 font-bold text-slate-800">تفصيل أداء الفريق</h2>
        <div className="space-y-3">
          {groupMembers.map((m) => {
            const rows = assignments.filter(
              (a) => a.memberId === m.id && a.assignedGroupIds.includes(group.id) && a.status !== 'cancelled',
            );
            const done = rows.filter((a) => a.status === 'completed').length;
            const open = rows.filter((a) => a.status === 'pending').length;
            return (
              <div key={m.id} className="flex items-center gap-3 text-sm">
                <span className="w-20 shrink-0 font-medium text-slate-700">{m.displayName}</span>
                <div className="flex-1">
                  <ProgressBar value={rows.length ? done / rows.length : 0} tone={done === rows.length && rows.length > 0 ? 'green' : 'brand'} />
                </div>
                <span className="w-28 shrink-0 text-xs text-slate-500">
                  {done}/{rows.length} منجز{open > 0 ? ` · ${open} معلقة` : ''}
                </span>
                <Link to={`/members/${m.id}`} className="shrink-0 text-xs font-medium text-brand-600 hover:underline">
                  التفاصيل ←
                </Link>
              </div>
            );
          })}
        </div>
      </Card>

      <UpdateStatusModal assignmentId={editId} onClose={() => setEditId(null)} />
    </>
  );
}
