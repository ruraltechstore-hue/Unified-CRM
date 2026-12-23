import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AlertProvider } from './context/AlertContext';
import { Layout } from './components/Layout';
import { Dashboard } from './pages/Dashboard';
import { LeadsList } from './pages/LeadsList';
import { Login } from './pages/Login';
import { UsersPage } from './pages/UsersPage';
import { TeamsPage } from './pages/TeamsPage';
import { BranchesPage } from './pages/BranchesPage';
import { FollowUpsPage } from './pages/FollowUpsPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { AuditLogsPage } from './pages/AuditLogsPage';
import { SettingsPage } from './pages/SettingsPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { WhatsAppDashboardPage } from './pages/whatsapp/WhatsAppDashboardPage';
import { WhatsAppInboxPage } from './pages/whatsapp/WhatsAppInboxPage';
import { WhatsAppCampaignsPage } from './pages/whatsapp/WhatsAppCampaignsPage';
import { WhatsAppTemplatesPage } from './pages/whatsapp/WhatsAppTemplatesPage';
import { WhatsAppAnalyticsPage } from './pages/whatsapp/WhatsAppAnalyticsPage';
import { WhatsAppSettingsPage } from './pages/whatsapp/WhatsAppSettingsPage';
import './index.css';

const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const { user, loading } = useAuth();
  
  if (loading) {
    return (
      <div style={{ 
        height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
        flexDirection: 'column', gap: '1rem', backgroundColor: 'var(--bg-app)'
      }}>
        <img src="/appLogo.png" alt="Etailed CRM" style={{ width: '48px', height: '48px', borderRadius: '12px' }} />
        <p style={{ color: 'var(--text-inverse-secondary)' }}>Loading CRM...</p>
      </div>
    );
  }
  
  if (!user) {
    return <Navigate to="/login" />;
  }
  
  return <>{children}</>;
};

// Role-based route guard
const RoleRoute = ({ children, allowed }: { children: React.ReactNode, allowed: string[] }) => {
  const { role } = useAuth();
  if (!role || !allowed.includes(role)) {
    return <Navigate to="/" />;
  }
  return <>{children}</>;
};

function App() {
  return (
    <AlertProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<Login />} />
            
            <Route path="/" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }>
              <Route index element={<Dashboard />} />
              <Route path="leads" element={<LeadsList />} />
              <Route path="follow-ups" element={<FollowUpsPage />} />
              <Route path="notifications" element={<NotificationsPage />} />

              {/* Admin + Manager routes */}
              <Route path="teams" element={
                <RoleRoute allowed={['admin', 'manager']}><TeamsPage /></RoleRoute>
              } />
              
              {/* Admin + Manager routes */}
              <Route path="users" element={
                <RoleRoute allowed={['admin', 'manager']}><UsersPage /></RoleRoute>
              } />
              <Route path="analytics" element={
                <RoleRoute allowed={['admin', 'manager']}><AnalyticsPage /></RoleRoute>
              } />

              {/* Settings for all authenticated roles to reset password */}
              <Route path="settings" element={
                <RoleRoute allowed={['admin', 'manager', 'lead_executive']}><SettingsPage /></RoleRoute>
              } />

              {/* Admin-only routes */}
              <Route path="branches" element={
                <RoleRoute allowed={['admin']}><BranchesPage /></RoleRoute>
              } />
              <Route path="audit-logs" element={
                <RoleRoute allowed={['admin']}><AuditLogsPage /></RoleRoute>
              } />

              {/* WhatsApp Module routes */}
              <Route path="whatsapp" element={<WhatsAppDashboardPage />} />
              <Route path="whatsapp/inbox" element={<WhatsAppInboxPage />} />
              <Route path="whatsapp/analytics" element={<WhatsAppAnalyticsPage />} />
              <Route path="whatsapp/settings" element={<WhatsAppSettingsPage />} />
              <Route path="whatsapp/campaigns" element={
                <RoleRoute allowed={['admin', 'manager']}><WhatsAppCampaignsPage /></RoleRoute>
              } />
              <Route path="whatsapp/templates" element={
                <RoleRoute allowed={['admin', 'manager']}><WhatsAppTemplatesPage /></RoleRoute>
              } />

              {/* 404 Catch-all */}
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </AlertProvider>
  );
}

export default App;
