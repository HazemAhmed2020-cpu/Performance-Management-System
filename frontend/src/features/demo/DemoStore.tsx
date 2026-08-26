import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type {
  AssignmentHistoryRow, AssignmentStatus, Group, Member, MemberStats, SendTaskInput,
  Task, TaskAssignment,
} from '@/lib/types';
import {
  groupStatsOf, memberStatsOf, seedAssignments, seedGroups, seedMembers, seedTasks,
  topContributorsOf, weekWindow,
} from '@/lib/demo-data';
import { useAuth } from '@/features/auth/AuthContext';

let idCounter = 0;
const genId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${idCounter++}`;

/**
 * المخزن الحي للـ Demo — كل التقييمات تمر من هنا وتُطبَّق عليها نفس قواعد
 * قاعدة البيانات (المهمة المقفلة، completed يتطلب تاريخاً، النقاط تلقائية...)
 */
interface DemoCtx {
  groups: Group[];
  members: Member[];
  tasks: Task[];
  assignments: TaskAssignment[];
  history: AssignmentHistoryRow[];

  memberStats: (from?: Date, to?: Date) => MemberStats[];
  topContributors: (limit?: number, from?: Date, to?: Date) => MemberStats[];
  groupStatsList: (from?: Date, to?: Date) => ReturnType<typeof groupStatsOf>;
  weekWindow: typeof weekWindow;

  updateAssignment: (
    assignmentId: string,
    patch: { status: AssignmentStatus; completionDate?: Date | null; notes?: string },
  ) => { pointsEarned: number; onTime: boolean };
  sendTask: (input: SendTaskInput) => { created: number; groupsCount: number; notified: string };
  cancelTask: (taskId: string) => number;
  closeTask: (taskId: string) => void;
  resetDemo: () => void;
  addMember: (input: { displayName: string; groupIds: string[]; status?: 'active' | 'inactive'; joinDate?: string }) => string;
  /** إزالة عضو نهائياً من الديمو مع كل سجلاته وتاريخه */
  removeMember: (memberId: string) => string;
  /** إضافة مجموعة جديدة — متاحة للأدمن والمشرف */
  addGroup: (input: { name: string; description?: string }) => string;
}

const Ctx = createContext<DemoCtx | null>(null);

export function DemoProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [groups, setGroups] = useState<Group[]>(seedGroups);
  const [members, setMembers] = useState<Member[]>(seedMembers);
  const [tasks, setTasks] = useState<Task[]>(seedTasks);
  const [assignments, setAssignments] = useState<TaskAssignment[]>(seedAssignments);
  const [history, setHistory] = useState<AssignmentHistoryRow[]>([]);

  const actor = user?.fullName ?? 'النظام';

  const pushHistory = useCallback(
    (a: TaskAssignment, from: AssignmentStatus | null, to: AssignmentStatus) => {
      setHistory((h) => [
        {
          id: genId('h'),
          assignmentId: a.id,
          memberId: a.memberId,
          taskId: a.taskId,
          fromStatus: from,
          toStatus: to,
          changedBy: actor,
          changedAt: new Date(),
        },
        ...h,
      ]);
    },
    [actor],
  );

  // ---------- تحديث حالة عضو في مهمة (نفس قواعد tg_assignments_guard) ----------
  const updateAssignment: DemoCtx['updateAssignment'] = useCallback(
    (assignmentId, patch) => {
      const a = assignments.find((x) => x.id === assignmentId);
      if (!a) throw new Error('السجل غير موجود');
      const task = tasks.find((t) => t.id === a.taskId);
      if (!task) throw new Error('المهمة غير موجودة');
      if (task.status !== 'active') {
        throw new Error(`المهمة ${task.status === 'cancelled' ? 'ملغاة' : 'مغلقة'} — لا يمكن تحديث سجلاتها`);
      }
      if (patch.status === 'completed' && !patch.completionDate) {
        throw new Error('حالة Completed تتطلب تحديد تاريخ التسليم');
      }

      const finalizing = patch.status !== 'pending';
      const next: TaskAssignment = {
        ...a,
        status: patch.status,
        completionDate: patch.status === 'completed' ? (patch.completionDate ?? null) : null,
        pointsEarned: patch.status === 'completed' ? a.pointsSnapshot : 0, // D-01
        finalizedAt: finalizing ? (a.finalizedAt ?? new Date()) : null,
        notes: patch.notes?.trim() ? patch.notes.trim() : a.notes,
        updatedBy: actor,
        updatedAt: new Date(),
      };

      setAssignments((list) => list.map((x) => (x.id === assignmentId ? next : x)));
      pushHistory(a, a.status, patch.status);

      const onTime =
        patch.status === 'completed' &&
        (!task.deadline ||
          !next.completionDate ||
          next.completionDate.getTime() <= task.deadline.getTime());
      return { pointsEarned: next.pointsEarned, onTime };
    },
    [assignments, tasks, actor, pushHistory],
  );

  // ---------- Send Task (نفس منطق send_task RPC) ----------
  const sendTask: DemoCtx['sendTask'] = useCallback(
    (input) => {
      if (!input.title.trim()) throw new Error('العنوان مطلوب');
      if (input.groupIds.length === 0) throw new Error('اختر مجموعة واحدة على الأقل');

      const task: Task = {
        id: genId('t'),
        title: input.title.trim(),
        description: input.description?.trim() || undefined,
        deadline: input.deadline,
        points: input.points,
        status: 'active',
        sentAt: new Date(),
        groupIds: [...input.groupIds],
      };
      setTasks((list) => [task, ...list]);

      // الأعضاء النشطون في المجموعات المختارة — سجل واحد لكل عضو (تفريد BR-06)
      const eligible = members.filter(
        (m) => m.status === 'active' && m.groupIds.some((g) => input.groupIds.includes(g)),
      );
      const newAssignments: TaskAssignment[] = eligible.map((m) => ({
        id: genId('a'),
        taskId: task.id,
        memberId: m.id,
        status: 'pending',
        pointsSnapshot: input.points,
        pointsEarned: 0,
        assignedGroupIds: m.groupIds.filter((g) => input.groupIds.includes(g)),
        completionDate: null,
        finalizedAt: null,
        updatedBy: actor,
      }));
      setAssignments((list) => [...newAssignments, ...list]);

      const notified = `🔔 Dry-Run: أُرسل إشعار WhatsApp إلى ${input.groupIds.length} مجموعة`;
      return { created: newAssignments.length, groupsCount: input.groupIds.length, notified };
    },
    [members, actor],
  );

  // ---------- cancel / close (نفس قواعد RPCs) ----------
  const cancelTask: DemoCtx['cancelTask'] = useCallback(
    (taskId) => {
      const task = tasks.find((t) => t.id === taskId);
      if (!task || task.status !== 'active') throw new Error('المهمة غير موجودة أو غير نشطة');
      let cancelled = 0;
      setAssignments((list) =>
        list.map((a) => {
          if (a.taskId !== taskId || a.status !== 'pending') return a;
          cancelled++;
          const next = { ...a, status: 'cancelled' as const, pointsEarned: 0, finalizedAt: null, updatedBy: actor };
          return next;
        }),
      );
      setTasks((list) =>
        list.map((t) => (t.id === taskId ? { ...t, status: 'cancelled' as const } : t)),
      );
      return cancelled;
    },
    [tasks, actor],
  );

  const closeTask: DemoCtx['closeTask'] = useCallback((taskId) => {
    setTasks((list) =>
      list.map((t) =>
        t.id === taskId && t.status === 'active'
          ? { ...t, status: 'completed' as const, closedAt: new Date() }
          : t,
      ),
    );
  }, []);

  const resetDemo = useCallback(() => {
    setTasks(seedTasks);
    setAssignments(seedAssignments);
    setHistory([]);
    setMembers(seedMembers);
    setGroups(seedGroups);
  }, []);

  // ---------- إدارة الأعضاء (الأدمن والمشرف — الصلاحيات المحددة) ----------
  const addMember: DemoCtx['addMember'] = useCallback((input) => {
    const name = input.displayName.trim();
    if (!name) throw new Error('اسم العضو مطلوب');
    const id = genId('m');
    setMembers((list) => [
      ...list,
      {
        id,
        displayName: name,
        status: input.status ?? 'active',
        joinDate: input.joinDate || new Date().toISOString().slice(0, 10),
        groupIds: input.groupIds,
      },
    ]);
    return name;
  }, []);

  const removeMember: DemoCtx['removeMember'] = useCallback((memberId) => {
    const m = members.find((x) => x.id === memberId);
    if (!m) throw new Error('العضو غير موجود');
    // إزالة نهائية: العضو + سجلات مهامه + سجل التغييرات
    setMembers((list) => list.filter((x) => x.id !== memberId));
    setAssignments((list) => list.filter((a) => a.memberId !== memberId));
    setHistory((h) => h.filter((x) => x.memberId !== memberId));
    return m.displayName;
  }, [members]);

  // ---------- إضافة مجموعة (الأدمن والمشرف) ----------
  const addGroup: DemoCtx['addGroup'] = useCallback((input) => {
    const name = input.name.trim();
    if (!name) throw new Error('اسم المجموعة مطلوب');
    if (
      groups.some(
        (g) => g.status === 'active' && g.name.trim().toLowerCase() === name.toLowerCase(),
      )
    ) {
      throw new Error('توجد مجموعة نشطة بنفس الاسم');
    }
    const id = genId('g');
    setGroups((list) => [
      ...list,
      {
        id,
        name,
        description: input.description?.trim() || undefined,
        channelType: 'whatsapp',
        channelConfig: {},
        status: 'active',
      },
    ]);
    return name;
  }, [groups]);

  const value = useMemo<DemoCtx>(
    () => ({
      groups, members, tasks, assignments, history,
      memberStats: (from, to) => memberStatsOf(members, tasks, assignments, from, to),
      topContributors: (limit, from, to) => topContributorsOf(members, tasks, assignments, limit, from, to),
      groupStatsList: (from, to) => groupStatsOf(groups, members, tasks, assignments, from, to),
      weekWindow,
      updateAssignment, sendTask, cancelTask, closeTask, resetDemo, addMember, removeMember, addGroup,
    }),
    [groups, members, tasks, assignments, history, updateAssignment, sendTask, cancelTask, closeTask, resetDemo, addMember, removeMember, addGroup],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useDemo(): DemoCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useDemo must be used within DemoProvider');
  return ctx;
}
