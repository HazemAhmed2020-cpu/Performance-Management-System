import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type {
  AssignmentHistoryRow, AssignmentStatus, BonusAdjustment, Group, Member, MemberStats, NotificationConfig, ScoreEvent,
  NotificationOutbox, NotificationStatus, NotificationSummary, SendTaskInput,
  Task, TaskAssignment, SyncJidsReport,
} from '@/lib/types';
import {
  groupStatsOf, memberStatsOf, seedAssignments, seedGroups, seedMembers, seedTasks,
  topContributorsOf, weekWindow,
} from '@/lib/demo-data';
import { buildTaskMessage, buildWebhookPayload } from '@/lib/message-builder';
import { useAuth } from '@/features/auth/AuthContext';
import { apiJson, probeApi, getToken, markApiLive } from '@/features/auth/api';

// ---------- تحويل صفوف الـ API إلى أنواع الواجهة ----------
/* eslint-disable @typescript-eslint/no-explicit-any */
const mapGroup = (r: any): Group => ({
  id: r.id, name: r.name, description: r.description ?? undefined,
  channelType: 'whatsapp', channelConfig: {}, waTargetId: r.waTargetId ?? undefined,
  status: r.status ?? 'active',
});
const mapMember = (r: any): Member => ({
  id: r.id, displayName: r.displayName, status: r.status,
  joinDate: r.joinDate ?? undefined, phone: r.phone ?? undefined, groupIds: r.groupIds ?? [],
});
const mapTask = (r: any): Task => ({
  id: r.id, title: r.title, description: r.description ?? undefined,
  deadline: r.deadline ? new Date(r.deadline) : null,
  points: r.points, status: r.status, sentAt: new Date(r.sentAt), groupIds: r.groupIds ?? [],
});
const mapAssignment = (r: any): TaskAssignment => ({
  id: r.id, taskId: r.taskId, memberId: r.memberId, status: r.status,
  pointsSnapshot: r.pointsSnapshot, pointsEarned: r.pointsEarned,
  assignedGroupIds: r.assignedGroupIds ?? [],
  completionDate: r.completionDate ? new Date(r.completionDate) : null,
  finalizedAt: r.finalizedAt ? new Date(r.finalizedAt) : null,
  updatedAt: r.updatedAt ? new Date(r.updatedAt) : undefined,
  notes: r.notes ?? undefined,
});

let idCounter = 0;
const genId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${idCounter++}`;

/**
 * المخزن الحي للـ Demo — كل التقييمات تمر من هنا وتُطبَّق عليها نفس قواعد
 * قاعدة البيانات (المهمة المقفلة، completed يتطلب تاريخاً، النقاط تلقائية...)
 */
interface DemoCtx {
  /** true = البيانات حقيقية من قاعدة Neon عبر الـ API */
  isLive: boolean;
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
  ) => Promise<{ pointsEarned: number; onTime: boolean }>;
  sendTask: (input: SendTaskInput) => Promise<{ task: Task; created: number; groupsCount: number }>;
  /** حذف نهائي: المهمة وكل سجلاتها — لا وجود لحالة ملغاة */
  deleteTask: (taskId: string) => Promise<string>;
  closeTask: (taskId: string) => Promise<void>;
  resetDemo: () => Promise<void>;
  addMember: (input: { displayName: string; groupIds: string[]; status?: 'active' | 'inactive'; joinDate?: string; phone?: string; idempotencyKey?: string }) => Promise<string>;
  /** إزالة عضو نهائياً من الديمو مع كل سجلاته وتاريخه */
  removeMember: (memberId: string) => Promise<string>;
  /** إضافة مجموعة جديدة — متاحة للأدمن والمشرف */
  addGroup: (input: { name: string; description?: string }) => Promise<string>;
  /** بونص/خصم يدوي لعضو (Minus بدون سبب يُرفض) */
  addScoreEvent: (input: { memberId: string; type: 'bonus' | 'minus'; points: number; reason: string; taskId?: string; groupId?: string }) => Promise<void>;
  scoreEvents: ScoreEvent[];
  /** قديم: بونص/خصم بدون ربط مهمة */
  addAdjustment: (memberId: string, delta: number, reason?: string) => Promise<void>;
  adjustments: BonusAdjustment[];
  /** تحديث WhatsApp Target ID لمجموعة */
  updateGroupTarget: (groupId: string, waTargetId: string) => Promise<void>;
  /**
   * 🔗 سحب الـ JIDs المحلولة من بوابة واتساب وكتابتها في المجموعات أوتوماتيك.
   * بعد مسح الـ QR البوابة بتكتشف الجروبات وتحلّ الـ JIDs بالاسم — الدالة دي
   * بتربطها بالمنصة، فأي Task يروح لجروبه الجديد من غير نسخ يدوي.
   */
  syncGroupTargets: () => Promise<SyncJidsReport>;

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
  const [scoreEvents, setScoreEvents] = useState<ScoreEvent[]>([]);
  const [isLive, setIsLive] = useState(false);
  // مفاتيح إضافة الأعضاء المستخدمة في وضع الديمو — لمنع تكرار نفس المحاولة محليًا
  const demoAddKeys = useRef<Set<string>>(new Set());

  const refetchAll = useCallback(async () => {
    const [g, m, t, adj] = await Promise.all([
      apiJson<any[]>('/groups'),
      apiJson<any[]>('/members'),
      apiJson<any>('/tasks'),
      apiJson<any[]>('/adjustments'),
    ]);
    setGroups(g.map(mapGroup));
    setMembers(m.map(mapMember));
    setTasks(t.tasks.map(mapTask));
    setAssignments((t.assignments as any[]).map(mapAssignment));
    setAdjustments(
      (adj as any[]).map((x) => ({
        id: x.id, memberId: x.memberId, delta: x.delta,
        reason: x.reason ?? undefined, by: x.by, at: new Date(x.at),
      })),
    );
    let evs: ScoreEvent[] = [];
    try {
      evs = (await apiJson<any[]>('/events')).map((x) => ({
        id: x.id, memberId: x.memberId, taskId: x.taskId, taskTitle: x.taskTitle ?? null,
        groupId: x.groupId, groupName: x.groupName ?? null,
        type: x.type as 'bonus' | 'minus', points: x.points,
        reason: x.reason ?? null, supervisor: x.supervisor ?? '—', createdAt: new Date(x.createdAt),
      }));
    } catch { evs = []; }
    setScoreEvents(evs);
  }, []);

  const authUser = user?.userId;
  useEffect(() => {
    let cancelled = false;
    probeApi().then(async (ok) => {
      if (cancelled) return;
      setIsLive(ok);
      if (ok) { try { await refetchAll(); } catch { /* fallback ديمو */ } }
    });
    return () => { cancelled = true; };
  }, [refetchAll, authUser]);

  // تحديث البيانات عند الرجوع للتبويب (بدل بيانات قديمة بعد سكون)
  useEffect(() => {
    const onFocus = async () => {
      if (await probeApi()) {
        setIsLive(true);
        try { await refetchAll(); } catch { /* */ }
      }
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refetchAll]);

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
    async (assignmentId, patch) => {
      if (isLive || getToken()) {
      markApiLive(true); setIsLive(true);
        await apiJson('/assignment-update', {
          method: 'POST',
          body: JSON.stringify({
            id: assignmentId,
            status: patch.status,
            completionDate:
              patch.status === 'completed' && patch.completionDate
                ? patch.completionDate.toISOString().slice(0, 10)
                : undefined,
            notes: patch.notes,
          }),
        });
      }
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
    async (input) => {
      if (isLive || getToken()) {
      markApiLive(true); setIsLive(true);
        const r = await apiJson<{ task_id: string; assignments_created: string | number; groups_targeted: string | number }>(
          '/tasks',
          { method: 'POST', body: JSON.stringify(input) },
        );
        const task: Task = {
          id: r.task_id,
          title: input.title.trim(),
          description: input.description?.trim() || undefined,
          deadline: input.deadline,
          points: input.points,
          status: 'active',
          sentAt: new Date(),
          groupIds: [...input.groupIds],
        };
        try { await refetchAll(); } catch { /* محلياً */ }
        return { task, created: Number(r.assignments_created), groupsCount: Number(r.groups_targeted) };
      }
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
  const deleteTask: DemoCtx['deleteTask'] = useCallback(
    async (taskId) => {
      const task = tasks.find((t) => t.id === taskId);
      const title = task?.title ?? '';
      if (isLive || getToken()) {
        markApiLive(true); setIsLive(true);
        await apiJson('/task-delete', { method: 'POST', body: JSON.stringify({ id: taskId }) });
      }
      // إزالة كاملة من كل السجلات (محلي)
      setTasks((list) => list.filter((x) => x.id !== taskId));
      setAssignments((list) => list.filter((a) => a.taskId !== taskId));
      setHistory((h) => h.filter((x) => x.taskId !== taskId));
      setScoreEvents((list) => list.filter((e) => e.taskId !== taskId));
      return title;
    },
    [isLive, tasks],
  );

  const closeTask: DemoCtx['closeTask'] = useCallback(async (taskId) => {
      if (isLive) await apiJson('/task-close', { method: 'POST', body: JSON.stringify({ id: taskId }) });
    setTasks((list) =>
      list.map((t) =>
        t.id === taskId && t.status === 'active'
          ? { ...t, status: 'completed' as const, closedAt: new Date() }
          : t,
      ),
    );
  }, []);

  const resetDemo = useCallback(async () => {
    if (isLive || getToken()) {
    markApiLive(true); setIsLive(true); await refetchAll(); return; }
    setTasks(seedTasks);
    setAssignments(seedAssignments);
    setHistory([]);
    setMembers(seedMembers);
    setGroups(seedGroups);
    setOutbox([]);
    setAdjustments([]);
  }, []);

  // ---------- إدارة الأعضاء (الأدمن والمشرف — الصلاحيات المحددة) ----------
  const addMember: DemoCtx['addMember'] = useCallback(async (input) => {
    const name = input.displayName.trim();
    if (!name) throw new Error('اسم العضو مطلوب');
    if (isLive || getToken()) {
    markApiLive(true); setIsLive(true);
      // الـ idempotencyKey بيتبعت جوه الجسم — السيرفر بيتكفّل بمنع التكرار
      await apiJson('/members', { method: 'POST', body: JSON.stringify(input) });
      try { await refetchAll(); } catch { /* */ }
      return name;
    }
    // ديمو محلي: نمنع تكرار نفس المحاولة بنفس المفتاح (دابل-كليك)
    if (input.idempotencyKey && demoAddKeys.current.has(input.idempotencyKey)) return name;
    if (input.idempotencyKey) demoAddKeys.current.add(input.idempotencyKey);
    const id = genId('m');
    setMembers((list) => [
      ...list,
      {
        id,
        displayName: name,
        status: input.status ?? 'active',
        joinDate: input.joinDate || new Date().toISOString().slice(0, 10),
        phone: input.phone || undefined,
        groupIds: input.groupIds,
      },
    ]);
    return name;
  }, []);

  const removeMember: DemoCtx['removeMember'] = useCallback(async (memberId) => {
    const m = members.find((x) => x.id === memberId);
    if (!m) throw new Error('العضو غير موجود');
    if (isLive || getToken()) {
    markApiLive(true); setIsLive(true);
      await apiJson('/member-update', { method: 'POST', body: JSON.stringify({ id: memberId, remove: true }) });
      setMembers((list) => list.filter((x) => x.id !== memberId));
      setAssignments((list) => list.filter((a) => a.memberId !== memberId));
      setHistory((h) => h.filter((x) => x.memberId !== memberId));
      setAdjustments((adj) => adj.filter((x) => x.memberId !== memberId));
      return m.displayName;
    }
    // إزالة نهائية: العضو + سجلات مهامه + سجل التغييرات
    setMembers((list) => list.filter((x) => x.id !== memberId));
    setAssignments((list) => list.filter((a) => a.memberId !== memberId));
    setHistory((h) => h.filter((x) => x.memberId !== memberId));
    return m.displayName;
  }, [members]);

  // ---------- إضافة مجموعة (الأدمن والمشرف) ----------
  const addGroup: DemoCtx['addGroup'] = useCallback(async (input) => {
    const name = input.name.trim();
    if (!name) throw new Error('اسم المجموعة مطلوب');
    if (isLive || getToken()) {
    markApiLive(true); setIsLive(true);
      await apiJson('/groups', { method: 'POST', body: JSON.stringify({ name, description: input.description }) });
      try { await refetchAll(); } catch { /* */ }
      return name;
    }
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

  const addScoreEvent: DemoCtx['addScoreEvent'] = useCallback(async (input) => {
    if (input.type === 'minus' && !input.reason.trim()) {
      throw new Error('السبب مطلوب للخصم (Minus)');
    }
    if (isLive || getToken()) {
      setIsLive(true); markApiLive(true);
      const r = await apiJson<{ id: string; createdAt: string }>('/event', {
        method: 'POST',
        body: JSON.stringify({
          memberId: input.memberId, type: input.type, points: input.points,
          reason: input.reason.trim(), taskId: input.taskId || undefined,
          groupId: input.groupId || undefined,
        }),
      });
      const task = tasks.find((t) => t.id === input.taskId);
      const tAssign = assignments.find((a) => a.memberId === input.memberId && a.taskId === input.taskId);
      const gid = input.groupId || tAssign?.assignedGroupIds?.[0];
      setScoreEvents((list) => [
        {
          id: r.id, memberId: input.memberId, taskId: input.taskId ?? null,
          taskTitle: task?.title ?? null, groupId: gid ?? null,
          groupName: groups.find((g) => g.id === gid)?.name ?? null,
          type: input.type, points: input.points, reason: input.reason.trim() || null,
          supervisor: actor, createdAt: new Date(r.createdAt),
        },
        ...list,
      ]);
      return;
    }
    // ديمو محلي
    setScoreEvents((list) => [
      {
        id: `loc-${Date.now()}`, memberId: input.memberId, taskId: input.taskId ?? null,
        taskTitle: tasks.find((t) => t.id === input.taskId)?.title ?? null,
        groupId: null, groupName: null, type: input.type, points: input.points,
        reason: input.reason.trim() || null, supervisor: actor, createdAt: new Date(),
      },
      ...list,
    ]);
  }, [isLive, tasks, assignments, groups, actor]);

  const addAdjustment: DemoCtx['addAdjustment'] = useCallback(async (memberId, delta, reason) => {
    if (isLive || getToken()) {
    markApiLive(true); setIsLive(true);
      await apiJson('/adjustments', { method: 'POST', body: JSON.stringify({ memberId, delta, reason }) });
      setAdjustments((list) => [
        { id: `loc-${Date.now()}`, memberId, delta, reason: reason?.trim() || undefined, by: actor, at: new Date() },
        ...list,
      ]);
      return;
    }
    setAdjustments((list) => [
      { id: genId('adj'), memberId, delta, reason: reason?.trim() || undefined, by: actor, at: new Date() },
      ...list,
    ]);
  }, [actor]);

  const updateGroupTarget: DemoCtx['updateGroupTarget'] = useCallback(async (groupId, waTargetId) => {
    if (isLive || getToken()) {
    markApiLive(true); setIsLive(true);
      await apiJson('/group-update', { method: 'POST', body: JSON.stringify({ id: groupId, waTargetId }) });
    }
    setGroups((list) =>
      list.map((g) => (g.id === groupId ? { ...g, waTargetId: waTargetId.trim() || undefined } : g)),
    );
  }, []);

  const syncGroupTargets: DemoCtx['syncGroupTargets'] = useCallback(async () => {
    if (!(isLive || getToken())) {
      throw new Error('المزامنة تحتاج الوضع الحقيقي (قاعدة Neon) — الـ API غير متاح حاليًا');
    }
    markApiLive(true); setIsLive(true);
    const r = await apiJson<SyncJidsReport>('/groups-sync-jids', { method: 'POST' });
    const bound = r.bound ?? [];
    if (bound.length) {
      const map = new Map(bound.map((b) => [b.id, b.jid] as const));
      setGroups((list) => list.map((g) => (map.has(g.id) ? { ...g, waTargetId: map.get(g.id) } : g)));
    }
    return r;
  }, [isLive]);

  // ============ نظام الإشعارات (Outbox + Webhook + Logs) ============
  const [notificationConfig, setNotificationConfig] = useState<NotificationConfig>(() => {
    // أمان: لا نحفظ أي API Key في المتصفح إطلاقًا (تُدار سيرفر-سايد فقط)
    try {
      const raw = localStorage.getItem('ctpm_notification_config');
      if (raw) return { ...(JSON.parse(raw) as NotificationConfig), apiKey: '' };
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
    setNotificationConfig({ ...cfg, apiKey: '' });
  }, []);

  /** التسليم الفعلي — يكتشف بوابة الإرسال تلقائياً (نفس النطاق) لو ما كانت محفوظة محلياً
   *  كده أي مشرف يبعت Task توصله للجروبات حتى من غير ما يفتح Settings */
  async function deliver(
    cfg: NotificationConfig,
    payload: Record<string, unknown>,
  ): Promise<{ status: NotificationStatus; error?: string }> {
    if (cfg.dryRun) return { status: 'dry_run' };
    // مسار الموقع المحمي: بدون أي مفاتيح في المتصفح — الحماية بالقالب + القائمة البيضاء + حد الإرسال
    const gwBase = (
      (import.meta.env.VITE_GATEWAY_URL as string | undefined)
      || 'https://0lhe6bt3m1qw-production-7rwbizy5.europe-west1.suga.run'
    ).replace(/\/+$/, '');
    const url = cfg.webhookUrl.trim() || (gwBase ? `${gwBase}/site-send` : '/gateway/site-send');
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (cfg.apiKey.trim()) headers['X-Api-Key'] = cfg.apiKey.trim();   // مصادقة n8n (لو متظبطة)
      const res = await fetch(url, {
        method: 'POST',
        headers,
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
      isLive,
      scoreEvents, addScoreEvent,
      groups, members, tasks, assignments, history,
      memberStats: (from, to) => memberStatsOf(members, tasks, assignments, from, to),
      topContributors: (limit, from, to) => topContributorsOf(members, tasks, assignments, limit, from, to),
      groupStatsList: (from, to) => groupStatsOf(groups, members, tasks, assignments, from, to),
      weekWindow,
      updateAssignment, sendTask, deleteTask, closeTask, resetDemo, addMember, removeMember, addGroup, addAdjustment, adjustments,
      updateGroupTarget, syncGroupTargets, notificationConfig, saveNotificationConfig, outbox,
      dispatchTaskNotifications, resendNotification,
    }),
    [isLive, scoreEvents, addScoreEvent, groups, members, tasks, assignments, history, updateAssignment, sendTask, deleteTask, closeTask, refetchAll,
      resetDemo, addMember, removeMember, addGroup, addAdjustment, adjustments, updateGroupTarget, syncGroupTargets, notificationConfig,
      saveNotificationConfig, outbox, dispatchTaskNotifications, resendNotification],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useDemo(): DemoCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useDemo must be used within DemoProvider');
  return ctx;
}
