import { useMemo, useState } from 'react';
import { Badge, Button, Input, PageHeader, Select, StatCard } from '@/components/ui/primitives';
import { Modal } from '@/components/ui/Modal';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { useDemo } from '@/features/demo/DemoStore';
import { useToast } from '@/app/toast';
import type { Member, ScoreEvent } from '@/lib/types';
import { fmtDate } from '@/lib/utils';

interface Row {
  id: string;
  member: Member;
  assigned: number;
  completed: number;
  bonusCount: number;
  bonusPoints: number;
  minusCount: number;
  minusPoints: number;
}

/** Portfolio Hub — سجل Bonus/Minus المستقل (مصدر الحقيقة: Neon member_score_events) */
export default function PortfolioHubPage() {
  const { members, groups, tasks, assignments, scoreEvents, addScoreEvent } = useDemo();
  const { push } = useToast();
  const [detailFor, setDetailFor] = useState<Member | null>(null);
  const [addForm, setAddForm] = useState<{ type: 'bonus' | 'minus' } | null>(null);
  const [points, setPoints] = useState('1');
  const [reason, setReason] = useState('');
  const [taskId, setTaskId] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const rows: Row[] = useMemo(() => {
    return members
      .filter((m) => m.status !== 'archived')
      .map((m) => {
        const list = assignments.filter((a) => a.memberId === m.id && a.status !== 'cancelled');
        const evs = scoreEvents.filter((e) => e.memberId === m.id);
        const bonus = evs.filter((e) => e.type === 'bonus');
        const minus = evs.filter((e) => e.type === 'minus');
        return {
          id: m.id,
          member: m,
          assigned: list.length,
          completed: list.filter((a) => a.status === 'completed').length,
          bonusCount: bonus.length,
          bonusPoints: bonus.reduce((s, e) => s + e.points, 0),
          minusCount: minus.length,
          minusPoints: minus.reduce((s, e) => s + e.points, 0),
        };
      })
      .sort((a, b) => b.bonusPoints - a.bonusPoints || b.completed - a.completed || a.member.displayName.localeCompare(b.member.displayName, 'ar'));
  }, [members, assignments, scoreEvents]);

  const totals = useMemo(
    () => ({
      members: rows.length,
      bonusPoints: rows.reduce((s, r) => s + r.bonusPoints, 0),
      minusPoints: rows.reduce((s, r) => s + r.minusPoints, 0),
      completed: rows.reduce((s, r) => s + r.completed, 0),
    }),
    [rows],
  );

  const memberEvents = (mid: string): ScoreEvent[] =>
    scoreEvents.filter((e) => e.memberId === mid).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

  function openAdd(type: 'bonus' | 'minus') {
    setPoints('1'); setReason(''); setTaskId(''); setFormError(null);
    setAddForm({ type });
  }

  async function onSaveEvent() {
    if (!addForm || !detailFor) return;
    try {
      const pts = parseInt(points, 10);
      if (!Number.isInteger(pts) || pts < 1) throw new Error('النقاط: عدد صحيح 1 على الأقل');
      if (addForm.type === 'minus' && !reason.trim()) throw new Error('السبب مطلوب للخصم (Minus)');
      await addScoreEvent({
        memberId: detailFor.id,
        type: addForm.type,
        points: pts,
        reason: reason.trim(),
        taskId: taskId || undefined,
      });
      push(addForm.type === 'bonus' ? `⭐ Bonus +${pts} لـ ${detailFor.displayName}` : `➖ Minus -${pts} لـ ${detailFor.displayName}`, 'success');
      setAddForm(null);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'خطأ');
    }
  }

  const memberTasks = (mid: string) =>
    assignments.filter((a) => a.memberId === mid && a.status !== 'cancelled');

  const cols: Column<Row>[] = [
    {
      key: 'member',
      header: 'العضو',
      render: (r) => (
        <div>
          <p className="font-medium text-slate-800">{r.member.displayName}</p>
          <div className="mt-0.5 flex flex-wrap gap-1">
            {r.member.groupIds.length === 0
              ? <span className="text-[11px] text-slate-400">بدون جروب</span>
              : r.member.groupIds.map((gid) => (
                  <Badge key={gid} tone="slate">{groups.find((g) => g.id === gid)?.name ?? '—'}</Badge>
                ))}
          </div>
        </div>
      ),
    },
    { key: 'assigned', header: 'المهام المطلوبة', align: 'center', render: (r) => r.assigned },
    { key: 'completed', header: 'المهام المكتملة', align: 'center', render: (r) => <b className="text-emerald-700">{r.completed}</b> },
    { key: 'bonusCount', header: 'Bonus Count', align: 'center', render: (r) => r.bonusCount > 0 ? <b className="text-brand-600">{r.bonusCount}</b> : <span className="text-slate-300">0</span> },
    { key: 'bonusPoints', header: 'Bonus Points', align: 'center', render: (r) => <span className="font-bold text-brand-600">+{r.bonusPoints}</span> },
    { key: 'minusCount', header: 'Minus Count', align: 'center', render: (r) => r.minusCount > 0 ? <b className="text-rose-600">{r.minusCount}</b> : <span className="text-slate-300">0</span> },
    { key: 'minusPoints', header: 'Minus Points', align: 'center', render: (r) => <span className="font-bold text-rose-600">-{r.minusPoints}</span> },
    {
      key: 'actions',
      header: '',
      align: 'end',
      render: (r) => (
        <Button variant="secondary" className="!px-3 !py-1 text-xs" onClick={() => { setDetailFor(r.member); setAddForm(null); }}>
          Details
        </Button>
      ),
    },
  ];

  const EventLine = ({ e }: { e: ScoreEvent }) => (
    <li className="rounded-xl border border-slate-100 bg-white p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`text-sm font-black ${e.type === 'bonus' ? 'text-emerald-600' : 'text-rose-600'}`}>
          {e.type === 'bonus' ? `+${e.points}` : `-${e.points}`}
        </span>
        <span className="text-sm font-medium text-slate-800">
          — Task: {e.taskTitle ?? <span className="text-slate-400">بدون مهمة (يدوي)</span>}
        </span>
      </div>
      <div className="mt-1 space-y-0.5 text-xs text-slate-500">
        <p>Group: <span className="font-medium text-slate-600">{e.groupName ?? '—'}</span></p>
        <p>Reason: <span className="font-medium text-slate-600">{e.reason ?? '—'}</span></p>
        <p>Date: <span className="font-medium text-slate-600">{fmtDate(e.createdAt)}</span></p>
        <p>Supervisor: <span className="font-medium text-slate-600">{e.supervisor}</span></p>
      </div>
    </li>
  );

  return (
    <>
      <PageHeader title="Portfolio Hub" />

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="الأعضاء" value={totals.members} tone="slate" />
        <StatCard label="⭐ Bonus Points" value={`+${totals.bonusPoints}`} tone="green" />
        <StatCard label="➖ Minus Points" value={`-${totals.minusPoints}`} tone="rose" />
        <StatCard label="مهام مكتملة" value={totals.completed} tone="brand" />
      </div>

      <DataTable columns={cols} rows={rows} keyOf={(r) => r.id} emptyTitle="لا أعضاء بعد" />

      {/* Details Modal */}
      <Modal
        open={!!detailFor}
        onClose={() => setDetailFor(null)}
        title={`📊 ${detailFor?.displayName ?? ''} — السجل`}
        wide
      >
        {detailFor && (() => {
          const evs = memberEvents(detailFor.id);
          const bonus = evs.filter((e) => e.type === 'bonus');
          const minus = evs.filter((e) => e.type === 'minus');
          return (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="green">Bonus: {bonus.length} مرة · +{bonus.reduce((s, e) => s + e.points, 0)}</Badge>
                <Badge tone="rose">Minus: {minus.length} مرة · -{minus.reduce((s, e) => s + e.points, 0)}</Badge>
                <div className="ms-auto flex gap-1">
                  <Button variant="secondary" className="!px-3 !py-1 text-xs !text-emerald-700" onClick={() => openAdd('bonus')}>+ Bonus</Button>
                  <Button variant="secondary" className="!px-3 !py-1 text-xs !text-rose-600" onClick={() => openAdd('minus')}>+ Minus</Button>
                </div>
              </div>

              {/* قسم Bonus */}
              <div>
                <h3 className="mb-2 text-sm font-bold text-emerald-700">⭐ قسم Bonus</h3>
                {bonus.length === 0
                  ? <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-400">لا أحداث Bonus بعد</p>
                  : <ul className="space-y-2">{bonus.map((e) => <EventLine key={e.id} e={e} />)}</ul>}
              </div>

              {/* قسم Minus */}
              <div>
                <h3 className="mb-2 text-sm font-bold text-rose-700">➖ قسم Minus</h3>
                {minus.length === 0
                  ? <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-400">لا أحداث Minus بعد</p>
                  : <ul className="space-y-2">{minus.map((e) => <EventLine key={e.id} e={e} />)}</ul>}
              </div>

              {/* نموذج إضافة */}
              {addForm && (
                <div className="rounded-xl border border-brand-200 bg-brand-50/50 p-4">
                  <p className="mb-3 text-sm font-bold text-brand-800">
                    {addForm.type === 'bonus' ? '⭐ إضافة Bonus' : '➖ إضافة Minus'} — {detailFor.displayName}
                  </p>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-600">النقاط</label>
                      <Input type="number" min="1" max="100" value={points} onChange={(e) => setPoints(e.target.value)} />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-medium text-slate-600">
                        المهمة المرتبطة (اختياري) {addForm.type === 'minus' && <span className="text-rose-500">— السبب إلزامي للخصم</span>}
                      </label>
                      <Select value={taskId} onChange={(e) => setTaskId(e.target.value)}>
                        <option value="">— بدون مهمة (يدوي) —</option>
                        {memberTasks(detailFor.id).map((a) => {
                          const t = tasks.find((x) => x.id === a.taskId);
                          return t ? <option key={a.id} value={t.id}>{t.title}</option> : null;
                        })}
                      </Select>
                    </div>
                    <div className="sm:col-span-3">
                      <label className="mb-1 block text-xs font-medium text-slate-600">السبب {addForm.type === 'minus' && <span className="text-rose-500">*</span>}</label>
                      <Input
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder={addForm.type === 'bonus' ? 'مثال: تم التسليم في الموعد وبجودة ممتازة' : 'مثال: تم التسليم بعد الموعد'}
                      />
                    </div>
                  </div>
                  {formError && <p className="mt-2 rounded-lg bg-rose-50 px-3 py-1.5 text-xs text-rose-700">{formError}</p>}
                  <div className="mt-3 flex gap-2">
                    <Button variant={addForm.type === 'bonus' ? 'primary' : 'danger'} className="!py-1.5 text-xs" onClick={onSaveEvent}>حفظ</Button>
                    <Button variant="ghost" className="!py-1.5 text-xs" onClick={() => setAddForm(null)}>إلغاء</Button>
                  </div>
                </div>
              )}
            </div>
          );
        })()}
      </Modal>
    </>
  );
}
