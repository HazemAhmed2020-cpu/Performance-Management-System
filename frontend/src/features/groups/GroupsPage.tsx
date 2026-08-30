import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, Card, Input, PageHeader, ProgressBar, Textarea } from '@/components/ui/primitives';
import { Modal } from '@/components/ui/Modal';
import { useDemo } from '@/features/demo/DemoStore';
import { useAuth } from '@/features/auth/AuthContext';
import { useToast } from '@/app/toast';
import type { Group } from '@/lib/types';
import { pctText } from '@/lib/utils';

export default function GroupsPage() {
  const { groups, groupStatsList, addGroup, updateGroupTarget } = useDemo();
  const { push } = useToast();
  const { user } = useAuth();
  // إدارة ربط الواتساب (Target IDs) للأدمن فقط — المشرفون يرسلون عبر ربط الأدمن دون رؤيته
  const isAdmin = user?.role === 'admin';
  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState({ name: '', description: '' });
  const [formError, setFormError] = useState<string | null>(null);
  const stats = groupStatsList();

  // WhatsApp Target ID
  const [targetFor, setTargetFor] = useState<Group | null>(null);
  const [targetValue, setTargetValue] = useState('');

  function openTarget(g: Group) {
    setTargetFor(g);
    setTargetValue(g.waTargetId ?? '');
  }

  async function onSaveTarget() {
    if (!targetFor) return;
    await updateGroupTarget(targetFor.id, targetValue);
    push(targetValue.trim() ? `✅ حُدّث Target لمجموعة "${targetFor.name}"` : 'اتشال الـ Target من المجموعة', 'success');
    setTargetFor(null);
  }

  async function onAddGroup() {
    try {
      const name = await addGroup({ name: form.name, description: form.description });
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
        title="Groups"        actions={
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
                  {s.activeMembers > 0
                    ? <p className="text-lg font-black text-slate-800">{s.activeMembers}</p>
                    : <p className="text-[11px] font-medium leading-5 text-slate-400">لا يوجد أعضاء حاليًا</p>}
                  <p className="text-[11px] text-slate-500">أعضاء نشطون</p>
                </div>
                <div>
                  {s.openTasks > 0
                    ? <p className="text-lg font-black text-slate-800">{s.openTasks}</p>
                    : <p className="text-[11px] font-medium leading-5 text-slate-400">لا توجد مهام حاليًا</p>}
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
                  {s.completionRate === null
                    ? <span className="font-medium text-slate-400">لا توجد مهام محسومة بعد</span>
                    : <span className="font-bold text-emerald-700">{pctText(s.completionRate)}</span>}
                </div>
                {s.completionRate !== null && <ProgressBar value={s.completionRate} tone="green" />}
              </div>

              {isAdmin && (
                <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs">
                  <span className="text-slate-500">🎯 WhatsApp Target</span>
                  {g.waTargetId ? (
                    <span dir="ltr" className="font-mono text-slate-600">{g.waTargetId}</span>
                  ) : (
                    <button onClick={() => openTarget(g)} className="font-medium text-orange-600 hover:underline">
                      غير محدد ⚙️ اضبطه
                    </button>
                  )}
                </div>
              )}
              {isAdmin && g.waTargetId && (
                <button
                  onClick={() => openTarget(g)}
                  className="text-start text-[11px] text-slate-400 hover:text-brand-600 hover:underline"
                >
                  تعديل الـ Target
                </button>
              )}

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

      {/* Modal: WhatsApp Target ID */}
      <Modal
        open={!!targetFor}
        onClose={() => setTargetFor(null)}
        title={`WhatsApp Target ID — ${targetFor?.name ?? ''}`}
        footer={
          <>
            <Button variant="primary" onClick={onSaveTarget}>حفظ</Button>
            <Button variant="ghost" onClick={() => setTargetFor(null)}>إلغاء</Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">Target ID (Group JID)</label>
            <Input
              dir="ltr"
              value={targetValue}
              onChange={(e) => setTargetValue(e.target.value)}
              placeholder="1203630xxxxxxx@g.us"
            />
          </div>
          <p className="text-xs leading-relaxed text-slate-400">
            ده معرف جروب الواتساب اللي هيستلم الإشعارات (من Evolution API أو مزودك).
            من غيره المجموعة مش هتستقبل رسائل حقيقية حتى لو الـ Webhook مضبوط.
          </p>
        </div>
      </Modal>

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
