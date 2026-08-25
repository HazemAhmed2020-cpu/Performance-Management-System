import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, Input, PageHeader } from '@/components/ui/primitives';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { useDemo } from '@/features/demo/DemoStore';
import type { Member } from '@/lib/types';
import { fmtDate } from '@/lib/utils';

export default function MembersPage() {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const { groups, members, memberStats } = useDemo();

  const stats = useMemo(() => new Map(memberStats().map((s) => [s.memberId, s])), [memberStats]);

  const rows = useMemo(
    () =>
      members.filter((m) => {
        if (statusFilter !== 'all' && m.status !== statusFilter) return false;
        if (query && !m.displayName.includes(query.trim())) return false;
        return true;
      }),
    [members, query, statusFilter],
  );

  const cols: Column<Member>[] = [
    {
      key: 'name',
      header: 'العضو',
      render: (m) => (
        <div className="flex items-center gap-3">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-slate-100 text-sm font-bold text-slate-600">
            {m.displayName.charAt(0)}
          </span>
          <div>
            <p className="font-medium text-slate-800">{m.displayName}</p>
            <p className="text-xs text-slate-400">انضم {fmtDate(m.joinDate)}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'groups',
      header: 'المجموعات',
      render: (m) => (
        <div className="flex flex-wrap gap-1">
          {m.groupIds.length === 0 && <span className="text-xs text-slate-400">—</span>}
          {m.groupIds.map((gid) => (
            <Badge key={gid} tone="slate">
              {groups.find((g) => g.id === gid)?.name ?? '—'}
            </Badge>
          ))}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'الحالة',
      render: (m) =>
        m.status === 'active' ? <Badge tone="green">Active</Badge>
        : m.status === 'inactive' ? <Badge tone="amber">Inactive</Badge>
        : <Badge tone="gray">Archived</Badge>,
    },
    {
      key: 'stats',
      header: 'ملخص الأداء',
      render: (m) => {
        const s = stats.get(m.id);
        if (!s) return <span className="text-xs text-slate-400">لا سجلات بعد</span>;
        return (
          <span className="text-xs text-slate-600">
            <b className="text-brand-600">{s.totalPoints}</b> نقطة · {s.completed} مكتملة ·{' '}
            {s.notCompleted} فاشلة · {s.pending} معلقة
          </span>
        );
      },
    },
    {
      key: 'actions',
      header: '',
      align: 'end',
      render: (m) => (
        <Link to={`/members/${m.id}`} className="text-xs font-medium text-brand-600 hover:underline">
          الأداء التفصيلي ←
        </Link>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Members"
        subtitle="أعضاء الـ Community وعضوياتهم وأداؤهم"
        actions={<Button variant="primary" disabled title="يُفعّل بالربط الحقيقي">+ إضافة عضو</Button>}
      />

      <div className="mb-4 flex flex-wrap gap-3">
        <Input
          placeholder="🔍 بحث بالاسم…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="max-w-64"
        />
        <div className="flex gap-1 rounded-lg border border-slate-200 bg-white p-1 text-sm">
          {[
            { v: 'all', l: 'الكل' },
            { v: 'active', l: 'نشط' },
            { v: 'inactive', l: 'موقوف' },
            { v: 'archived', l: 'مؤرشف' },
          ].map((f) => (
            <button
              key={f.v}
              onClick={() => setStatusFilter(f.v)}
              className={`rounded-md px-3 py-1.5 font-medium transition ${
                statusFilter === f.v ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              {f.l}
            </button>
          ))}
        </div>
      </div>

      <DataTable columns={cols} rows={rows} keyOf={(m) => m.id} emptyTitle="لا يوجد أعضاء مطابقون" />
    </>
  );
}
