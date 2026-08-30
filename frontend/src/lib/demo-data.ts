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
export const seedGroups: Group[] = [
  { id: 'g-design', name: 'Graphic Design', description: 'فريق التصميم الجرافيكي', channelType: 'whatsapp', channelConfig: {}, status: 'active' },
  { id: 'g-video', name: 'Video Editing', description: 'فريق المونتاج والموشن', channelType: 'whatsapp', channelConfig: {}, status: 'active' },
  { id: 'g-social', name: 'Social Media Management and Content creation', description: 'إدارة منصات التواصل وصناعة المحتوى', channelType: 'whatsapp', channelConfig: {}, status: 'active' },
  { id: 'g-photo', name: 'Media Coverage and Photography', description: 'التغطية الإعلامية والتصوير', channelType: 'whatsapp', channelConfig: {}, status: 'active' },
  { id: 'g-core', name: 'Media Core Team', description: 'القيادة والتنسيق الإعلامي', channelType: 'whatsapp', channelConfig: {}, status: 'active' },
];

export const seedMembers: Member[] = [
  { id: 'm-ahmed', displayName: 'أحمد', status: 'active', joinDate: '2026-02-10', groupIds: ['g-design', 'g-video'] },
  { id: 'm-mariam', displayName: 'مريم', status: 'active', joinDate: '2026-03-01', groupIds: ['g-design'] },
  { id: 'm-omar', displayName: 'عمر', status: 'active', joinDate: '2026-03-15', groupIds: ['g-design'] },
  { id: 'm-sara', displayName: 'سارة', status: 'active', joinDate: '2026-04-02', groupIds: ['g-video'] },
  { id: 'm-youssef', displayName: 'يوسف', status: 'active', joinDate: '2026-04-20', groupIds: ['g-photo'] },
  { id: 'm-hoda', displayName: 'هدى', status: 'active', joinDate: '2026-01-25', groupIds: ['g-photo', 'g-core'] },
  { id: 'm-karim', displayName: 'كريم', status: 'active', joinDate: '2026-05-11', groupIds: ['g-social'] },
  { id: 'm-laila', displayName: 'ليلى', status: 'active', joinDate: '2026-05-30', groupIds: ['g-social'] },
  { id: 'm-khaled', displayName: 'خالد', status: 'inactive', joinDate: '2026-02-18', groupIds: ['g-design'] },
];

export const seedTasks: Task[] = [
  { id: 't1', title: 'تصميم بوستر حملة رمضان', description: 'مطلوب 3 مقاسات للسوشيال ميديا', deadline: at(2, 23), points: 3, status: 'active', sentAt: at(-3), groupIds: ['g-design', 'g-video'] },
  { id: 't2', title: 'مونتاج ريل تعريفي', description: 'ريل 30 ثانية بالهوية الجديدة', deadline: at(-1, 23), points: 5, status: 'active', sentAt: at(-6), groupIds: ['g-video'] },
  { id: 't3', title: 'تصوير فعالية السبت', description: 'تغطية كاملة + صور منفصلة', deadline: at(5, 20), points: 3, status: 'active', sentAt: at(-1), groupIds: ['g-photo'] },
  { id: 't4', title: 'خطة محتوى الشهر', description: 'تقويم نشر متكامل', deadline: null, points: 1, status: 'active', sentAt: at(-2), groupIds: ['g-social', 'g-core'] },
  { id: 't5', title: 'تصميم إطار موحد للمنشورات', deadline: at(-3, 23), points: 1, status: 'active', sentAt: at(-8), groupIds: ['g-design'] },
  { id: 't6', title: 'شعار النسخة السابقة (ملغاة)', deadline: null, points: 2, status: 'cancelled', sentAt: at(-15), groupIds: ['g-design'] },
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
  A('a9', 't4', 'm-karim', 'completed', 1, 0, ['g-social']),
  A('a10', 't4', 'm-laila', 'pending', 1, null, ['g-social']),
  A('a11', 't4', 'm-hoda', 'pending', 1, null, ['g-core']),
  A('a12', 't5', 'm-ahmed', 'completed', 1, -4, ['g-design'], 'أنجز قبل الموعد'),
  A('a13', 't5', 'm-mariam', 'completed', 1, -2, ['g-design'], 'تأخر في التسليم'),
  A('a14', 't5', 'm-omar', 'not_completed', 1, -1, ['g-design'], 'لم يكن متاحاً'),
  A('a15', 't6', 'm-ahmed', 'completed', 2, -13, ['g-design']),
  A('a16', 't6', 'm-mariam', 'cancelled', 2, null, ['g-design']),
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
