import { Link, useParams } from 'react-router-dom';
import { Badge, Card, EmptyState, PageHeader, StatCard } from '@/components/ui/primitives';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { AssignmentStatusBadge, STATUS_LABELS, TaskStatusBadge } from '@/components/ui/StatusBadge';
import { UpdateStatusModal } from '@/features/tasks/components/UpdateStatusModal';
import { useDemo } from '@/features/demo/DemoStore';
import type { TaskAssignment } from '@/lib/types';
import { fmtDate, fmtDateTime, pctText } from '@/lib/utils';
import { useState } from 'react';

/** Member Performance — كل مؤشرات العضو + سجل مهامه التفصيلي + سجل التغييرات */
export default function MemberPerformancePage() {
  const { id } = useParams<{ id: string }>();
  const { members, tasks, assignments, history, memberStats } = useDemo();
  const [editId, setEditId] = useState<string | null>(null);

  const member = members.find((m) => m.id === id);
  if (!member) {
    return (
      <EmptyState
        title="العضو غير موجود"
        action={<Link to="/members" className="text-sm font-medium text-brand-600 hover:underline">العودة إلى Members ←</Link>}
      />
    );
  }

  const stats = memberStats().find((s) => s.memberId === member.id);
  const rows = assignments
    .filter((a) => a.memberId === member.id)
    .sort((a, b) => {
      const ta = tasks.find((t) => t.id === a.taskId)!;
      const tb = tasks.find((t) => t.id === b.taskId)!;
      return tb.sentAt.getTime() - ta.sentAt.getTime();
    });
  const memberHistory = history.filter((h) => h.memberId === member.id);

  const cols: Column<TaskAssignment>[] = [
    {
      key: 'task',
      header: 'المهمة',
      render: (a) => {
        const t = tasks.find((x) => x.id === a.taskId)!;
        return (
          <div>
            <p className="font-medium text-slate-800">{t.title}</p>
            <div className="mt-0.5"><TaskStatusBadge status={t.status} deadline={t.deadline} /></div>
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'تنفيذه',
      render: (a) => {
        const t = tasks.find((x) => x.id === a.taskId)!;
        const badge = <AssignmentStatusBadge assignment={a} task={t} />;
        return t.status === 'active' && a.status !== 'cancelled' ? (
          <button onClick={() => setEditId(a.id)} title="انقر للتقييم" className="transition hover:scale-110">
            {badge}
          </button>
        ) : badge;
      },
    },
    { key: 'points', header: 'النقاط', align: 'center', render: (a) => a.pointsEarned > 0 ? <Badge tone="brand">+{a.pointsEarned}</Badge> : <span className="text-slate-400">0</span> },
    { key: 'completion', header: 'تاريخ التسليم', render: (a) => fmtDate(a.completionDate) },
    { key: 'finalized', header: 'تاريخ الحسم', render: (a) => fmtDateTime(a.finalizedAt) },
    {
      key: 'notes',
      header: 'ملاحظات',
      render: (a) => a.notes ? <span className="text-xs text-slate-500">{a.notes}</span> : <span className="text-slate-300">—</span>,
    },
    {
      key: 'by',
      header: 'آخر تحديث',
      render: (a) => a.updatedBy && a.updatedAt
        ? <span className="text-xs text-slate-400">{a.updatedBy} · {fmtDateTime(a.updatedAt)}</span>
        : <span className="text-xs text-slate-300">—</span>,
    },
  ];

  return (
    <>
      <PageHeader
        title={member.displayName}
        subtitle={`انضم ${fmtDate(member.joinDate)} · ${member.groupIds.length} عضوية`}
        actions={<Link to="/members" className="text-sm font-medium text-brand-600 hover:underline">→ كل الأعضاء</Link>}
      />

      {stats ? (
        <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3">
          <StatCard label="النقاط" value={stats.totalPoints} tone="brand" hint="إجمالي النقاط المكتسبة" />
          <StatCard label="مكتملة" value={stats.completed} tone="green" hint={`${stats.onTime} في الموعد · ${stats.late} متأخرة`} />
          <StatCard label="معلقة الآن" value={stats.pending} tone="amber" hint="مهام مفتوحة لم تُحسم" />
          <StatCard label="Completion Rate" value={pctText(stats.completionRate)} tone="slate" hint="Excused خارج المقام" />
          <StatCard label="On-Time Rate" value={pctText(stats.onTimeRate)} tone="slate" hint="من بين المهام المكتملة" />
          <StatCard label="Not Completed" value={stats.notCompleted} tone="rose" hint="مهام لم تُنفَّذ بدون عذر" />
        </div>
      ) : (
        <div className="mb-6">
          <EmptyState title="لا سجلات لهذا العضو بعد" hint="ستظهر المؤشرات فور تخصيص أول مهمة له" />
        </div>
      )}

      <Card className="mb-6">
        <h2 className="mb-4 font-bold text-slate-800">سجل المهام ({rows.length})</h2>
        <DataTable columns={cols} rows={rows} keyOf={(a) => a.id} emptyTitle="لا مهام بعد" />
      </Card>

      {memberHistory.length > 0 && (
        <Card>
          <h2 className="mb-4 font-bold text-slate-800">🕘 سجل التغييرات (Assignment History)</h2>
          <ul className="space-y-3">
            {memberHistory.map((h) => {
              const t = tasks.find((x) => x.id === h.taskId);
              return (
                <li key={h.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-100 px-3 py-2 text-sm">
                  <span className="font-medium text-slate-700">{t?.title ?? '—'}</span>
                  <span className="text-xs text-slate-400">
                    {h.fromStatus ? STATUS_LABELS[h.fromStatus] : 'جديد'} → <b className="text-slate-600">{STATUS_LABELS[h.toStatus]}</b>
                  </span>
                  <span className="ms-auto text-xs text-slate-400">{h.changedBy} · {fmtDateTime(h.changedAt)}</span>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <UpdateStatusModal assignmentId={editId} onClose={() => setEditId(null)} />
    </>
  );
}
