export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

const dateFmt = new Intl.DateTimeFormat('ar-EG', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const dateTimeFmt = new Intl.DateTimeFormat('ar-EG', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
});

export function fmtDate(d: Date | string | null | undefined): string {
  if (!d) return '—';
  return dateFmt.format(typeof d === 'string' ? new Date(d) : d);
}

export function fmtDateTime(d: Date | string | null | undefined): string {
  if (!d) return '—';
  return dateTimeFmt.format(typeof d === 'string' ? new Date(d) : d);
}

export function pctText(rate: number | null | undefined): string {
  if (rate === null || rate === undefined) return '—';
  return `${Math.round(rate * 100)}%`;
}

export function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

const timeFmt = new Intl.DateTimeFormat('ar-EG', { hour: 'numeric', minute: '2-digit' });
const shortDateFmt = new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'short' });

/**
 * تنسيق ذكي للـ Deadline:
 * - نفس اليوم  → "اليوم الساعة ١١:٠٠ م" (أو "انتهى اليوم الساعة…" لو عدّى)
 * - غير ذلك    → "باقي ٢ يوم و ٣ ساعات · ٢٧ أغسطس ١١ م" (أو "تجاوز بـ…" لو عدّى)
 * - short: نفس اليوم → "اليوم ١١ م" | غيره → "٢ يوم و٣ ساعة" / "تجاوز ٢ يوم" (للأماكن الضيقة)
 */
export function fmtDeadline(d: Date | null | undefined, opts?: { short?: boolean }): string {
  if (!d) return 'بلا موعد';

  const now = new Date();
  const diff = d.getTime() - now.getTime();
  const past = diff < 0;
  const totalMin = Math.floor(Math.abs(diff) / 60000);
  const totalHours = Math.floor(totalMin / 60);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  const minutes = totalMin % 60;
  const time = timeFmt.format(d);

  // نفس اليوم → تحديد الساعة فقط
  if (sameDay(d, now)) {
    if (opts?.short) return `${past ? 'انتهى اليوم' : 'اليوم'} ${time}`;
    return `${past ? 'انتهى اليوم' : 'اليوم'} الساعة ${time}`;
  }

  const duration =
    days > 0 && hours > 0 ? `${days} يوم و ${hours} ساعة`
    : days > 0 ? `${days} يوم`
    : hours > 0 ? `${hours} ساعة`
    : `${minutes} دقيقة`;

  if (opts?.short) return past ? `تجاوز ${duration}` : duration;
  const prefix = past ? 'تجاوز بـ' : 'باقي';
  return `${prefix} ${duration} · ${shortDateFmt.format(d)} ${time}`;
}
