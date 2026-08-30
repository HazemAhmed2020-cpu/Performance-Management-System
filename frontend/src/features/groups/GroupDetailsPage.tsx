import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Badge, Button, Card, EmptyState, Input, PageHeader, Select, StatCard } from '@/components/ui/primitives';
import { Modal } from '@/components/ui/Modal';
import { AssignmentStatusBadge } from '@/components/ui/StatusBadge';
import { UpdateStatusModal } from '@/features/tasks/components/UpdateStatusModal';
import { useDemo } from '@/features/demo/DemoStore';
import type { Member, ScoreEvent } from '@/lib/types';
import { fmtDate, fmtDateTime, pctText } from '@/lib/utils';

/** Group Details — مصفوفة المتابعة + فلاتر + مقاييس كل عضو داخل هذا الجروب تحديدًا */
export default function GroupDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const { groups, members, tasks, assignments, scoreEvents, groupStatsList } = useDemo();
  const [editId, setEditId] = useState<string | null>(null);
  const [viewMember, setViewMember] = useState<Member | null>(null);

  // الفلاتر
  const [search, setSearch] = useState('');
  const [taskFilter, setTaskFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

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
  const groupMembers = members.filter((m) => m.status === 'active' && m.groupIds.includes(group.id));
  const groupTasks = tasks
    .filter((t) => t.status === 'active' && t.groupIds.includes(group.id))
    .sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime());

  // مصفوفة: صفوف الأعضاء (بحث) × أعمدة المهام (فلتر مهمة) + فلتر حالة
  const filteredMembers = useMemo(
    () => groupMembers.filter((m) => m.displayName.includes(search.trim())),
    [groupMembers, search],
  );
  const filteredTasks = useMemo(
    () => (taskFilter === 'all' ? groupTasks : groupTasks.filter((t) => t.id === taskFilter)),
    [groupTasks, taskFilter],
  );
  const cellOf = (memberId: string, taskId: string) =>
    assignments.find((a) => a.taskId === taskId && a.memberId === memberId && a.assignedGroupIds.includes(group.id));
  const cellMatchesFilter = (a: ReturnType<typeof cellOf>) => {
    if (!a) return statusFilter === 'all';
    if (statusFilter === 'all') return true;
    if (statusFilter === 'overdue') {
      const t = tasks.find((x) => x.id === a.taskId)!;
      return a.status === 'pending' && !!t.deadline && t.deadline < new Date();
    }
    return a.status === statusFilter;
  };

  // مقاييس العضو داخل هذا الجروب
  const memberMetrics = (m: Member) => {
    const list = assignments.filter((a) => a.memberId === m.id && a.assignedGroupIds.includes(group.id) && a.status !== 'cancelled');
    const completedList = list.filter((a) => a.status === 'completed');
    const late = completedList.filter((a) => {
      const t = tasks.find((x) => x.id === a.taskId);
      return t?.deadline && a.completionDate && a.completionDate.getTime() > t.deadline.getTime();
    });
    const evs = scoreEvents.filter((e) => e.memberId === m.id && (e.groupId === group.id));
    const bonus = evs.filter((e) => e.type === 'bonus');
    const minus = evs.filter((e) => e.type === 'minus');
    return {
      assigned: list.length,
      completed: completedList.length,
      late: late.length,
      bonusCount: bonus.length,
      bonusPoints: bonus.reduce((s, e) => s + e.points, 0),
      minusCount: minus.length,
      minusPoints: minus.reduce((s, e) => s + e.points, 0),
      events: evs.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
    };
  };

  const EventLine = ({ e }: { e: ScoreEvent }) => (
    <li className="rounded-xl border border-slate-100 bg-white p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`text-sm font-black ${e.type === 'bonus' ? 'text-emerald-600' : 'text-rose-600'}`}>
          {e.type === 'bonus' ? `+${e.points}` : `-${e.points}`}
        </span>
        <span className="text-sm font-medium text-slate-800">Task: {e.taskTitle ?? 'بدون مهمة (يدوي)'}</span>
      </div>
      <div className="mt-1 space-y-0.5 text-xs text-slate-500">
        <p>Group: <span className="font-medium text-slate-600">{e.groupName ?? group.name}</span></p>
        <p>Reason: <span className="font-medium text-slate-600">{e.reason ?? '—'}</span></p>
        <p>Date: <span className="font-medium text-slate-600">{fmtDateTime(e.createdAt)}</span></p>
        <p>Supervisor: <span className="font-medium text-slate-600">{e.supervisor}</span></p>
      </div>
    </li>
  );

  return (
    <>
      <PageHeader
        title={group.name}
        actions={<Link to="/groups" className="text-sm font-medium text-brand-600 hover:underline">→ كل المجموعات</Link>}
      />

      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        <StatCard label="أعضاء نشطون" value={stats.activeMembers > 0 ? stats.activeMembers : '—'} hint={stats.activeMembers === 0 ? 'لا يوجد أعضاء حاليًا' : undefined} tone="slate" />
        <StatCard label="نسبة الإنجاز" value={stats.completionRate === null ? '—' : pctText(stats.completionRate)} hint={stats.completionRate === null ? 'لا توجد مهام محسومة بعد' : undefined} tone="green" />
        <StatCard label="نقاط الفترة" value={stats.totalPoints} tone="brand" />
        <StatCard label="مهام مفتوحة" value={stats.openTasks > 0 ? stats.openTasks : '—'} hint={stats.openTasks === 0 ? 'لا توجد مهام حاليًا' : undefined} tone="amber" />
      </div>

      <Card className="mb-4">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold text-slate-800">مصفوفة المتابعة</h2>
          <div className="flex flex-wrap gap-1.5 text-xs">
            <Badge tone="green">On Time</Badge>
            <Badge tone="orange">Completed Late</Badge>
            <Badge tone="amber">Pending</Badge>
            <Badge tone="rose">Overdue / Not Completed</Badge>
            <Badge tone="sky">Excused</Badge>
          </div>
        </div>

        {/* الفلاتر */}
        <div className="mb-4 flex flex-wrap gap-2">
          <Input placeholder="🔍 بحث باسم العضو…" value={search} onChange={(e) => setSearch(e.target.value)} className="max-w-52" />
          <Select value={taskFilter} onChange={(e) => setTaskFilter(e.target.value)} className="max-w-56">
            <option value="all">كل المهام</option>
            {groupTasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
          </Select>
          <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="max-w-44">
            <option value="all">كل الحالات</option>
            <option value="pending">Pending</option>
            <option value="overdue">Overdue</option>
            <option value="completed">Completed</option>
            <option value="not_completed">Not Completed</option>
            <option value="excused">Excused</option>
          </Select>
        </div>

        {groupTasks.length === 0 ? (
          <EmptyState title="لا توجد مهام حاليًا" hint="أنشئ مهمة واختر هذه المجموعة — المجموعة تبقى ظاهرة دائمًا" />
        ) : filteredMembers.length === 0 ? (
          <EmptyState title={groupMembers.length === 0 ? 'لا يوجد أعضاء حاليًا' : 'لا نتائج للبحث'} hint={groupMembers.length === 0 ? 'أضف الأعضاء تدريجيًا من صفحة Members' : undefined} />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-max text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50">
                  <th className="sticky right-0 z-20 bg-slate-50 px-4 py-3 text-start text-xs font-semibold text-slate-500">العضو</th>
                  {filteredTasks.map((t) => {
                    const assignedCount = assignments.filter((a) => a.taskId === t.id && a.assignedGroupIds.includes(group.id) && a.status !== 'cancelled').length;
                    return (
                      <th key={t.id} className="max-w-44 px-3 py-3 text-center align-top">
                        <p className="text-xs font-bold text-slate-700">{t.title}</p>
                        <p className="mt-1 text-[10px] font-normal text-slate-400">
                          {t.points} نقاط · {t.deadline ? fmtDate(t.deadline) : 'بلا موعد'}
                        </p>
                        {assignedCount === 0 && (
                          <p className="mt-1 text-[10px] font-medium text-amber-600">المهمة غير مسندة لأعضاء</p>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {filteredMembers.map((m) => (
                  <tr key={m.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/50">
                    <td className="sticky right-0 z-10 bg-white px-4 py-2.5 font-medium text-slate-800">{m.displayName}</td>
                    {filteredTasks.map((t) => {
                      const a = cellOf(m.id, t.id);
                      const dim = !cellMatchesFilter(a);
                      return (
                        <td key={t.id} className={dim ? 'px-3 py-2.5 text-center opacity-25' : 'px-3 py-2.5 text-center'}>
                          {a ? (
                            <button onClick={() => setEditId(a.id)} title="انقر للتقييم" className="transition hover:scale-110">
                              <AssignmentStatusBadge assignment={a} task={t} />
                            </button>
                          ) : (
                            <span className="text-xs text-slate-300" title="غير مستهدف في هذه المهمة">—</span>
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

      {/* مقاييس كل عضو داخل هذا الجروب */}
      <Card>
        <h2 className="mb-4 font-bold text-slate-800">أداء الأعضاء داخل {group.name}</h2>
        {groupMembers.length === 0 ? (
          <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-400">لا يوجد أعضاء حاليًا — ستظهر هنا مؤشراتهم فور إضافتهم للمجموعة</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-max text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
                  <th className="px-3 py-2 text-start font-semibold">العضو</th>
                  <th className="px-3 py-2 text-center font-semibold">مطلوبة</th>
                  <th className="px-3 py-2 text-center font-semibold">مكتملة</th>
                  <th className="px-3 py-2 text-center font-semibold">متأخرة</th>
                  <th className="px-3 py-2 text-center font-semibold">Bonus مرات</th>
                  <th className="px-3 py-2 text-center font-semibold">Bonus نقاط</th>
                  <th className="px-3 py-2 text-center font-semibold">Minus مرات</th>
                  <th className="px-3 py-2 text-center font-semibold">Minus نقاط</th>
                  <th className="px-3 py-2 text-end font-semibold"></th>
                </tr>
              </thead>
              <tbody>
                {groupMembers.map((m) => {
                  const mt = memberMetrics(m);
                  return (
                    <tr key={m.id} className="border-b border-slate-100 last:border-0">
                      <td className="px-3 py-2 font-medium text-slate-800">{m.displayName}</td>
                      <td className="px-3 py-2 text-center">{mt.assigned}</td>
                      <td className="px-3 py-2 text-center font-bold text-emerald-700">{mt.completed}</td>
                      <td className="px-3 py-2 text-center text-orange-600">{mt.late}</td>
                      <td className="px-3 py-2 text-center text-brand-600">{mt.bonusCount}</td>
                      <td className="px-3 py-2 text-center font-bold text-brand-600">+{mt.bonusPoints}</td>
                      <td className="px-3 py-2 text-center text-rose-600">{mt.minusCount}</td>
                      <td className="px-3 py-2 text-center font-bold text-rose-600">-{mt.minusPoints}</td>
                      <td className="px-3 py-2 text-end">
                        <Button variant="secondary" className="!px-3 !py-1 text-xs" onClick={() => setViewMember(m)}>View Details</Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* View Details: سجل العضو داخل هذا الجروب تحديدًا */}
      <Modal
        open={!!viewMember}
        onClose={() => setViewMember(null)}
        title={`📊 ${viewMember?.displayName ?? ''} — السجل داخل ${group.name}`}
        wide
      >
        {viewMember && (() => {
          const mt = memberMetrics(viewMember);
          const bonus = mt.events.filter((e) => e.type === 'bonus');
          const minus = mt.events.filter((e) => e.type === 'minus');
          return (
            <div className="space-y-5">
              <div className="flex flex-wrap gap-2">
                <Badge tone="green">Bonus: {bonus.length} مرة · +{bonus.reduce((s, e) => s + e.points, 0)}</Badge>
                <Badge tone="rose">Minus: {minus.length} مرة · -{minus.reduce((s, e) => s + e.points, 0)}</Badge>
              </div>
              <div>
                <h3 className="mb-2 text-sm font-bold text-emerald-700">⭐ Bonus</h3>
                {bonus.length === 0
                  ? <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-400">لا أحداث Bonus في هذا الجروب بعد</p>
                  : <ul className="space-y-2">{bonus.map((e) => <EventLine key={e.id} e={e} />)}</ul>}
              </div>
              <div>
                <h3 className="mb-2 text-sm font-bold text-rose-700">➖ Minus</h3>
                {minus.length === 0
                  ? <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-400">لا أحداث Minus في هذا الجروب بعد</p>
                  : <ul className="space-y-2">{minus.map((e) => <EventLine key={e.id} e={e} />)}</ul>}
              </div>
            </div>
          );
        })()}
      </Modal>

      <UpdateStatusModal assignmentId={editId} onClose={() => setEditId(null)} />
    </>
  );
}
