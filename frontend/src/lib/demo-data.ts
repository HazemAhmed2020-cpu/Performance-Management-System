/**
 * بيانات ووظائف الـ Demo — منطق الأعمال مطابق لقاعدة البيانات المُختبرة (db/):
 *  - D-01: Late = نقاط كاملة | Excused خارج مقام النسبة
 *  - Late مشتقة من التواريخ (BR-11) | cancelled خارج الإحصائيات
 *  - نافذة التقرير: completed → completion_date | غيره → finalized_at
 * الوظائف هنا Pure — الحالة الحية تُدار عبر features/demo/DemoStore
 */
import type {
  Group, GroupStats, Member, MemberStats, Task, TaskAssignment,
} from './types';
import { sameDay } from './utils';

const now = new Date();
export const at = (daysOffset: number, hour = 12): Date => {
  const d = new Date(now);
  d.setDate(d.getDate() + daysOffset);
  d.setHours(hour, 0, 0, 0);
  return d;
};

// ---------- البيانات الأولية ----------
/**
 * مجموعات Media Committee | 2026–27 — ثماني مجموعات.
 * 🔒 في الوضع الحقيقي الـ JID بييجي من `waTargetId` (العمود `groups.wa_target_id`)
 *    وبيتملأ من بوابة واتساب — مش من هنا. الديمو مايستخدمش waTargetId أصلًا.
 */
export const seedGroups: Group[] = [
  { id: 'g-general', name: 'Media Team — General', description: 'القناة العامة لفريق الميديا — إعلانات وتنسيق عام', channelType: 'whatsapp', channelConfig: {}, status: 'active' },
  { id: 'g-design', name: 'Design Team', description: 'فريق التصميم الجرافيكي والهوية البصرية', channelType: 'whatsapp', channelConfig: {}, status: 'active' },
  { id: 'g-photo', name: 'Photography', description: 'فريق التصوير والتغطية الفوتوغرافية', channelType: 'whatsapp', channelConfig: {}, status: 'active' },
  { id: 'g-media-mgmt', name: 'Media Management', description: 'إدارة منصات التواصل والنشر والتقويم', channelType: 'whatsapp', channelConfig: {}, status: 'active' },
  { id: 'g-video', name: 'Video & Motion', description: 'فريق المونتاج والموشن جرافيك', channelType: 'whatsapp', channelConfig: {}, status: 'active' },
  { id: 'g-oncamera', name: 'On-Camera Team', description: 'فريق الظهور أمام الكاميرا والتقديم', channelType: 'whatsapp', channelConfig: {}, status: 'active' },
  { id: 'g-creative', name: 'Creative & Ideas', description: 'فريق الأفكار الإبداعية وتطوير المحتوى', channelType: 'whatsapp', channelConfig: {}, status: 'active' },
  { id: 'g-content', name: 'Content Team', description: 'فريق صناعة المحتوى والكتابة', channelType: 'whatsapp', channelConfig: {}, status: 'active' },
];

export const seedMembers: Member[] = [
  { id: 'm-ahmed', displayName: 'أحمد', status: 'active', joinDate: '2026-02-10', groupIds: ['g-general', 'g-design', 'g-video'] },
  { id: 'm-mariam', displayName: 'مريم', status: 'active', joinDate: '2026-03-01', groupIds: ['g-design', 'g-creative'] },
  { id: 'm-omar', displayName: 'عمر', status: 'active', joinDate: '2026-03-15', groupIds: ['g-design'] },
  { id: 'm-sara', displayName: 'سارة', status: 'active', joinDate: '2026-04-02', groupIds: ['g-video', 'g-oncamera'] },
  { id: 'm-youssef', displayName: 'يوسف', status: 'active', joinDate: '2026-04-20', groupIds: ['g-photo'] },
  { id: 'm-hoda', displayName: 'هدى', status: 'active', joinDate: '2026-01-25', groupIds: ['g-general', 'g-photo'] },
  { id: 'm-karim', displayName: 'كريم', status: 'active', joinDate: '2026-05-11', groupIds: ['g-media-mgmt', 'g-content'] },
  { id: 'm-laila', displayName: 'ليلى', status: 'active', joinDate: '2026-05-30', groupIds: ['g-media-mgmt', 'g-content'] },
  { id: 'm-khaled', displayName: 'خالد', status: 'inactive', joinDate: '2026-02-18', groupIds: ['g-design'] },
];

export const seedTasks: Task[] = [
  { id: 't1', title: 'تصميم بوستر حملة رمضان', description: 'مطلوب 3 مقاسات للسوشيال ميديا', deadline: at(2, 23), points: 3, status: 'active', sentAt: at(-3), groupIds: ['g-design', 'g-video'] },
  { id: 't2', title: 'مونتاج ريل تعريفي', description: 'ريل 30 ثانية بالهوية الجديدة', deadline: at(-1, 23), points: 5, status: 'active', sentAt: at(-6), groupIds: ['g-video'] },
  { id: 't3', title: 'تصوير فعالية السبت', description: 'تغطية كاملة + صور منفصلة', deadline: at(5, 20), points: 3, status: 'active', sentAt: at(-1), groupIds: ['g-photo'] },
  { id: 't4', title: 'خطة محتوى الشهر', description: 'تقويم نشر متكامل', deadline: null, points: 1, status: 'active', sentAt: at(-2), groupIds: ['g-media-mgmt', 'g-general'] },
  { id: 't5', title: 'تصميم إطار موحد للمنشورات', deadline: at(-3, 23), points: 1, status: 'active', sentAt: at(-8), groupIds: ['g-design'] },
  { id: 't6', title: 'تصوير حلقة تقديمية للتعريف بالكوميونيتي', description: 'حلقة 3 دقائق — تقديم ومونتاج', deadline: at(7, 22), points: 5, status: 'active', sentAt: at(-1), groupIds: ['g-oncamera', 'g-video'] },
  { id: 't7', title: 'عصف ذهني لأفكار حملة الأسبوع', description: '١٠ أفكار قابلة للتنفيذ مع مبرر لكل فكرة', deadline: at(3, 23), points: 3, status: 'active', sentAt: at(-2), groupIds: ['g-creative', 'g-content'] },
];

const A = (
  id: string, taskId: string, memberId: string,
  status: TaskAssignment['status'], snapshot: number,
  completionDays: number | null, assignedGroups: string[],
  notes?: string,
): TaskAssignment => ({
  id, taskId, memberId, status,
  pointsSnapshot: snapshot,
  pointsEarned:
    status === 'completed' ? snapshot
    : status === 'not_completed' ? -snapshot
    : 0,
  assignedGroupIds: assignedGroups,
  completionDate: completionDays !== null ? at(completionDays) : null,
  finalizedAt: status === 'pending' || status === 'cancelled' ? null : at(completionDays ?? 0, 14),
  notes,
});

export const seedAssignments: TaskAssignment[] = [
  A('a1', 't1', 'm-ahmed', 'completed', 3, 0, ['g-design', 'g-video'], 'سلّم في الموعد'),
  A('a2', 't1', 'm-mariam', 'excused', 3, null, ['g-design'], 'عذر طبي'),
  A('a3', 't1', 'm-omar', 'not_completed', 3, -1, ['g-design'], 'لم يشارك في الـ Task'),
  A('a4', 't1', 'm-sara', 'pending', 3, null, ['g-video']),
  A('a5', 't2', 'm-ahmed', 'completed', 5, 0, ['g-video'], 'تأخر في التسليم'),
  A('a6', 't2', 'm-sara', 'not_completed', 5, 0, ['g-video'], 'لم يشارك في الـ Task'),
  A('a7', 't3', 'm-youssef', 'pending', 3, null, ['g-photo']),
  A('a8', 't3', 'm-hoda', 'completed', 3, -1, ['g-photo']),
  A('a9', 't4', 'm-karim', 'completed', 1, 0, ['g-media-mgmt']),
  A('a10', 't4', 'm-laila', 'pending', 1, null, ['g-media-mgmt']),
  A('a11', 't4', 'm-hoda', 'pending', 1, null, ['g-general']),
  A('a15', 't6', 'm-sara', 'pending', 5, null, ['g-oncamera']),
  A('a16', 't6', 'm-ahmed', 'pending', 5, null, ['g-video']),
  A('a17', 't7', 'm-mariam', 'completed', 3, 1, ['g-creative'], 'سلّمت الأفكار قبل الموعد'),
  A('a18', 't7', 'm-laila', 'pending', 3, null, ['g-content']),
  A('a12', 't5', 'm-ahmed', 'completed', 1, -4, ['g-design'], 'أنجز قبل الموعد'),
  A('a13', 't5', 'm-mariam', 'completed', 1, -2, ['g-design'], 'تأخر في التسليم'),
  A('a14', 't5', 'm-omar', 'not_completed', 1, -1, ['g-design'], 'لم يكن متاحاً'),
];

// ---------- منطق الأعمال (Pure) ----------
export function isAssignmentOnTime(
  a: Pick<TaskAssignment, 'status' | 'completionDate'>,
  task: Pick<Task, 'deadline'>,
): boolean {
  if (a.status !== 'completed') return false;
  if (!task.deadline || !a.completionDate) return true; // بلا deadline = On Time (BR-12)
  return a.completionDate.getTime() <= task.deadline.getTime() || sameDay(a.completionDate, task.deadline);
}

export function attributedAt(a: TaskAssignment): Date | null {
  if (a.status === 'completed') return a.completionDate;
  if (a.status === 'not_completed' || a.status === 'excused') return a.finalizedAt;
  return null;
}

const inWindow = (d: Date | null, from: Date, to: Date) => !!d && d >= from && d < to;

export function memberStatsOf(
  members: Member[],
  tasks: Task[],
  assignments: TaskAssignment[],
  from?: Date,
  to?: Date,
): MemberStats[] {
  const taskMap = new Map(tasks.map((t) => [t.id, t]));
  const rows = assignments.filter(
    (a) => a.status !== 'cancelled' && (!from || !to || inWindow(attributedAt(a), from, to)),
  );
  const stats: MemberStats[] = [];
  for (const m of members) {
    const list = rows.filter((a) => a.memberId === m.id);
    if (list.length === 0) continue;
    const completed = list.filter((a) => a.status === 'completed');
    const onTime = completed.filter((a) => isAssignmentOnTime(a, taskMap.get(a.taskId)!));
    const notCompleted = list.filter((a) => a.status === 'not_completed');
    const excused = list.filter((a) => a.status === 'excused');
    const denom = completed.length + notCompleted.length;
    stats.push({
      memberId: m.id,
      displayName: m.displayName,
      totalAssigned: list.length,
      completed: completed.length,
      onTime: onTime.length,
      late: completed.length - onTime.length,
      notCompleted: notCompleted.length,
      excused: excused.length,
      pending: assignments.filter((a) => a.memberId === m.id && a.status === 'pending').length,
      totalPoints: completed.reduce((s, a) => s + a.pointsEarned, 0),
      completionRate: denom > 0 ? completed.length / denom : null,
      onTimeRate: completed.length > 0 ? onTime.length / completed.length : null,
    });
  }
  return stats;
}

export function topContributorsOf(
  members: Member[],
  tasks: Task[],
  assignments: TaskAssignment[],
  limit = 5,
  from?: Date,
  to?: Date,
): MemberStats[] {
  return memberStatsOf(members, tasks, assignments, from, to)
    .sort((a, b) =>
      b.totalPoints - a.totalPoints ||
      b.completed - a.completed ||
      (b.onTimeRate ?? -1) - (a.onTimeRate ?? -1) ||
      a.displayName.localeCompare(b.displayName, 'ar'))
    .slice(0, limit);
}

export function groupStatsOf(
  groups: Group[],
  members: Member[],
  tasks: Task[],
  assignments: TaskAssignment[],
  from?: Date,
  to?: Date,
): GroupStats[] {
  const taskMap = new Map(tasks.map((t) => [t.id, t]));
  return groups
    .filter((g) => g.status === 'active')
    .map((g) => {
      const rows = assignments.filter(
        (a) => a.status !== 'cancelled'
          && a.assignedGroupIds.includes(g.id)
          && (!from || !to || inWindow(attributedAt(a), from, to)),
      );
      const completed = rows.filter((a) => a.status === 'completed');
      const onTime = completed.filter((a) => isAssignmentOnTime(a, taskMap.get(a.taskId)!));
      const notCompleted = rows.filter((a) => a.status === 'not_completed');
      const denom = completed.length + notCompleted.length;
      const activeMembers = members.filter(
        (m) => m.status === 'active' && m.groupIds.includes(g.id),
      ).length;
      const totalPoints = completed.reduce((s, a) => s + a.pointsEarned, 0);
      return {
        groupId: g.id,
        groupName: g.name,
        finalized: rows.length,
        completed: completed.length,
        onTime: onTime.length,
        late: completed.length - onTime.length,
        notCompleted: notCompleted.length,
        excused: rows.filter((a) => a.status === 'excused').length,
        totalPoints,
        completionRate: denom > 0 ? completed.length / denom : null,
        activeMembers,
        avgPointsPerMember: activeMembers > 0 ? Math.round((totalPoints / activeMembers) * 100) / 100 : null,
        openTasks: tasks.filter((t) => t.status === 'active' && t.groupIds.includes(g.id)).length,
      };
    });
}

export function monthWindow(mode: 'this' | 'last'): { from: Date; to: Date } {
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), 1);
  const to = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  if (mode === 'last') {
    from.setMonth(from.getMonth() - 1);
    to.setMonth(to.getMonth() - 1);
  }
  return { from, to };
}

export function weekWindow(mode: 'this' | 'last'): { from: Date; to: Date } {
  const day = now.getDay();
  const daysSinceSaturday = (day + 1) % 7;
  const saturday = new Date(now);
  saturday.setDate(now.getDate() - daysSinceSaturday);
  saturday.setHours(0, 0, 0, 0);
  const from = new Date(saturday);
  const to = new Date(saturday);
  to.setDate(from.getDate() + 7);
  if (mode === 'last') {
    from.setDate(from.getDate() - 7);
    to.setDate(to.getDate() - 7);
  }
  return { from, to };
}
