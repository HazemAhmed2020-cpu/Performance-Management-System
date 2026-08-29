import type { ReactNode } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthContext';
import { isDemoMode } from '@/features/auth/api';
import { Badge } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    className="h-5 w-5 shrink-0">
    <path strokeLinecap="round" strokeLinejoin="round" d={d} />
  </svg>
);

const navItems = [
  { to: '/', label: 'Dashboard', icon: 'M3 12l9-9 9 9M5 10v10h5v-6h4v6h5V10' },
  { to: '/groups', label: 'Groups', icon: 'M17 20v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2M9 6a4 4 0 108 0 4 4 0 00-8 0m14 14v-2a4 4 0 00-3-3.87' },
  { to: '/members', label: 'Members', icon: 'M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M10 3a4 4 0 100 8 4 4 0 000-8' },
  { to: '/tasks', label: 'Tasks', icon: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4' },
  { to: '/notifications', label: 'Notifications', icon: 'M15 17h5l-1.4-1.4a2 2 0 01-.6-1.4V11a6 6 0 10-12 0v3.2a2 2 0 01-.6 1.4L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9' },
  { to: '/weekly', label: 'Weekly Performance', icon: 'M18 20V10M12 20V4M6 20v-6' },
  { to: '/settings', label: 'Settings', icon: 'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z M15 12a3 3 0 11-6 0 3 3 0 016 0z' },
];

export default function Layout({ children }: { children?: ReactNode }) {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  // صفحة الإشعارات (الربط والـ JIDs) للأدمن فقط — المشرفون يرسلون عبر ربط الأدمن دون رؤيته
  const visibleNav =
    user?.role === 'admin' ? navItems : navItems.filter((i) => i.to !== '/notifications');

  return (
    <div className="flex min-h-screen">
      {/* Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-l border-slate-200 bg-white px-4 py-5 md:flex">
        <div className="mb-6 flex items-center gap-3 px-2">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-50 p-1">
            <img src="/logo.png" alt="CTPM" className="h-full w-full object-contain" />
          </div>
          <div>
            <p className="text-sm font-bold leading-tight text-slate-800">CTPM</p>
            <p className="text-xs text-slate-400">Media Community</p>
          </div>
        </div>

        <nav className="flex flex-1 flex-col gap-1">
          {visibleNav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition',
                  isActive
                    ? 'bg-brand-50 text-brand-700'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-800',
                )
              }
            >
              <Icon d={item.icon} />
              {item.label}
            </NavLink>
          ))}
        </nav>

        {user && (
          <div className="mt-4 border-t border-slate-100 pt-4">
            <div className="flex items-center gap-3 px-1">
              <div className="grid h-9 w-9 place-items-center rounded-full bg-slate-100 text-sm font-bold text-slate-500">
                {user.fullName.charAt(0)}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-slate-700">{user.fullName}</p>
                <Badge tone={user.role === 'admin' ? 'brand' : 'slate'}>
                  {user.role === 'admin' ? 'Admin' : 'Supervisor'}
                </Badge>
              </div>
            </div>
            <button
              onClick={() => {
                signOut();
                navigate('/login');
              }}
              className="mt-3 w-full rounded-lg px-3 py-2 text-start text-sm text-rose-600 transition hover:bg-rose-50"
            >
              تسجيل الخروج
            </button>
          </div>
        )}
      </aside>

      {/* Main */}
      <div className="flex min-w-0 flex-1 flex-col">
        {isDemoMode && (
          <div className="bg-amber-100 px-4 py-1.5 text-center text-xs font-medium text-amber-900">
            ⚡ وضع تجريبي ببيانات محلية — اربط Supabase عبر متغيرات البيئة للتحويل للتشغيل الحقيقي
          </div>
        )}
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 md:px-8">
          {children ?? <Outlet />}
        </main>
        {/* شريط تنقل سفلي للشاشات الصغيرة */}
        <nav className="sticky bottom-0 z-40 flex border-t border-slate-200 bg-white/95 backdrop-blur md:hidden">
          {visibleNav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                cn(
                  'flex flex-1 flex-col items-center gap-1 py-2 text-[10px] font-medium',
                  isActive ? 'text-brand-600' : 'text-slate-500',
                )
              }
            >
              <Icon d={item.icon} />
              {item.label.split(' ')[0]}
            </NavLink>
          ))}
        </nav>
      </div>
    </div>
  );
}
