import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, Card, Input, PageHeader, StatCard } from '@/components/ui/primitives';
import { Modal } from '@/components/ui/Modal';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { useDemo } from '@/features/demo/DemoStore';
import { useAuth } from '@/features/auth/AuthContext';
import { useToast } from '@/app/toast';
import type { Member } from '@/lib/types';
import { fmtDateTime } from '@/lib/utils';

interface Row {
  id: string;
  member: Member;
  assigned: number;
  completed: number;
  pending: number;
  bonus: number;        // مجموع الإيجابي (مهام + بونص يدوي)
  deductCount: number;  // "خد -1 كام مرة"
  deductTotal: number;  // إجمالي المخصوم (سالب)
  net: number;          // الصافي
}

/** Portfolio Hub — مركز إدارة الأعضاء: مين شغال، التقييم، البونص والخصم */
export default function PortfolioHubPage() {
  const { members, groups, tasks, assignments, adjustments, addAdjustment } = useDemo();
  const { user } = useAuth();
  const { push } = useToast();
  const [adjustFor, setAdjustFor] = useState<{ member: Member; sign: 1 | -1 } | null>(null);
  const [detailFor, setDetailFor] = useState<Member | null>(null);
  const [amount, setAmount] = useState('1');
  const [reason, setReason] = useState('');

  const rows: Row[] = useMemo(() => {
    return members
      .filter((m) => m.status !== 'archived')
      .map((m) => {
        const list = assignments.filter((a) => a.memberId === m.id && a.status !== 'cancelled');
        const completed = list.filter((a) => a.status === 'completed');
        const notCompleted = list.filter((a) => a.status === 'not_completed');
        const pending = list.filter((a) => a.status === 'pending');
        const mine = adjustments.filter((x) => x.memberId === m.id);
        const bonusManual = mine.filter((x) => x.delta > 0).reduce((s, x) => s + x.delta, 0);
        const deductManualEvents = mine.filter((x) => x.delta < 0);
        const deductManual = deductManualEvents.reduce((s, x) => s + x.delta, 0);
        const bonus = completed.reduce((s, a) => s + a.pointsEarned, 0) + bonusManual;
        const deductCount = notCompleted.length + deductManualEvents.length;
        const deductTotal =
          notCompleted.reduce((s, a) => s + a.pointsEarned, 0) + deductManual;
        return {
          id: m.id,
          member: m,
          assigned: list.length,
          completed: completed.length,
          pending: pending.length,
          bonus,
          deductCount,
          deductTotal,
          net: bonus + deductTotal,
        };
      })
      .sort((a, b) => b.net - a.net || b.completed - a.completed || a.member.displayName.localeCompare(b.member.displayName, 'ar'));
  }, [members, assignments, adjustments]);

  const totals = useMemo(
    () => ({
      members: rows.length,
      bonus: rows.reduce((s, r) => s + r.bonus, 0),
      deductCount: rows.reduce((s, r) => s + r.deductCount, 0),
      net: rows.reduce((s, r) => s + r.net, 0),
    }),
    [rows],
  );

  async function onAdjust() {
    if (!adjustFor) return;
    const n = Math.abs(parseInt(amount, 10) || 1);
    const delta = adjustFor.sign * n;
    await addAdjustment(adjustFor.member.id, delta, reason);
    push(
      `${delta > 0 ? '⭐ بونص' : '➖ خصم'} ${Math.abs(delta)} ${delta > 0 ? 'لـ' : 'من'} ${adjustFor.member.displayName}${reason.trim() ? ` — ${reason.trim()}` : ''}`,
      delta > 0 ? 'success' : 'info',
    );
    setAdjustFor(null);
    setAmount('1');
    setReason('');
  }

  const cols: Column<Row>[] = [
    {
      key: 'member',
      header: 'العضو',
      render: (r) => (
        <div className="flex items-center gap-3">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-slate-100 text-sm font-bold text-slate-600">
            {r.member.displayName.charAt(0)}
          </span>
          <div>
            <p className="font-medium text-slate-800">{r.member.displayName}</p>
            <div className="mt-0.5 flex flex-wrap gap-1">
              {r.member.groupIds.length === 0
                ? <span className="text-[11px] text-slate-400">بدون جروب</span>
                : r.member.groupIds.map((gid) => (
                    <Badge key={gid} tone="slate">{groups.find((g) => g.id === gid)?.name ?? '—'}</Badge>
                  ))}
            </div>
            {r.member.status === 'inactive'
              ? <Badge tone="amber">موقوف</Badge>
              : r.pending > 0
                ? <span className="text-[11px] text-amber-600">عنده {r.pending} مهمة معلقة</span>
                : <span className="text-[11px] text-emerald-600">شغال — لا معلقات</span>}
          </div>
        </div>
      ),
    },
    { key: 'assigned', header: 'مستهدف', align: 'center', render: (r) => r.assigned },
    { key: 'completed', header: 'مكتملة', align: 'center', render: (r) => <b className="text-emerald-700">{r.completed}</b> },
    { key: 'bonus', header: '⭐ بونص', align: 'center', render: (r) => <span className="font-bold text-brand-600">+{r.bonus}</span> },
    {
      key: 'deduct',
      header: '➖ خد -1',
      align: 'center',
      render: (r) =>
        r.deductCount > 0 ? (
          <span className="font-bold text-rose-600">{r.deductCount} مرة ({r.deductTotal})</span>
        ) : (
          <span className="text-slate-300">—</span>
        ),
    },
    {
      key: 'net',
      header: 'الصافي',
      align: 'center',
      render: (r) => (
        <span className={`inline-block min-w-14 rounded-lg px-2 py-1 text-sm font-black ${r.net >= 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>
          {r.net >= 0 ? `+${r.net}` : r.net}
        </span>
      ),
    },
    {
      key: 'summary',
      header: 'الخلاصة',
      render: (r) => (
        <span className="text-xs text-slate-500">
          واخد <b className="text-brand-600">{r.bonus}</b> بونص · خد خصم <b className="text-rose-600">{r.deductCount}</b> مرة
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'إجراءات',
      align: 'end',
      render: (r) => (
        <div className="flex items-center justify-end gap-1">
          <Button variant="ghost" className="!px-2 !py-1 text-xs !text-emerald-700 hover:!bg-emerald-50" onClick={() => { setAmount('1'); setReason(''); setAdjustFor({ member: r.member, sign: 1 }); }}>
            + بونص
          </Button>
          <Button variant="ghost" className="!px-2 !py-1 text-xs !text-rose-600 hover:!bg-rose-50" onClick={() => { setAmount('1'); setReason(''); setAdjustFor({ member: r.member, sign: -1 }); }}>
            − خصم
          </Button>
          <Button variant="ghost" className="!px-2 !py-1 text-xs" onClick={() => setDetailFor(r.member)}>
            📊 التفصيل
          </Button>
          <Link to={`/members/${r.member.id}`} className="text-xs font-medium text-brand-600 hover:underline">
            التقييم ←
          </Link>
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader title="Portfolio Hub" />

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="الأعضاء" value={totals.members} tone="slate" hint="كل الأعضاء غير المؤرشفين" />
        <StatCard label="إجمالي البونص" value={`+${totals.bonus}`} tone="green" hint="مهام مكتملة + بونص يدوي" />
        <StatCard label="مرات الخصم" value={totals.deductCount} tone="rose" hint="مهام غير منفذة + خصم يدوي" />
        <StatCard label="صافي المجتمع" value={totals.net >= 0 ? `+${totals.net}` : totals.net} tone="brand" hint="البونص − الخصومات" />
      </div>

      <DataTable columns={cols} rows={rows} keyOf={(r) => r.id} emptyTitle="لا أعضاء بعد" />

      {adjustments.length > 0 && (
        <Card className="mt-6">
          <h2 className="mb-3 font-bold text-slate-800">🕘 آخر التعديلات اليدوية</h2>
          <ul className="divide-y divide-slate-100 text-sm">
            {adjustments.slice(0, 8).map((a) => {
              const m = members.find((x) => x.id === a.memberId);
              return (
                <li key={a.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="font-medium text-slate-700">{m?.displayName ?? '—'}</span>
                  <Badge tone={a.delta > 0 ? 'green' : 'rose'}>
                    {a.delta > 0 ? `+${a.delta} بونص` : a.delta}
                  </Badge>
                  {a.reason && <span className="text-xs text-slate-500">{a.reason}</span>}
                  <span className="ms-auto text-xs text-slate-400">{a.by} · {fmtDateTime(a.at)}</span>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {/* Modal التفصيل: بونص/خصم كل مهمة */}
      <Modal
        open={!!detailFor}
        onClose={() => setDetailFor(null)}
        title={`📊 ${detailFor?.displayName ?? ''} — تفصيل البونص والخصم`}
        wide
      >
        {detailFor && (() => {
          const list = assignments
            .filter((a) => a.memberId === detailFor.id && a.status !== 'cancelled')
            .map((a) => ({ a, t: tasks.find((x) => x.id === a.taskId) }))
            .filter((x) => x.t);
          const manual = adjustments.filter((x) => x.memberId === detailFor.id);
          return (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-1 text-xs">
                {detailFor.groupIds.length === 0 && <span className="text-slate-400">بدون جروب</span>}
                {detailFor.groupIds.map((gid) => (
                  <Badge key={gid} tone="brand">{groups.find((g) => g.id === gid)?.name ?? '—'}</Badge>
                ))}
              </div>
              <ul className="divide-y divide-slate-100">
                {list.map(({ a, t }) => (
                  <li key={a.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                    <span className="min-w-40 flex-1 truncate font-medium text-slate-800">{t!.title}</span>
                    <span className="flex flex-wrap gap-1">
                      {a.assignedGroupIds.map((gid) => (
                        <Badge key={gid} tone="slate">{groups.find((g) => g.id === gid)?.name ?? ''}</Badge>
                      ))}
                    </span>
                    {a.pointsEarned > 0 && <Badge tone="green">+{a.pointsEarned}</Badge>}
                    {a.pointsEarned < 0 && <Badge tone="rose">{a.pointsEarned}</Badge>}
                    {(a.pointsEarned === 0) && <Badge tone="slate">{a.status === 'pending' ? 'Pending' : a.status === 'excused' ? 'Excused' : '0'}</Badge>}
                  </li>
                ))}
                {manual.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                    <span className="min-w-40 flex-1 font-medium text-slate-600">
                      {m.reason || (m.delta > 0 ? 'بونص يدوي' : 'خصم يدوي')}
                    </span>
                    <Badge tone={m.delta > 0 ? 'green' : 'rose'}>{m.delta > 0 ? `+${m.delta}` : m.delta}</Badge>
                    <span className="text-[11px] text-slate-400">{m.by}</span>
                  </li>
                ))}
                {list.length === 0 && manual.length === 0 && (
                  <li className="py-4 text-center text-sm text-slate-400">لا مهام ولا تعديلات بعد</li>
                )}
              </ul>
            </div>
          );
        })()}
      </Modal>

      {/* Modal بونص/خصم */}
      <Modal
        open={!!adjustFor}
        onClose={() => setAdjustFor(null)}
        title={adjustFor?.sign === 1 ? `⭐ إضافة بونص — ${adjustFor?.member.displayName ?? ''}` : `➖ خصم — ${adjustFor?.member.displayName ?? ''}`}
        footer={
          <>
            <Button variant={adjustFor?.sign === 1 ? 'primary' : 'danger'} onClick={onAdjust}>
              {adjustFor?.sign === 1 ? 'إضافة البونص' : 'تطبيق الخصم'}
            </Button>
            <Button variant="ghost" onClick={() => setAdjustFor(null)}>إلغاء</Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">القيمة</label>
            <Input type="number" min="1" max="50" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">السبب (اختياري)</label>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="مثال: أداء متميز / تأخر متكرر" />
          </div>
          <p className="text-xs text-slate-400">
            التعديل بيتسجل باسمك ({user?.fullName ?? '—'}) وبالوقت — ويظهر فوراً في الصافي.
          </p>
        </div>
      </Modal>
    </>
  );
}
