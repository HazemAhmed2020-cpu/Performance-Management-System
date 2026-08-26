import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, Card, Input, PageHeader, ProgressBar, Textarea } from '@/components/ui/primitives';
import { Modal } from '@/components/ui/Modal';
import { useDemo } from '@/features/demo/DemoStore';
import { useToast } from '@/app/toast';
import { pctText } from '@/lib/utils';

export default function GroupsPage() {
  const { groups, groupStatsList, addGroup } = useDemo();
  const { push } = useToast();
  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState({ name: '', description: '' });
  const [formError, setFormError] = useState<string | null>(null);
  const stats = groupStatsList();

  function onAddGroup() {
    try {
      const name = addGroup({ name: form.name, description: form.description });
      push(`✅ أُنشئت مجموعة "${name}" — جاهزة لإرسال المهام إليها`, 'success');
      setAddOpen(false);
      setForm({ name: '', description: '' });
      setFormError(null);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'خطأ غير متوقع');
    }
  }

  return (
    <>
      <PageHeader
        title="Groups"
        subtitle="المجموعات وأداؤها الإجمالي — الإضافة متاحة للأدمن والمشرف"
        actions={
          <Button variant="primary" onClick={() => setAddOpen(true)}>
            + مجموعة جديدة
          </Button>
        }
      />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {groups.filter((g) => g.status === 'active').map((g) => {
          const s = stats.find((x) => x.groupId === g.id)!;
          return (
            <Card key={g.id} className="flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-bold text-slate-800">{g.name}</h3>
                  <p className="mt-0.5 text-xs text-slate-500">{g.description}</p>
                </div>
                <Badge tone="green">Active</Badge>
              </div>

              <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 text-center">
                <div>
                  <p className="text-lg font-black text-slate-800">{s.activeMembers}</p>
                  <p className="text-[11px] text-slate-500">أعضاء نشطون</p>
                </div>
                <div>
                  <p className="text-lg font-black text-slate-800">{s.openTasks}</p>
                  <p className="text-[11px] text-slate-500">مهام مفتوحة</p>
                </div>
                <div>
                  <p className="text-lg font-black text-brand-600">{s.totalPoints}</p>
                  <p className="text-[11px] text-slate-500">نقاط الفترة</p>
                </div>
              </div>

              <div>
                <div className="mb-1 flex justify-between text-xs text-slate-500">
                  <span>نسبة الإنجاز</span>
                  <span className="font-bold text-emerald-700">{pctText(s.completionRate)}</span>
                </div>
                <ProgressBar value={s.completionRate ?? 0} tone="green" />
              </div>

              <Link
                to={`/groups/${g.id}`}
                className="mt-auto block rounded-lg bg-brand-50 py-2 text-center text-sm font-medium text-brand-700 transition hover:bg-brand-100"
              >
                التفاصيل ومصفوفة التقييم ←
              </Link>
            </Card>
          );
        })}
      </div>

      {/* Modal: إضافة مجموعة */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="إضافة مجموعة جديدة"
        footer={
          <>
            <Button variant="primary" onClick={onAddGroup}>إنشاء</Button>
            <Button variant="ghost" onClick={() => setAddOpen(false)}>إلغاء</Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">اسم المجموعة *</label>
            <Input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="مثال: Voice Over"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">الوصف (اختياري)</label>
            <Textarea
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="مثال: فريق التعليق الصوتي"
              className="min-h-16"
            />
          </div>
          {formError && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{formError}</p>}
          <p className="text-xs text-slate-400">
            المجموعة الجديدة تظهر فوراً ويمكن إرسال المهام إليها — وتضيف أعضاءها من صفحة Members.
            (قناة إشعار الواتساب الخاصة بها تُضبط عند ربط Evolution API)
          </p>
        </div>
      </Modal>
    </>
  );
}
