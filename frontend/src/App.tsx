import { Navigate, Route, Routes } from 'react-router-dom';
import Layout from '@/app/Layout';
import LoginPage from '@/features/auth/LoginPage';
import { RoleGate } from '@/features/auth/RoleGate';
import { useAuth } from '@/features/auth/AuthContext';
import DashboardPage from '@/features/dashboard/DashboardPage';
import GroupsPage from '@/features/groups/GroupsPage';
import GroupDetailsPage from '@/features/groups/GroupDetailsPage';
import MembersPage from '@/features/members/MembersPage';
import MemberPerformancePage from '@/features/members/MemberPerformancePage';
import TasksPage from '@/features/tasks/TasksPage';
import WeeklyPage from '@/features/performance/WeeklyPage';
import NotificationsPage from '@/features/notifications/NotificationsPage';
import SettingsPage from '@/features/settings/SettingsPage';
import type { ReactNode } from 'react';

function RequireAuth({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  return <Layout>{children}</Layout>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />

      <Route path="/" element={<RequireAuth><DashboardPage /></RequireAuth>} />
      <Route path="/groups" element={<RequireAuth><GroupsPage /></RequireAuth>} />
      <Route path="/groups/:id" element={<RequireAuth><GroupDetailsPage /></RequireAuth>} />
      <Route path="/members" element={<RequireAuth><MembersPage /></RequireAuth>} />
      <Route path="/members/:id" element={<RequireAuth><MemberPerformancePage /></RequireAuth>} />
      <Route path="/tasks" element={<RequireAuth><TasksPage /></RequireAuth>} />
      <Route
        path="/notifications"
        element={
          <RequireAuth>
            <RoleGate adminOnly>
              <NotificationsPage />
            </RoleGate>
          </RequireAuth>
        }
      />
      <Route path="/weekly" element={<RequireAuth><WeeklyPage /></RequireAuth>} />
      <Route
        path="/settings"
        element={
          <RequireAuth>
            <RoleGate adminOnly>
              <SettingsPage />
            </RoleGate>
          </RequireAuth>
        }
      />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
