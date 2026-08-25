import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Card, PageHeader, ProgressBar, StatCard } from '@/components/ui/primitives';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { useDemo } from '@/features/demo/DemoStore';
import type { Task } from '@/lib/types';
import { fmtDeadline, pctText } from '@/lib/utils';

export default function DashboardPage() {
  const { groups, members, tasks, assignments, topContributors, groupStatsList } = useDemo();
  const now = new Date();

  const counts = useMemo(() => ({
    totalMembers: members.filter((m) => m.status !== 'archived').length,
    activeMembers: members.filter((m) => m.status === 'active').length,
    totalGroups: groups.filter((g) => g.status === 'active').length,
    totalTasks: tasks.length,
    activeTasks: tasks.filter((t) => t.status === 'active').length,
    completedTasks: tasks.filter((t) => t.status === 'completed').length,
    cancelledTasks: tasks.filter((t) => t.status === 'cancelled').length,
    pendingAssignments: assignments.filter((a) => a.status === 'pending').length,
  }), [members, groups, tasks, assignments]);

  const overdue = useMemo(() => {
    const memberName = new Map(members.map((m) => [m.id, m.displayName]));
    return assignments
      .filter((a) => {
        const t = tasks.find((x) => x.id === a.taskId);
        return a.status === 'pending' && t?.status === 'active' && t.deadline && t.deadline < now;
      })
      .map((a) => {
        const t = tasks.find((x) => x.id === a.taskId)!;
        return { taskId: t.id, title: t.title, memberName: memberName.get(a.memberId) ?? '—', deadline: t.deadline! };
      });
  }, [assignments, tasks, members, now]);

  const activeTasks = tasks.filter((t) => t.status === 'active');
  const groupsPerf = groupStatsList().sort((a, b) => (b.completionRate ?? -1) - (a.completionRate ?? -1));

  const taskCols: Column<Task>[] = [
    { key: 'title', header: 'المهمة', render: (t) => <span className="font-medium text-slate-800">{t.title}</span> },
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
      render: (t) => {
        if (!t.deadline) return <span className="text-slate-400">بلا موعد</span>;
        return (
          <span className={t.deadline < now ? 'font-semibold text-rose-600' : 'text-slate-600'}>
            {fmtDeadline(t.deadline)}
          </span>
        );
      },
    },
    { key: 'points', header: 'النقاط', align: 'center', render: (t) => <Badge tone="brand">{t.points}</Badge> },
    {
      key: 'progress',
      header: 'نسبة الإنجاز',
      render: (t) => {
        const rows = assignments.filter((a) => a.taskId === t.id && a.status !== 'cancelled');
        const done = rows.filter((a) => a.status === 'completed').length;
        return rows.length > 0
          ? <ProgressBar value={done / rows.length} tone={done === rows.length ? 'green' : 'brand'} />
          : <span className="text-xs text-slate-400">لا يوجد أعضاء</span>;
      },
    },
  ];

  return (
    <>
      <PageHeader title="Dashboard" subtitle="نظرة شاملة على أداء الـ Community — البيانات تتحدث فوراً مع كل تقييم" />

      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4 xl:grid-cols-7">
        <StatCard label="الأعضاء" value={counts.totalMembers} hint={`${counts.activeMembers} نشط`} tone="slate" />
        <StatCard label="المجموعات" value={counts.totalGroups} tone="slate" />
        <StatCard label="كل المهام" value={counts.totalTasks} tone="slate" />
        <StatCard label="مهام نشطة" value={counts.activeTasks} tone="brand" />
        <StatCard label="سجلات Pending" value={counts.pendingAssignments} tone="amber" />
        <StatCard label="Overdue الآن" value={overdue.length} tone="rose" />
        <StatCard label="مهام ملغاة" value={counts.cancelledTasks} tone="slate" />
      </div>

      {overdue.length > 0 && (
        <Card className="mb-6 border-rose-200 bg-rose-50/40">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-bold text-rose-800">⏰ مهام تجاوزت الموعد — تحتاج متابعة</h2>
            <Badge tone="rose">{overdue.length}</Badge>
          </div>
          <ul className="divide-y divide-rose-100 text-sm">
            {overdue.map((o, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Link to="/tasks" className="font-medium text-slate-800 hover:text-brand-700">{o.title}</Link>
                <span className="text-slate-500">
                  <b>{o.memberName}</b> — {fmtDeadline(o.deadline)}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="mb-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-bold text-slate-800">المهام النشطة</h2>
          <Link to="/tasks" className="text-sm font-medium text-brand-600 hover:underline">كل المهام ←</Link>
        </div>
        <DataTable columns={taskCols} rows={activeTasks} keyOf={(t) => t.id} emptyTitle="لا توجد مهام نشطة" emptyHint="أنشئ مهمة جديدة من صفحة Tasks" />
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-4 font-bold text-slate-800">🏆 Top Contributors</h2>
          <ul className="space-y-3">
            {topContributors(5).map((s, i) => (
              <li key={s.memberId} className="flex items-center gap-3">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-50 text-sm font-bold text-brand-700">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <Link to={`/members/${s.memberId}`} className="truncate font-medium text-slate-800 hover:text-brand-700">{s.displayName}</Link>
                    <span className="shrink-0 text-sm font-black text-brand-600">{s.totalPoints} نقطة</span>
                  </div>
                  <p className="text-xs text-slate-500">{s.completed} مكتملة · {pctText(s.onTimeRate)} في الموعد</p>
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-400">
            الترتيب: النقاط ← عدد المكتمل ← الالتزام بالموعد
          </p>
        </Card>

        <Card>
          <h2 className="mb-4 font-bold text-slate-800">📊 أداء المجموعات</h2>
          <ul className="space-y-4">
            {groupsPerf.map((g) => (
              <li key={g.groupId}>
                <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                  <Link to={`/groups/${g.groupId}`} className="font-medium text-slate-800 hover:text-brand-700">{g.groupName}</Link>
                  <span className="text-xs text-slate-500">{g.activeMembers} أعضاء · {g.openTasks} مهام مفتوحة</span>
                </div>
                <ProgressBar value={g.completionRate ?? 0} tone="green" />
                <p className="mt-1 text-xs text-slate-400">
                  إنجاز {g.completed}/{g.finalized} محسومة · متوسط {g.avgPointsPerMember ?? 0} نقطة/عضو
                </p>
              </li>
            ))}
          </ul>
          <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-400">
            النسبة = completed ÷ (completed + not_completed) — Excused خارج المقام
          </p>
        </Card>
      </div>
    </>
  );
}
