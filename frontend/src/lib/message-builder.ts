/**
 * Message Builder — تكوين رسالة مستقلة لكل Group + Webhook Payload
 * الرسالة تستخدم: اسم الجروب، اسم المهمة، الوصف، النقاط، الـ Deadline، ورابط المهمة
 */
import type { Group, Task } from './types';
import { fmtDeadline } from './utils';

export function taskUrl(): string {
  return `${window.location.origin}/tasks`;
}

export function buildTaskMessage(task: Task, group: Group): string {
  const lines = [
    `📢 مهمة جديدة — فريق ${group.name}`,
    '━━━━━━━━━━━━━━━',
    `📝 ${task.title}`,
  ];
  if (task.description?.trim()) lines.push(`📄 ${task.description.trim()}`);
  lines.push(
    '',
    `⭐ النقاط: ${task.points}`,
    `⏰ التسليم: ${task.deadline ? fmtDeadline(task.deadline) : 'بلا موعد محدد'}`,
    '',
    `🔗 التفاصيل والمتابعة: ${taskUrl()}`,
    '━━━━━━━━━━━━━━━',
    'CTPM · نظام إدارة مهام وأداء الـ Community',
  );
  return lines.join('\n');
}

export function buildWebhookPayload(
  task: Task,
  group: Group,
  message: string,
): Record<string, unknown> {
  return {
    event: 'task.sent',
    idempotency_key: `${task.id}:${group.id}:task.sent`,
    timestamp: new Date().toISOString(),
    task: {
      id: task.id,
      title: task.title,
      description: task.description ?? null,
      points: task.points,
      deadline: task.deadline ? task.deadline.toISOString() : null,
      url: taskUrl(),
    },
    group: {
      id: group.id,
      name: group.name,
      wa_target_id: group.waTargetId ?? null,
      channel_type: group.channelType,
    },
    message,
  };
}
