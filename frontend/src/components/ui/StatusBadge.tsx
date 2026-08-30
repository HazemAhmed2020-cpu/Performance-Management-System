import { Badge } from './primitives';
import { sameDay } from '@/lib/utils';
import type { AssignmentStatus, TaskStatus, Task, TaskAssignment } from '@/lib/types';

/** شارات حالة تنفيذ العضو — Late تُشتق دائماً من التواريخ (BR-11) */
export function AssignmentStatusBadge({
  assignment,
  task,
}: {
  assignment: Pick<TaskAssignment, 'status' | 'completionDate'>;
  task: Pick<Task, 'deadline'>;
}) {
  const { status } = assignment;

  if (status === 'completed') {
    const late =
      task.deadline &&
      assignment.completionDate &&
      assignment.completionDate.getTime() > task.deadline.getTime() &&
      !sameDay(assignment.completionDate, task.deadline);
    return late
      ? <Badge tone="orange">Completed Late</Badge>
      : <Badge tone="green">On Time ✓</Badge>;
  }
  if (status === 'pending') {
    const overdue = task.deadline && task.deadline < new Date();
    return overdue
      ? <Badge tone="rose">Overdue</Badge>
      : <Badge tone="amber">Pending</Badge>;
  }
  if (status === 'not_completed') return <Badge tone="rose">Not Completed ✕</Badge>;
  if (status === 'excused') return <Badge tone="sky">Excused</Badge>;
  return <Badge tone="gray">Cancelled</Badge>;
}

/** شارات حالة المهمة على مستوى النظام (صريحة محدودة — BR-16) */
export function TaskStatusBadge({
  status,
  deadline,
}: {
  status: TaskStatus;
  deadline?: Date | null;
}) {
  if (status === 'active') {
    const overdue = deadline && deadline < new Date();
    return overdue
      ? <Badge tone="rose">Active · تجاوزت الموعد</Badge>
      : <Badge tone="brand">Active</Badge>;
  }
  if (status === 'completed') return <Badge tone="green">Completed</Badge>;
  return <Badge tone="gray">Cancelled</Badge>;
}

export const ASSIGNMENT_STATUSES: Array<{ value: AssignmentStatus; label: string }> = [
  { value: 'pending', label: 'Pending' },
  { value: 'completed', label: 'Completed' },
  { value: 'not_completed', label: 'Not Completed' },
  { value: 'excused', label: 'Excused' },
];

export const STATUS_LABELS: Record<AssignmentStatus, string> = {
  pending: 'Pending',
  completed: 'Completed',
  not_completed: 'Not Completed',
  excused: 'Excused',
  cancelled: 'Cancelled',
};

/** شارات حالة الإشعارات في الـ Outbox */
export function NotificationStatusBadge({
  status,
}: {
  status: import('@/lib/types').NotificationStatus;
}) {
  const map: Record<string, { tone: 'green' | 'sky' | 'amber' | 'rose' | 'orange'; label: string }> = {
    sent: { tone: 'green', label: 'Sent ✓' },
    dry_run: { tone: 'sky', label: 'Dry-Run' },
    pending: { tone: 'amber', label: 'Pending…' },
    failed: { tone: 'rose', label: 'Failed ✕' },
    config_required: { tone: 'orange', label: 'Setup مطلوب ⚙️' },
  };
  const m = map[status];
  return <Badge tone={m.tone}>{m.label}</Badge>;
}
