import type { ReactNode } from 'react';
import { EmptyState } from './primitives';
import { cn } from '@/lib/utils';

export interface Column<T> {
  key: string;
  header: ReactNode;
  render?: (row: T) => ReactNode;
  align?: 'start' | 'center' | 'end';
  className?: string;
}

/** جدول موحد مع Empty State — يُستخدم في كل صفحات النظام */
export function DataTable<T>({
  columns,
  rows,
  emptyTitle = 'لا توجد بيانات بعد',
  emptyHint,
  keyOf,
}: {
  columns: Column<T>[];
  rows: T[];
  emptyTitle?: string;
  emptyHint?: string;
  keyOf: (row: T) => string;
}) {
  if (rows.length === 0) {
    return <EmptyState title={emptyTitle} hint={emptyHint} />;
  }
  const alignCls = { start: 'text-start', center: 'text-center', end: 'text-end' } as const;
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200">
      <table className="w-full min-w-max text-sm">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
            {columns.map((c) => (
              <th
                key={c.key}
                className={cn('px-4 py-3 font-semibold', alignCls[c.align ?? 'start'])}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={keyOf(row)} className="border-b border-slate-100 bg-white transition last:border-0 hover:bg-slate-50/60">
              {columns.map((c) => (
                <td
                  key={c.key}
                  className={cn('px-4 py-3', alignCls[c.align ?? 'start'], c.className)}
                >
                  {c.render ? c.render(row) : String((row as Record<string, unknown>)[c.key] ?? '')}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
