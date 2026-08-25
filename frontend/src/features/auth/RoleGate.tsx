import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from './AuthContext';

/** بوابة تتحقق من الدور — تُستخدم حول الصفحات الحساسة (Settings مثلاً) */
export function RoleGate({
  adminOnly,
  children,
}: {
  adminOnly?: boolean;
  children: ReactNode;
}) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (adminOnly && user.role !== 'admin') {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-800">
        هذه الصفحة متاحة للـ <b>Admin</b> فقط — دورك الحالي: <b>Supervisor</b>
      </div>
    );
  }
  return <>{children}</>;
}
