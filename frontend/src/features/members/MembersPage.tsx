import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, Input, PageHeader, Select } from '@/components/ui/primitives';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { useDemo } from '@/features/demo/DemoStore';
import { useToast } from '@/app/toast';
import type { Member } from '@/lib/types';
import { fmtDate } from '@/lib/utils';

export default function MembersPage() {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const { groups, members, memberStats, addMember, removeMember } = useDemo();
  const { push } = useToast();

  // إضافة عضو
  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState({ name: '', groups: [] as string[], status: 'active', joinDate: '' });
  const [formError, setFormError] = useState<string | null>(null);

  // إزالة عضو (أرشفة)
  const [removeTarget, setRemoveTarget] = useState<Member | null>(null);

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

  function toggleGroup(id: string) {
    setForm((f) => ({
      ...f,
      groups: f.groups.includes(id) ? f.groups.filter((x) => x !== id) : [...f.groups, id],
    }));
  }

  function onAddMember() {
    try {
      if (!form.name.trim()) throw new Error('اسم العضو مطلوب');
      const name = addMember({
        displayName: form.name,
        groupIds: form.groups,
        status: form.status as 'active' | 'inactive',
        joinDate: form.joinDate || undefined,
      });
      push(`✅ أُضيف العضو "${name}"${form.groups.length ? ` إلى ${form.groups.length} من المجموعات` : ''}`, 'success');
      setAddOpen(false);
      setForm({ name: '', groups: [], status: 'active', joinDate: '' });
      setFormError(null);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'خطأ غير متوقع');
    }
  }

  function onRemoveMember() {
    if (!removeTarget) return;
    try {
      const name = removeMember(removeTarget.id);
      push(`تمت إزالة "${name}" — أُرشف مع الحفاظ على كل تاريخه في التقارير`, 'info');
    } catch (e) {
      push(e instanceof Error ? e.message : 'خطأ', 'error');
    }
  }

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
      header: 'إجراءات',
      align: 'end',
      render: (m) =>
        m.status === 'archived' ? (
          <span className="text-xs text-slate-300">مؤرشف</span>
        ) : (
          <div className="flex items-center justify-end gap-2">
            <Link to={`/members/${m.id}`} className="text-xs font-medium text-brand-600 hover:underline">
              الأداء التفصيلي
            </Link>
            <Button
              variant="ghost"
              className="!px-2 !py-1 text-xs !text-rose-600 hover:!bg-rose-50"
              onClick={() => setRemoveTarget(m)}
            >
              إزالة
            </Button>
          </div>
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Members"
        subtitle="أعضاء الـ Community وعضوياتهم وأداؤهم — الإضافة والإزالة متاحة للأدمن والمشرف"
        actions={
          <Button variant="primary" onClick={() => setAddOpen(true)}>+ إضافة عضو</Button>
        }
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

      {/* Modal: إضافة عضو */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="إضافة عضو جديد"
        footer={
          <>
            <Button variant="primary" onClick={onAddMember}>إضافة</Button>
            <Button variant="ghost" onClick={() => setAddOpen(false)}>إلغاء</Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">الاسم *</label>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="مثال: أحمد محمود" />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">
              المجموعات <span className="text-xs text-slate-400">(اختياري — يمكن تعديلها لاحقاً)</span>
            </label>
            <div className="space-y-1.5 rounded-lg border border-slate-200 p-3">
              {groups.filter((g) => g.status === 'active').map((g) => (
                <label key={g.id} className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-1.5 transition hover:bg-slate-50">
                  <span className="text-sm text-slate-700">{g.name}</span>
                  <input
                    type="checkbox"
                    checked={form.groups.includes(g.id)}
                    onChange={() => toggleGroup(g.id)}
                    className="h-4 w-4 accent-brand-600"
                  />
                </label>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">الحالة</label>
              <Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option value="active">Active — نشط</option>
                <option value="inactive">Inactive — موقوف مؤقتاً</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">تاريخ الانضمام (اختياري)</label>
              <Input type="date" value={form.joinDate} onChange={(e) => setForm({ ...form, joinDate: e.target.value })} />
            </div>
          </div>
          {formError && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{formError}</p>}
          <p className="text-xs text-slate-400">
            العضو الجديد يستقبل المهام الجديدة تلقائياً حسب مجموعاته — الحد الأدنى من البيانات فقط (بدون أرقام هواتف).
          </p>
        </div>
      </Modal>

      {/* تأكيد إزالة عضو */}
      <ConfirmDialog
        open={!!removeTarget}
        onClose={() => setRemoveTarget(null)}
        onConfirm={onRemoveMember}
        title="إزالة عضو"
        confirmLabel="نعم، إزالة (أرشفة)"
        danger
        message={`سيتم إزالة "${removeTarget?.displayName ?? ''}" من التخصيصات الجديدة مع الحفاظ على كل تاريخه في التقارير (أرشفة وليست حذفاً نهائياً — حسب سياسة النظام).`}
      />
    </>
  );
}
