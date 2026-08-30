import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type {
  AssignmentHistoryRow, AssignmentStatus, BonusAdjustment, Group, Member, MemberStats, NotificationConfig,
  NotificationOutbox, NotificationStatus, NotificationSummary, SendTaskInput,
  Task, TaskAssignment,
} from '@/lib/types';
import {
  groupStatsOf, memberStatsOf, seedAssignments, seedGroups, seedMembers, seedTasks,
  topContributorsOf, weekWindow,
} from '@/lib/demo-data';
import { buildTaskMessage, buildWebhookPayload } from '@/lib/message-builder';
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
  sendTask: (input: SendTaskInput) => { task: Task; created: number; groupsCount: number };
  cancelTask: (taskId: string) => number;
  closeTask: (taskId: string) => void;
  resetDemo: () => void;
  addMember: (input: { displayName: string; groupIds: string[]; status?: 'active' | 'inactive'; joinDate?: string }) => string;
  /** إزالة عضو نهائياً من الديمو مع كل سجلاته وتاريخه */
  removeMember: (memberId: string) => string;
  /** إضافة مجموعة جديدة — متاحة للأدمن والمشرف */
  addGroup: (input: { name: string; description?: string }) => string;
  /** بونص/خصم يدوي لعضو */
  addAdjustment: (memberId: string, delta: number, reason?: string) => void;
  adjustments: BonusAdjustment[];
  /** تحديث WhatsApp Target ID لمجموعة */
  updateGroupTarget: (groupId: string, waTargetId: string) => void;

  // ---------- نظام الإشعارات ----------
  notificationConfig: NotificationConfig;
  saveNotificationConfig: (cfg: NotificationConfig) => void;
  outbox: NotificationOutbox[];
  /** توزيع إشعار مستقل لكل Group مستهدفة بالمهمة (مع Idempotency) */
  dispatchTaskNotifications: (task: Task) => Promise<NotificationSummary>;
  /** إعادة محاولة إشعار فاشل/غير مُعدّ */
  resendNotification: (outboxId: string) => Promise<void>;
}

const Ctx = createContext<DemoCtx | null>(null);

export function DemoProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [groups, setGroups] = useState<Group[]>(seedGroups);  const [members, setMembers] = useState<Member[]>(seedMembers);
  const [tasks, setTasks] = useState<Task[]>(seedTasks);
  const [assignments, setAssignments] = useState<TaskAssignment[]>(seedAssignments);
  const [history, setHistory] = useState<AssignmentHistoryRow[]>([]);
  const [adjustments, setAdjustments] = useState<BonusAdjustment[]>([]);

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
        // D-01: Completed = كاملة | Not Completed = خصم سالب (قرار المالك) | غيره = 0
        pointsEarned:
          patch.status === 'completed' ? a.pointsSnapshot
          : patch.status === 'not_completed' ? -a.pointsSnapshot
          : 0,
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

      return { task, created: newAssignments.length, groupsCount: input.groupIds.length };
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
    setOutbox([]);
    setAdjustments([]);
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

  const addAdjustment: DemoCtx['addAdjustment'] = useCallback((memberId, delta, reason) => {
    setAdjustments((list) => [
      { id: genId('adj'), memberId, delta, reason: reason?.trim() || undefined, by: actor, at: new Date() },
      ...list,
    ]);
  }, [actor]);

  const updateGroupTarget: DemoCtx['updateGroupTarget'] = useCallback((groupId, waTargetId) => {
    setGroups((list) =>
      list.map((g) => (g.id === groupId ? { ...g, waTargetId: waTargetId.trim() || undefined } : g)),
    );
  }, []);

  // ============ نظام الإشعارات (Outbox + Webhook + Logs) ============
  const [notificationConfig, setNotificationConfig] = useState<NotificationConfig>(() => {
    try {
      const raw = localStorage.getItem('ctpm_notification_config');
      if (raw) return JSON.parse(raw) as NotificationConfig;
    } catch { /* تجاهل */ }
    return { webhookUrl: '', apiKey: '', dryRun: false };
  });

  const [outbox, setOutbox] = useState<NotificationOutbox[]>(() => {
    try {
      const raw = localStorage.getItem('ctpm_outbox');
      if (!raw) return [];
      return (JSON.parse(raw) as Array<NotificationOutbox>).map((o) => ({
        ...o,
        createdAt: new Date(o.createdAt),
        sentAt: o.sentAt ? new Date(o.sentAt) : undefined,
      }));
    } catch {
      return [];
    }
  });

  useEffect(() => {
    localStorage.setItem('ctpm_notification_config', JSON.stringify(notificationConfig));
  }, [notificationConfig]);
  useEffect(() => {
    localStorage.setItem('ctpm_outbox', JSON.stringify(outbox));
  }, [outbox]);

  const saveNotificationConfig: DemoCtx['saveNotificationConfig'] = useCallback((cfg) => {
    setNotificationConfig(cfg);
  }, []);

  /** التسليم الفعلي — يكتشف بوابة الإرسال تلقائياً (نفس النطاق) لو ما كانت محفوظة محلياً
   *  كده أي مشرف يبعت Task توصله للجروبات حتى من غير ما يفتح Settings */
  async function deliver(
    cfg: NotificationConfig,
    payload: Record<string, unknown>,
  ): Promise<{ status: NotificationStatus; error?: string }> {
    if (cfg.dryRun) return { status: 'dry_run' };
    // مسار الموقع المحمي: بدون أي مفاتيح في المتصفح — الحماية بالقالب + القائمة البيضاء + حد الإرسال
    const gwBase = ((import.meta.env.VITE_GATEWAY_URL as string | undefined) || '').replace(/\/+$/, '');
    const url = cfg.webhookUrl.trim() || (gwBase ? `${gwBase}/site-send` : '/gateway/site-send');
    const key = cfg.apiKey.trim();
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(key ? { 'X-Api-Key': key } : {}),
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        let msg = `بوابة الإرسال ردت بـ HTTP ${res.status}`;
        try {
          const j = await res.json();
          if (j.error) msg = String(j.error);
        } catch {
          /* رد غير JSON */
        }
        return { status: 'failed', error: msg };
      }
      return { status: 'sent' };
    } catch (e) {
      return {
        status: 'failed',
        error: `فشل الاتصال ببوابة الإرسال: ${e instanceof Error ? e.message : 'خطأ شبكة'}`,
      };
    }
  }

  const dispatchTaskNotifications: DemoCtx['dispatchTaskNotifications'] = useCallback(
    async (task) => {
      const cfg = notificationConfig;
      const summary: NotificationSummary = { sent: 0, dryRun: 0, failed: 0, configRequired: 0 };

      for (const gid of task.groupIds) {
        const group = groups.find((g) => g.id === gid);
        if (!group) continue;
        const key = `${task.id}:${gid}:task.sent`;

        // ⛔ Idempotency: منع إرسال نفس الإشعار مرتين لنفس (المهمة، الجروب، الحدث)
        const existing = outbox.find((o) => o.idempotencyKey === key);
        if (existing && ['sent', 'dry_run', 'pending'].includes(existing.status)) continue;
        if (existing) {
          // فاشل/غير معد — يُعاد عبر زر Resend وليس تلقائياً هنا
          continue;
        }

        const message = buildTaskMessage(task, group);
        const payload = buildWebhookPayload(task, group, message);
        const entryId = genId('n');
        const entry: NotificationOutbox = {
          id: entryId,
          idempotencyKey: key,
          taskId: task.id,
          taskTitle: task.title,
          groupId: gid,
          groupName: group.name,
          waTargetId: group.waTargetId ?? '',
          event: 'task.sent',
          status: 'pending',
          message,
          payload,
          attempt: 1,
          createdAt: new Date(),
        };
        setOutbox((list) => [entry, ...list]);

        const result = await deliver(cfg, payload);
        setOutbox((list) =>
          list.map((o) =>
            o.id === entryId
              ? { ...o, status: result.status, error: result.error, sentAt: result.status === 'sent' ? new Date() : undefined }
              : o,
          ),
        );
        if (result.status === 'sent') summary.sent++;
        else if (result.status === 'dry_run') summary.dryRun++;
        else if (result.status === 'failed') summary.failed++;
        else summary.configRequired++;
      }
      return summary;
    },
    [groups, outbox, notificationConfig],
  );

  const resendNotification: DemoCtx['resendNotification'] = useCallback(
    async (outboxId) => {
      const entry = outbox.find((o) => o.id === outboxId);
      if (!entry) throw new Error('الإشعار غير موجود');
      if (entry.status !== 'failed' && entry.status !== 'config_required') {
        throw new Error('إعادة الإرسال متاحة فقط للحالات Failed أو Setup مطلوب');
      }
      const group = groups.find((g) => g.id === entry.groupId);
      if (!group) throw new Error('المجموعة غير موجودة');

      // إعادة بناء الرسالة ببيانات حالية (Target ID قد يكون اتحدّث)
      const p = entry.payload.task as {
        title: string; description: string | null; points: number; deadline: string | null;
      };
      const taskSnapshot: Task = {
        id: entry.taskId,
        title: p.title,
        description: p.description ?? undefined,
        deadline: p.deadline ? new Date(p.deadline) : null,
        points: p.points,
        status: 'active',
        sentAt: entry.createdAt,
        groupIds: [entry.groupId],
      };
      const message = buildTaskMessage(taskSnapshot, group);
      const payload = { ...entry.payload, message, group: { ...(entry.payload.group as Record<string, unknown>), wa_target_id: group.waTargetId ?? null } };
      const attempt = entry.attempt + 1;

      setOutbox((list) =>
        list.map((o) => (o.id === outboxId ? { ...o, status: 'pending', attempt, message, payload, waTargetId: group.waTargetId ?? '' } : o)),
      );
      const result = await deliver(notificationConfig, payload);
      setOutbox((list) =>
        list.map((o) =>
          o.id === outboxId
            ? { ...o, status: result.status, error: result.error, sentAt: result.status === 'sent' ? new Date() : undefined }
            : o,
        ),
      );
    },
    [groups, outbox, notificationConfig],
  );

  const value = useMemo<DemoCtx>(
    () => ({
      groups, members, tasks, assignments, history,
      memberStats: (from, to) => memberStatsOf(members, tasks, assignments, from, to),
      topContributors: (limit, from, to) => topContributorsOf(members, tasks, assignments, limit, from, to),
      groupStatsList: (from, to) => groupStatsOf(groups, members, tasks, assignments, from, to),
      weekWindow,
      updateAssignment, sendTask, cancelTask, closeTask, resetDemo, addMember, removeMember, addGroup, addAdjustment, adjustments,
      updateGroupTarget, notificationConfig, saveNotificationConfig, outbox,
      dispatchTaskNotifications, resendNotification,
    }),
    [groups, members, tasks, assignments, history, updateAssignment, sendTask, cancelTask, closeTask,
      resetDemo, addMember, removeMember, addGroup, addAdjustment, adjustments, updateGroupTarget, notificationConfig,
      saveNotificationConfig, outbox, dispatchTaskNotifications, resendNotification],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useDemo(): DemoCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useDemo must be used within DemoProvider');
  return ctx;
}
