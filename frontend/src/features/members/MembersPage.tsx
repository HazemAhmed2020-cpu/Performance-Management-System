import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, Input, PageHeader, Select } from '@/components/ui/primitives';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { useDemo } from '@/features/demo/DemoStore';
import { useAuth } from '@/features/auth/AuthContext';
import { useToast } from '@/app/toast';
import type { Member } from '@/lib/types';
import { fmtDate } from '@/lib/utils';

export default function MembersPage() {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const { groups, members, memberStats, addMember, removeMember } = useDemo();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const { push } = useToast();

  // إضافة عضو
  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState({ name: '', groups: [] as string[], status: 'active', joinDate: '', key: '' });
  const [formError, setFormError] = useState<string | null>(null);
  const [addBusy, setAddBusy] = useState(false);        // يمنع الإرسال المزدوج (دابل-كليك)
  const [dupConfirm, setDupConfirm] = useState(false);  // تأكيد إضافة شخص بنفس اسم عضو موجود

  // مفتاح جديد لكل فتح للنافذة — يتعاد استخدامه مع الدابل-كليك/retry فيُمنع التكرار
  const newKey = () =>
    (typeof crypto !== 'undefined' && 'randomUUID' in crypto)
      ? crypto.randomUUID()
      : `m-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  function openAdd() {
    setForm({ name: '', groups: [], status: 'active', joinDate: '', key: newKey() });
    setFormError(null);
    setAddOpen(true);
  }

  // إزالة عضو (أرشفة)
  const [removeTarget, setRemoveTarget] = useState<Member | null>(null);

  // استيراد جماعي من ملف/قائمة
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importBusy, setImportBusy] = useState(false);
  const [importReport, setImportReport] = useState<{ added: number; skipped: string[]; unknown: string[] } | null>(null);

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

  async function onImport() {
    const lines = importText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return;
    setImportBusy(true);
    const skipped: string[] = [];
    const unknown = new Set<string>();
    let added = 0;
    for (const line of lines) {
      const parts = line.split(',');
      const name = (parts[0] || '').trim();
      if (!name) continue;
      if (members.some((m) => m.displayName.trim().toLowerCase() === name.toLowerCase())) { skipped.push(name); continue; }
      const groupIds: string[] = [];
      for (const gn of parts.slice(1).join(',').split('+')) {
        const t = gn.trim();
        if (!t) continue;
        const g = groups.find((x) => x.name.trim() === t) || groups.find((x) => x.name.trim().toLowerCase() === t.toLowerCase());
        if (g) groupIds.push(g.id);
        else unknown.add(t);
      }
      try { await addMember({ displayName: name, groupIds, idempotencyKey: newKey() }); added++; } catch { skipped.push(name); }
    }
    setImportReport({ added, skipped, unknown: [...unknown] });
    setImportBusy(false);
    push(`✅ الاستيراد خلص: ${added} عضو جديد`, 'success');
  }

  async function onAddMember(force = false) {
    if (addBusy) return;                                 // الحارس الأساسي ضد الدابل-كليك
    const name = form.name.trim();
    if (!name) { setFormError('اسم العضو مطلوب'); return; }
    // تنبيه ودّي لو في عضو نشط بنفس الاسم — مسموح نكمّل عن قصد بعد التأكيد
    if (!force) {
      const clash = members.some(
        (m) => m.status !== 'archived' && m.displayName.trim().toLowerCase() === name.toLowerCase(),
      );
      if (clash) { setDupConfirm(true); return; }
    }
    setDupConfirm(false);
    setAddBusy(true);
    try {
      const added = await addMember({
        displayName: name,
        groupIds: form.groups,
        status: form.status as 'active' | 'inactive',
        joinDate: form.joinDate || undefined,
        idempotencyKey: form.key,                        // ← يمنع التكرار سيرفر-سايد
      });
      push(`✅ أُضيف العضو "${added}"${form.groups.length ? ` إلى ${form.groups.length} من المجموعات` : ''}`, 'success');
      setAddOpen(false);
      setForm({ name: '', groups: [], status: 'active', joinDate: '', key: '' });
      setFormError(null);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'خطأ غير متوقع');
    } finally {
      setAddBusy(false);
    }
  }

  async function onRemoveMember() {
    if (!removeTarget) return;
    try {
      const name = await removeMember(removeTarget.id);
      push(`تمت إزالة "${name}" نهائياً مع كل سجلاته`, 'info');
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
      render: (m) => (
        <div className="flex items-center justify-end gap-2">
          <Link to={`/members/${m.id}`} className="text-xs font-medium text-brand-600 hover:underline">
            الأداء التفصيلي
          </Link>
          {isAdmin && (
            <Button
              variant="ghost"
              className="!px-2 !py-1 text-xs !text-rose-600 hover:!bg-rose-50"
              onClick={() => setRemoveTarget(m)}
            >
              إزالة
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Members"        actions={
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => { setImportOpen(true); setImportReport(null); }}>
              📥 استيراد من ملف/قائمة
            </Button>
            <Button variant="primary" onClick={openAdd}>+ إضافة عضو</Button>
          </div>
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

      {/* Modal: استيراد جماعي */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="استيراد أعضاء بالجملة"
        footer={
          <>
            <Button variant="primary" disabled={importBusy} onClick={onImport}>{importBusy ? 'جارٍ الاستيراد…' : 'استيراد'}</Button>
            <Button variant="ghost" onClick={() => setImportOpen(false)}>إغلاق</Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="rounded-lg bg-sky-50 px-3 py-2 text-xs leading-relaxed text-sky-800">
            📄 <b>منين أجيب ملف الأعضاء؟</b> واتساب مبيصدّرش قائمة أعضاء الجروب — المصدر العملي هو
            سبريدشيت المشرفين (Excel أو Google Sheets): عمود أول الأسماء، وعمود اختياري تاني اسم المجموعة
            (أكتر من مجموعة بعلامة +). احفظه CSV أو انسخ العمود والصقه هنا مباشرة.
          </p>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">ارفع ملف CSV / TXT</label>
            <input
              type="file"
              accept=".csv,.txt,text/csv,text/plain"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const r = new FileReader();
                r.onload = () => setImportText(String(r.result || ''));
                r.readAsText(f);
              }}
              className="block w-full text-sm file:ml-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-sm file:font-medium"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">أو الصق القائمة (عضو في كل سطر)</label>
            <textarea
              dir="rtl"
              rows={8}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              className="w-full rounded-lg border border-slate-300 p-2 font-mono text-sm"
              placeholder={'أحمد محمود\nسارة علي, Design Team\nعمر خالد, Video & Motion+Photography'}
            />
          </div>
          <p className="text-xs text-slate-500">
            الصيغة: <code>الاسم</code> أو <code>الاسم, المجموعة</code> أو <code>الاسم, مجموعة1+مجموعة2</code> — الأسماء المكررة بتتخطى تلقائيًا.
          </p>
          {importReport && (
            <div className="space-y-1 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
              <p>✅ اتضاف: <b>{importReport.added}</b></p>
              {importReport.skipped.length > 0 && (
                <p>⏭ اتخطى (مكرر أو فشل): <b>{importReport.skipped.length}</b> — {importReport.skipped.slice(0, 8).join('، ')}{importReport.skipped.length > 8 ? '…' : ''}</p>
              )}
              {importReport.unknown.length > 0 && (
                <p>⚠️ أسماء مجموعات مش موجودة (مات ASSIGNـتش): {importReport.unknown.join('، ')}</p>
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* Modal: إضافة عضو */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="إضافة عضو جديد"
        footer={
          <>
            <Button variant="primary" disabled={addBusy} onClick={() => onAddMember()}>
              {addBusy ? 'جارٍ الإضافة…' : 'إضافة'}
            </Button>
            <Button variant="ghost" disabled={addBusy} onClick={() => setAddOpen(false)}>إلغاء</Button>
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

      {/* تأكيد إضافة شخص بنفس اسم عضو موجود (مسموح عن قصد) */}
      <ConfirmDialog
        open={dupConfirm}
        onClose={() => setDupConfirm(false)}
        onConfirm={() => onAddMember(true)}
        title="اسم مكرر"
        confirmLabel="نعم، أضفه كشخص جديد"
        message={`فيه عضو بالاسم "${form.name.trim()}" موجود بالفعل. لو ده شخص تاني بنفس الاسم اضغط تأكيد — الإضافة المكررة بالغلط (دابل-كليك) بتتمنع تلقائيًا.`}
      />

      {/* تأكيد إزالة عضو */}
      <ConfirmDialog
        open={!!removeTarget}
        onClose={() => setRemoveTarget(null)}
        onConfirm={onRemoveMember}
        title="إزالة عضو نهائياً"
        confirmLabel="نعم، إزالة نهائية"
        danger
        message={`سيتم حذف "${removeTarget?.displayName ?? ''}" نهائياً مع كل سجلاته في المهام ونقاطه من الديمو. لا يمكن التراجع.`}
      />
    </>
  );
}
