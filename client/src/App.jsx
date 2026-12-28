import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Smartphone } from 'lucide-react';
import { useAuth } from './context/AuthContext.jsx';
import Layout from './components/Layout.jsx';
import LoginPage from './pages/LoginPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import DevicesPage from './pages/DevicesPage.jsx';
import DeviceDetailPage from './pages/DeviceDetailPage.jsx';
import GroupsPage from './pages/GroupsPage.jsx';
import PoliciesPage from './pages/PoliciesPage.jsx';
import PolicyEditorPage from './pages/PolicyEditorPage.jsx';
import RentalsPage from './pages/RentalsPage.jsx';
import AuditLogsPage from './pages/AuditLogsPage.jsx';
import SettingsPage from './pages/SettingsPage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';
import { Spinner } from './components/ui.jsx';

function BootScreen() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-950 text-slate-200">
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-400 to-brand-600 text-white shadow-lg">
        <Smartphone className="h-6 w-6" aria-hidden="true" />
      </span>
      <div className="flex items-center gap-2 text-sm text-slate-400">
        <Spinner className="h-4 w-4" />
        <span>Starting PRMS…</span>
      </div>
    </div>
  );
}

function RequireAuth({ children }) {
  const { admin, loading } = useAuth();
  const location = useLocation();
  if (loading) return <BootScreen />;
  if (!admin) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route index element={<DashboardPage />} />
        <Route path="/devices" element={<DevicesPage />} />
        <Route path="/devices/:id" element={<DeviceDetailPage />} />
        <Route path="/groups" element={<GroupsPage />} />
        <Route path="/policies" element={<PoliciesPage />} />
        <Route path="/policies/new" element={<PolicyEditorPage />} />
        <Route path="/policies/:id/edit" element={<PolicyEditorPage />} />
        <Route path="/rentals" element={<RentalsPage />} />
        <Route path="/activity" element={<AuditLogsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
