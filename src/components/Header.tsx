/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { Search, Bell } from 'lucide-react';
import { Drawer } from './ui/Drawer';
import { Dropdown } from './ui/Dropdown';
import { ConfirmModal } from './ui/Modal';
import { useNavigate } from 'react-router-dom';

export const Header: React.FC = () => {
  const { user, role, signOut } = useAuth();
  const navigate = useNavigate();
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{ leads: any[], teams: any[] } | null>(null);
  const [isSignOutModalOpen, setIsSignOutModalOpen] = useState(false);

  useEffect(() => {
    if (!user) return;
    
    const fetchNotifications = async () => {
      const { data } = await supabase
        .from('notifications')
        .select('*')
        .eq('recipient_id', user.id)
        .order('created_at', { ascending: false })
        .limit(20);
      setNotifications(data || []);
    };
    
    fetchNotifications();

    const channel = supabase.channel('realtime_notifications')
      .on('postgres_changes', { 
        event: 'INSERT', 
        schema: 'public', 
        table: 'notifications', 
        filter: `recipient_id=eq.${user.id}` 
      }, (payload) => {
        setNotifications(prev => [payload.new, ...prev]);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user]);

  const unreadCount = notifications.filter(n => !n.is_read).length;

  const markAsRead = async (id: string) => {
    await supabase.from('notifications').update({ is_read: true, read_at: new Date().toISOString() }).eq('id', id);
    setNotifications(prev => prev.map(n => n.id === id ? { ...n, is_read: true, read_at: new Date().toISOString() } : n));
  };

  const markAllAsRead = async () => {
    const unreadIds = notifications.filter(n => !n.is_read).map(n => n.id);
    if (unreadIds.length === 0) return;
    await supabase.from('notifications').update({ is_read: true, read_at: new Date().toISOString() }).in('id', unreadIds);
    setNotifications(prev => prev.map(n => ({ ...n, is_read: true, read_at: new Date().toISOString() })));
  };

  const handleNotificationClick = async (notification: any) => {
    if (!notification.is_read) {
      await markAsRead(notification.id);
    }
    setIsNotificationsOpen(false);
    
    if (notification.type === 'follow_up_due' || notification.type === 'follow_up_overdue') {
      navigate('/follow-ups');
    } else if (notification.type === 'lead_assigned' || notification.type === 'lead_reassigned' || notification.type === 'status_changed') {
      navigate('/leads');
    } else if (notification.type === 'whatsapp_message_received' || notification.type === 'whatsapp_message_failed' || notification.type === 'whatsapp_conversation_assigned') {
      const convId = notification.metadata?.conversation_id;
      navigate(convId ? `/whatsapp/inbox?conversation=${convId}` : '/whatsapp/inbox');
    } else if (notification.type === 'whatsapp_campaign_completed' || notification.type === 'whatsapp_campaign_failed') {
      navigate('/whatsapp/campaigns');
    } else {
      navigate('/notifications');
    }
  };

  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchResults(null);
      return;
    }

    const delayDebounce = setTimeout(async () => {
      const [leadsRes, teamsRes] = await Promise.all([
        supabase.from('leads').select('id, full_name').ilike('full_name', `%${searchQuery}%`).limit(5),
        supabase.from('teams').select('id, name').ilike('name', `%${searchQuery}%`).limit(5)
      ]);
      setSearchResults({
        leads: leadsRes.data || [],
        teams: teamsRes.data || []
      });
    }, 300);
    return () => clearTimeout(delayDebounce);
  }, [searchQuery]);

  return (
    <>
      <header className="header">
      <div className="flex items-center gap-4">
        {/* Hamburger menu removed from here as per request */}
        <div className="header-search" style={{ position: 'relative' }}>
          <Search size={18} color="var(--text-inverse-secondary)" />
          <input 
            type="text" 
            placeholder="Search leads, teams..." 
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onBlur={() => setTimeout(() => setSearchQuery(''), 200)}
          />
          {searchResults && (
            <div style={{
              position: 'absolute', top: '100%', left: 0, right: 0, marginTop: '0.5rem',
              backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border)',
              borderRadius: 'var(--radius-md)', boxShadow: 'var(--shadow-md)', zIndex: 50,
              maxHeight: '300px', overflowY: 'auto'
            }}>
              {searchResults.leads.length > 0 && (
                <div style={{ padding: '0.5rem' }}>
                  <p style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', padding: '0.25rem 0.5rem', textTransform: 'uppercase' }}>Leads</p>
                  {searchResults.leads.map(lead => (
                    <div key={lead.id} style={{ padding: '0.5rem', fontSize: '0.875rem', cursor: 'pointer', borderRadius: 'var(--radius-sm)' }} className="hover:bg-gray-100">
                      {lead.full_name}
                    </div>
                  ))}
                </div>
              )}
              {searchResults.teams.length > 0 && (
                <div style={{ padding: '0.5rem', borderTop: '1px solid var(--border)' }}>
                  <p style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', padding: '0.25rem 0.5rem', textTransform: 'uppercase' }}>Teams</p>
                  {searchResults.teams.map(team => (
                    <div key={team.id} style={{ padding: '0.5rem', fontSize: '0.875rem', cursor: 'pointer', borderRadius: 'var(--radius-sm)' }} className="hover:bg-gray-100">
                      {team.name}
                    </div>
                  ))}
                </div>
              )}
              {searchResults.leads.length === 0 && searchResults.teams.length === 0 && (
                <div style={{ padding: '1rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
                  No results found.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      
      <div className="header-actions">
        <button 
          className="header-icon-btn" 
          style={{ position: 'relative' }}
          onClick={() => setIsNotificationsOpen(true)}
        >
          <Bell size={20} />
          {unreadCount > 0 && (
            <span style={{
              position: 'absolute', top: '0.25rem', right: '0.25rem',
              width: '8px', height: '8px', borderRadius: '50%', backgroundColor: 'var(--status-lost)'
            }} />
          )}
        </button>
        <Dropdown 
          trigger={
            <div className="header-profile" style={{ cursor: 'pointer' }}>
              <div className="profile-info" style={{ textAlign: 'right' }}>
                <span className="profile-name">{user?.name}</span>
                <span className="profile-role">{role?.replace('_', ' ')}</span>
              </div>
              <div className="profile-avatar">
                {user?.avatar ? <img src={user.avatar} alt="Avatar" /> : <div style={{ width: '100%', height: '100%', backgroundColor: 'var(--accent-lime)' }} />}
              </div>
            </div>
          }
          align="right"
          items={[
            { label: 'Settings', onClick: () => navigate('/settings') },
            { label: 'Sign Out', onClick: () => setIsSignOutModalOpen(true), danger: true }
          ]}
        />
      </div>
      
      </header>

      <Drawer 
        isOpen={isNotificationsOpen} 
        onClose={() => setIsNotificationsOpen(false)} 
        title="Notifications"
        width="350px"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {unreadCount > 0 && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '0.5rem' }}>
              <button 
                onClick={markAllAsRead} 
                className="btn btn-secondary"
                style={{ fontSize: '0.75rem', padding: '0.25rem 0.5rem', minHeight: 'auto' }}
              >
                Mark all as read
              </button>
            </div>
          )}
          {notifications.length === 0 ? (
            <p style={{ color: 'var(--text-secondary)', textAlign: 'center', marginTop: '2rem' }}>No notifications</p>
          ) : (
            notifications.map(notification => (
                <div 
                  key={notification.id} 
                  onClick={() => handleNotificationClick(notification)}
                  style={{ 
                    padding: '1rem', 
                    backgroundColor: notification.is_read ? 'transparent' : 'rgba(183, 243, 74, 0.05)', 
                    border: notification.is_read ? '1px solid var(--border)' : '1px solid var(--accent-lime)',
                    borderRadius: 'var(--radius-sm)',
                    cursor: 'pointer',
                    transition: 'background-color 0.2s'
                  }}
                >
                  <p style={{ fontWeight: 500, fontSize: '0.875rem' }}>{notification.title}</p>
                  <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>{notification.body}</p>
                  <p style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: '0.5rem' }}>
                    {new Date(notification.created_at).toLocaleString()}
                  </p>
                </div>
            ))
          )}
        </div>
      </Drawer>

      <ConfirmModal
        isOpen={isSignOutModalOpen}
        onClose={() => setIsSignOutModalOpen(false)}
        onConfirm={signOut}
        title="Sign Out"
        message="Are you sure you want to sign out?"
        confirmText="Sign Out"
      />
    </>
  );
};
