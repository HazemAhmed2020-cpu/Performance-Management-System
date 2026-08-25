import { useState } from 'react';
import { Badge, Card, PageHeader, Select } from '@/components/ui/primitives';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { useDemo } from '@/features/demo/DemoStore';
import type { MemberStats } from '@/lib/types';
import { fmtDate, fmtDeadline } from '@/lib/utils';

type Period = 'this' | 'last' | 'all';

export default function WeeklyPage() {
  const [period, setPeriod] = useState<Period>('this');
  const { tasks, memberStats, weekWindow } = useDemo();

  const window = period === 'all' ? undefined : weekWindow(period);

  const rows = memberStats(window?.from, window?.to).sort(
    (a, b) => b.totalPoints - a.totalPoints,
  );

  // المهام المفتوحة الآن (خارج جدول التقييم — قاعدة 10.5)
  const openTasks = tasks.filter((t) => t.status === 'active');

  const cols: Column<MemberStats>[] = [
    {
      key: 'member',
      header: 'Member',
      render: (s) => <span className="font-medium text-slate-800">{s.displayName}</span>,
    },
    { key: 'completed', header: 'Completed', align: 'center', render: (s) => <b className="text-emerald-700">{s.completed}</b> },
    { key: 'onTime', header: 'On Time', align: 'center', render: (s) => s.onTime },
    { key: 'nc', header: 'Not Completed', align: 'center', render: (s) => s.notCompleted > 0 ? <b className="text-rose-600">{s.notCompleted}</b> : 0 },
    { key: 'late', header: 'Late', align: 'center', render: (s) => s.late > 0 ? <b className="text-orange-600">{s.late}</b> : 0 },
    { key: 'excused', header: 'Excused', align: 'center', render: (s) => s.excused > 0 ? <span className="text-sky-700">{s.excused}</span> : 0 },
    { key: 'points', header: 'Points', align: 'center', render: (s) => <Badge tone="brand">{s.totalPoints}</Badge> },
  ];

  return (
    <>
      <PageHeader
        title="Weekly Performance"
        subtitle={
          window
            ? `نافذة التقرير: ${fmtDate(window.from)} — ${fmtDate(window.to)}`
            : 'كل الفترات'
        }
        actions={
          <Select value={period} onChange={(e) => setPeriod(e.target.value as Period)} className="w-44">
            <option value="this">هذا الأسبوع</option>
            <option value="last">الأسبوع الماضي</option>
            <option value="all">كل الفترات</option>
          </Select>
        }
      />

      <DataTable
        columns={cols}
        rows={rows}
        keyOf={(s) => s.memberId}
        emptyTitle="لا سجلات محسومة في هذه النافذة"
        emptyHint="السجلات تُنسب لأسبوع حسمها: المكتملة بتاريخ التسليم والباقي بتاريخ الحسم"
      />

      <p className="mt-3 text-xs text-slate-400">
        Completed تشمل Late (منجزة لكن متأخرة) · Excused خارج مقام نسبة الإنجاز · النقاط كاملة للمتأخر (D-01)
      </p>

      <Card className="mt-6">
        <h2 className="mb-3 font-bold text-slate-800">⏳ مهام ما زالت مفتوحة الآن (خارج نافذة التقييم)</h2>
        <ul className="divide-y divide-slate-100 text-sm">
          {openTasks.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="font-medium text-slate-800">{t.title}</span>
              <span className="text-xs text-slate-500">
                {t.deadline ? fmtDeadline(t.deadline) : 'بلا موعد'} · {t.points} نقاط
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
