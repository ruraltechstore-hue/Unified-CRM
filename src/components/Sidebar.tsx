import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ConfirmModal } from './ui/Modal';
import { 
  LayoutDashboard, 
  Users, 
  UserCheck, 
  Target, 
  Settings, 
  BarChart3,
  CalendarCheck,
  LogOut,
  Bell,
  ClipboardList,
  Building2,
  ChevronLeft,
  ChevronRight,
  MessageSquare,
  Inbox,
  Megaphone,
  FileText,
  TrendingUp,
  Sliders
} from 'lucide-react';

interface SidebarProps {
  isCollapsed?: boolean;
  onToggle?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ isCollapsed = false, onToggle }) => {
  const { role, signOut, branchName } = useAuth();
  const [showSignoutConfirm, setShowSignoutConfirm] = useState(false);

  // For managers and lead executives, show their branch name; admin sees default brand
  const sidebarTitle = (role === 'manager' || role === 'lead_executive') && branchName
    ? `${branchName} CRM`
    : 'Etailed CRM';

  return (
    <aside className={`sidebar ${isCollapsed ? 'collapsed' : ''}`}>
      <div className="sidebar-header" style={{ justifyContent: isCollapsed ? 'center' : 'flex-start', position: 'relative' }}>
        <img src="/appLogo.png" alt="Logo" style={{ width: '36px', height: '36px', borderRadius: '10px' }} />
        {!isCollapsed && <div className="sidebar-title">{sidebarTitle}</div>}
        {onToggle && (
          <button 
            onClick={onToggle} 
            className="sidebar-toggle-btn"
            style={{ 
              position: 'absolute', 
              right: isCollapsed ? 'auto' : '-12px',
              left: isCollapsed ? '50%' : 'auto',
              transform: isCollapsed ? 'translateX(-50%) translateY(30px)' : 'none',
              background: 'var(--bg-surface)', 
              border: '1px solid var(--border)', 
              borderRadius: '50%',
              width: '24px',
              height: '24px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              zIndex: 10
            }}
          >
            {isCollapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
          </button>
        )}
      </div>

      <div className="nav-section">
        {!isCollapsed && <div className="nav-section-title">Overview</div>}
        <NavLink to="/" end className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} data-tooltip="Dashboard">
          <LayoutDashboard size={20} />
          {!isCollapsed && <span>Dashboard</span>}
        </NavLink>
        <NavLink to="/leads" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} data-tooltip="Leads">
          <Target size={20} />
          {!isCollapsed && <span>Leads</span>}
        </NavLink>
        <NavLink to="/follow-ups" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} data-tooltip="Follow-ups">
          <CalendarCheck size={20} />
          {!isCollapsed && <span>Follow-ups</span>}
        </NavLink>
      </div>

      {(role === 'admin' || role === 'manager') && (
        <div className="nav-section">
          {!isCollapsed && <div className="nav-section-title">Team</div>}
          {role === 'admin' && (
            <NavLink to="/branches" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} data-tooltip="Branches">
              <Building2 size={20} />
              {!isCollapsed && <span>Branches</span>}
            </NavLink>
          )}
          <NavLink to="/users" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} data-tooltip="Users">
            <Users size={20} />
            {!isCollapsed && <span>Users</span>}
          </NavLink>
          <NavLink to="/teams" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} data-tooltip="Teams">
            <UserCheck size={20} />
            {!isCollapsed && <span>Teams</span>}
          </NavLink>
        </div>
      )}

      <div className="nav-section">
        {!isCollapsed && <div className="nav-section-title">WhatsApp</div>}
        <NavLink to="/whatsapp" end className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} data-tooltip="WhatsApp Dashboard">
          <MessageSquare size={20} />
          {!isCollapsed && <span>WA Dashboard</span>}
        </NavLink>
        <NavLink to="/whatsapp/inbox" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} data-tooltip="WhatsApp Inbox">
          <Inbox size={20} />
          {!isCollapsed && <span>Inbox</span>}
        </NavLink>
        {(role === 'admin' || role === 'manager') && (
          <>
            <NavLink to="/whatsapp/campaigns" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} data-tooltip="Campaigns">
              <Megaphone size={20} />
              {!isCollapsed && <span>Campaigns</span>}
            </NavLink>
            <NavLink to="/whatsapp/templates" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} data-tooltip="Message Templates">
              <FileText size={20} />
              {!isCollapsed && <span>Templates</span>}
            </NavLink>
          </>
        )}
        <NavLink to="/whatsapp/analytics" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} data-tooltip="WhatsApp Analytics">
          <TrendingUp size={20} />
          {!isCollapsed && <span>WA Analytics</span>}
        </NavLink>
        <NavLink to="/whatsapp/settings" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} data-tooltip="WhatsApp Settings">
          <Sliders size={20} />
          {!isCollapsed && <span>WA Settings</span>}
        </NavLink>
      </div>

      <div className="nav-section">
        {!isCollapsed && <div className="nav-section-title">System</div>}
        <NavLink to="/notifications" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} data-tooltip="Notifications">
          <Bell size={20} />
          {!isCollapsed && <span>Notifications</span>}
        </NavLink>
        {(role === 'manager' || role === 'admin') && (
          <NavLink to="/analytics" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} data-tooltip="Analytics">
            <BarChart3 size={20} />
            {!isCollapsed && <span>Analytics</span>}
          </NavLink>
        )}
        {role === 'admin' && (
          <NavLink to="/audit-logs" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} data-tooltip="Audit Logs">
            <ClipboardList size={20} />
            {!isCollapsed && <span>Audit Logs</span>}
          </NavLink>
        )}
        <NavLink to="/settings" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} data-tooltip="Settings">
          <Settings size={20} />
          {!isCollapsed && <span>Settings</span>}
        </NavLink>
      </div>

      <div style={{ marginTop: 'auto' }}>
        <button 
          onClick={() => setShowSignoutConfirm(true)}
          className="nav-link" 
          style={{ width: '100%', border: 'none', background: 'transparent', cursor: 'pointer', justifyContent: isCollapsed ? 'center' : 'flex-start' }}
          data-tooltip="Sign Out"
        >
          <LogOut size={20} />
          {!isCollapsed && <span>Sign Out</span>}
        </button>
      </div>

      <ConfirmModal
        isOpen={showSignoutConfirm}
        onClose={() => setShowSignoutConfirm(false)}
        onConfirm={signOut}
        title="Sign Out"
        message="Are you sure you want to sign out?"
        confirmText="Sign Out"
        isDestructive={true}
      />
    </aside>
  );
};
