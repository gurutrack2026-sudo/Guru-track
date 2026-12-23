import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Layout } from './components/Layout';
import { LoadingState } from './components/StatusFeedback';

import { LandingPage } from './pages/LandingPage';
import { PrivacyPolicyPage } from './pages/PrivacyPolicyPage';
import { TermsPage } from './pages/TermsPage';
import { CookiePolicyPage } from './pages/CookiePolicyPage';
import { LoginPage } from './pages/LoginPage';
import { ForgotResetPasswordPage } from './pages/ForgotResetPasswordPage';
import { AcceptInvitePage } from './pages/AcceptInvitePage';
import { SuperAdminPage } from './pages/SuperAdminPage';
import { DashboardPage } from './pages/DashboardPage';
import { StudentsPage } from './pages/StudentsPage';
import { BulkImportPage } from './pages/BulkImportPage';
import { ClassesPage } from './pages/ClassesPage';
import { StaffPage } from './pages/StaffPage';
import { TemplateDesignerPage } from './pages/TemplateDesignerPage';
import { PrintCenterPage } from './pages/PrintCenterPage';
import { BackupPage } from './pages/BackupPage';
import { SchoolSettingsPage } from './pages/SchoolSettingsPage';
import { AuditLogsPage } from './pages/AuditLogsPage';

function RequireAuth({ children, allowedRoles }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingState message="Verifying session..." />;
  if (!user) return <Navigate to="/login" replace />;
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return (
      <Navigate
        to={user.role === 'SUPER_ADMIN' ? '/super-admin' : '/dashboard'}
        replace
      />
    );
  }
  return children;
}

function DashboardRouter() {
  const { user } = useAuth();
  if (user?.role === 'SUPER_ADMIN') {
    return <Navigate to="/super-admin" replace />;
  }
  return <DashboardPage />;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Public Landing & Legal Routes (accessible before and after login) */}
          <Route path="/" element={<LandingPage />} />
          <Route path="/privacy" element={<PrivacyPolicyPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/cookies" element={<CookiePolicyPage />} />

          {/* Public Auth Entry Routes */}
          <Route path="/login" element={<LoginPage />} />
          <Route path="/forgot-password" element={<ForgotResetPasswordPage />} />
          <Route path="/reset-password" element={<ForgotResetPasswordPage />} />
          <Route path="/accept-invite" element={<AcceptInvitePage />} />

          {/* Protected Workspace Routes */}
          <Route
            element={
              <RequireAuth>
                <Layout />
              </RequireAuth>
            }
          >
            <Route path="/dashboard" element={<DashboardRouter />} />

            <Route
              path="/super-admin"
              element={
                <RequireAuth allowedRoles={['SUPER_ADMIN']}>
                  <SuperAdminPage />
                </RequireAuth>
              }
            />

            <Route
              path="/students"
              element={
                <RequireAuth allowedRoles={['PRINCIPAL', 'CLERK', 'TEACHER']}>
                  <StudentsPage />
                </RequireAuth>
              }
            />

            <Route
              path="/import"
              element={
                <RequireAuth allowedRoles={['PRINCIPAL', 'CLERK', 'TEACHER']}>
                  <BulkImportPage />
                </RequireAuth>
              }
            />

            <Route
              path="/classes"
              element={
                <RequireAuth allowedRoles={['PRINCIPAL', 'CLERK']}>
                  <ClassesPage />
                </RequireAuth>
              }
            />

            <Route
              path="/templates"
              element={
                <RequireAuth allowedRoles={['PRINCIPAL', 'CLERK']}>
                  <TemplateDesignerPage />
                </RequireAuth>
              }
            />

            <Route
              path="/print"
              element={
                <RequireAuth allowedRoles={['PRINCIPAL', 'CLERK', 'TEACHER']}>
                  <PrintCenterPage />
                </RequireAuth>
              }
            />

            <Route
              path="/staff"
              element={
                <RequireAuth allowedRoles={['PRINCIPAL']}>
                  <StaffPage />
                </RequireAuth>
              }
            />

            <Route
              path="/backup"
              element={
                <RequireAuth allowedRoles={['PRINCIPAL']}>
                  <BackupPage />
                </RequireAuth>
              }
            />

            <Route
              path="/settings"
              element={
                <RequireAuth allowedRoles={['PRINCIPAL']}>
                  <SchoolSettingsPage />
                </RequireAuth>
              }
            />

            <Route
              path="/audit-logs"
              element={
                <RequireAuth allowedRoles={['SUPER_ADMIN', 'PRINCIPAL']}>
                  <AuditLogsPage />
                </RequireAuth>
              }
            />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
