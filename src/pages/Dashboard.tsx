import React from 'react';
import { useAuth } from '../context/AuthContext';
import { AdminDashboard } from './AdminDashboard';
import { ManagerDashboard } from './ManagerDashboard';
import { LeadExecutiveDashboard } from './LeadExecutiveDashboard';

export const Dashboard: React.FC = () => {
  const { role } = useAuth();

  switch (role) {
    case 'admin':
      return <AdminDashboard />;
    case 'manager':
      return <ManagerDashboard />;
    case 'lead_executive':
      return <LeadExecutiveDashboard />;
    default:
      return <div>Unknown Role</div>;
  }
};
