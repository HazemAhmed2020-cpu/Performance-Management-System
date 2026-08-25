import { Link } from 'react-router-dom';
import { Badge, Button, Card, PageHeader, ProgressBar } from '@/components/ui/primitives';
import { useDemo } from '@/features/demo/DemoStore';
import { pctText } from '@/lib/utils';

export default function GroupsPage() {
  const { groups, groupStatsList } = useDemo();
  const stats = groupStatsList();

  return (
    <>
      <PageHeader
        title="Groups"
        subtitle="المجموعات وأداؤها الإجمالي"
        actions={
          <Button variant="primary" disabled title="متاح للـ Admin — يُفعّل بالربط الحقيقي">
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
    </>
  );
}
