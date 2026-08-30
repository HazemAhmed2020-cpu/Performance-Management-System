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
import PortfolioHubPage from '@/features/portfolio/PortfolioHubPage';
import SettingsPage from '@/features/settings/SettingsPage';
import type { ReactNode } from 'react';

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="grid min-h-screen place-items-center">
        <span className="h-8 w-8 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
      </div>
    );
  }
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
      <Route path="/portfolio" element={<RequireAuth><PortfolioHubPage /></RequireAuth>} />
      <Route path="/monthly" element={<RequireAuth><WeeklyPage /></RequireAuth>} />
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
