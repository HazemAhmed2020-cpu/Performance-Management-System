// أنواع مطابقة لمخطط قاعدة البيانات (docs/02 §4)
export type Role = 'admin' | 'supervisor';
export type GroupStatus = 'active' | 'archived';
export type MemberStatus = 'active' | 'inactive' | 'archived';
export type TaskStatus = 'active' | 'completed' | 'cancelled';
export type AssignmentStatus =
  | 'pending'
  | 'completed'
  | 'not_completed'
  | 'excused'
  | 'cancelled';

export interface SessionUser {
  userId: string;
  email: string;
  fullName: string;
  role: Role;
}

export interface Group {
  id: string;
  name: string;
  description?: string;
  channelType: string;
  channelConfig: Record<string, string>;
  /** معرف جروب الواتساب المستهدف (JID) — مطلوب للإرسال الفعلي */
  waTargetId?: string;
  status: GroupStatus;
  memberCount?: number; // مشتق
}

export interface Member {
  id: string;
  displayName: string;
  status: MemberStatus;
  joinDate?: string;
  groupIds: string[];
}

export interface Task {
  id: string;
  title: string;
  description?: string;
  deadline: Date | null;
  points: number;
  status: TaskStatus;
  sentAt: Date;
  groupIds: string[];
}

export interface TaskAssignment {
  id: string;
  taskId: string;
  memberId: string;
  status: AssignmentStatus;
  pointsSnapshot: number;
  pointsEarned: number;
  assignedGroupIds: string[];
  completionDate: Date | null;
  finalizedAt: Date | null;
  updatedBy?: string;
  updatedAt?: Date;
  notes?: string;
}

export interface AssignmentHistoryRow {
  id: string;
  assignmentId: string;
  memberId: string;
  taskId: string;
  fromStatus: AssignmentStatus | null;
  toStatus: AssignmentStatus;
  changedBy: string;
  changedAt: Date;
}

export interface SendTaskInput {
  title: string;
  description?: string;
  deadline: Date | null;
  points: number;
  groupIds: string[];
}

// ---------- نظام الإشعارات ----------
export type NotificationStatus =
  | 'pending'
  | 'dry_run'
  | 'sent'
  | 'failed'
  | 'config_required';

export interface NotificationConfig {
  webhookUrl: string;
  apiKey: string;
  /** Dry-Run: بناء الرسالة وتسجيلها بدون إرسال فعلي */
  dryRun: boolean;
}

export interface NotificationOutbox {
  id: string;
  /** يمنع إرسال نفس الإشعار مرتين: taskId:groupId:event */
  idempotencyKey: string;
  taskId: string;
  taskTitle: string;
  groupId: string;
  groupName: string;
  waTargetId: string;
  event: string;
  status: NotificationStatus;
  /** نص الرسالة الجاهز للإرسال (مستقل لكل Group) */
  message: string;
  /** الـ Payload الكامل المُرسل للـ Webhook */
  payload: Record<string, unknown>;
  error?: string;
  attempt: number;
  createdAt: Date;
  sentAt?: Date;
}

export interface NotificationSummary {
  sent: number;
  dryRun: number;
  failed: number;
  configRequired: number;
}

export interface MemberStats {
  memberId: string;
  displayName: string;
  totalAssigned: number;
  completed: number;
  onTime: number;
  late: number;
  notCompleted: number;
  excused: number;
  pending: number;
  totalPoints: number;
  completionRate: number | null;
  onTimeRate: number | null;
}

export interface GroupStats {
  groupId: string;
  groupName: string;
  finalized: number;
  completed: number;
  onTime: number;
  late: number;
  notCompleted: number;
  excused: number;
  totalPoints: number;
  completionRate: number | null;
  activeMembers: number;
  avgPointsPerMember: number | null;
  openTasks: number;
}

/** تعديل يدوي للنقاط: بونص (+) أو خصم (-) من المشرف */
export interface BonusAdjustment {
  id: string;
  memberId: string;
  delta: number;
  reason?: string;
  by: string;
  at: Date;
}

/** حدث تقييم في سجل Bonus/Minus (Append-only — المصدر: Neon member_score_events) */
export interface ScoreEvent {
  id: string;
  memberId: string;
  taskId: string | null;
  taskTitle: string | null;
  groupId: string | null;
  groupName: string | null;
  type: 'bonus' | 'minus';
  points: number;
  reason: string | null;
  supervisor: string;
  createdAt: Date;
}
