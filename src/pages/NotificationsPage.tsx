/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, CardSkeleton } from '../components/ui';
import { Modal, ConfirmModal } from '../components/ui/Modal';
import { supabase } from '../lib/supabase';
import { Bell, Check, Plus, Edit2, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useAlert } from '../context/AlertContext';

interface Notification {
  id: string;
  type: string;
  title: string;
  body: string | null;
  is_read: boolean;
  created_at: string;
  metadata: any;
}

export const NotificationsPage: React.FC = () => {
  const { role, user } = useAuth();
  const { showAlert } = useAlert();
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const fetchNotifications = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('notifications')
      .select('id, type, title, body, is_read, created_at, metadata')
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) console.error('Error fetching notifications:', error);
    else setNotifications(data || []);
    setLoading(false);
  };

  useEffect(() => {
    fetchNotifications();
  }, []);

  const markAsRead = async (id: string) => {
    await supabase
      .from('notifications')
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq('id', id);
    fetchNotifications();
  };

  const handleNotificationClick = async (n: Notification) => {
    if (!n.is_read) {
      await markAsRead(n.id);
    }
    if (n.type === 'follow_up_due' || n.type === 'follow_up_overdue') {
      navigate('/follow-ups');
    } else if (n.type === 'lead_assigned' || n.type === 'lead_reassigned' || n.type === 'status_changed') {
      navigate('/leads');
    } else if (n.type === 'whatsapp_message_received' || n.type === 'whatsapp_message_failed' || n.type === 'whatsapp_conversation_assigned') {
      const convId = n.metadata?.conversation_id;
      navigate(convId ? `/whatsapp/inbox?conversation=${convId}` : '/whatsapp/inbox');
    } else if (n.type === 'whatsapp_campaign_completed' || n.type === 'whatsapp_campaign_failed') {
      navigate('/whatsapp/campaigns');
    }
  };

  const markAllRead = async () => {
    await supabase
      .from('notifications')
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq('is_read', false);
    fetchNotifications();
  };

  const executeDelete = async (id: string) => {
    await supabase.from('notifications').delete().eq('id', id);
    fetchNotifications();
  };

  const openEdit = (n: Notification) => {
    setEditId(n.id);
    setTitle(n.title);
    setBody(n.body || '');
    setIsModalOpen(true);
  };

  const openCreate = () => {
    setEditId(null);
    setTitle('');
    setBody('');
    setIsModalOpen(true);
  };

  const handleSave = async () => {
    if (!title || !user) return;
    if (editId) {
      await supabase.from('notifications').update({ title, body }).eq('id', editId);
    } else {
      // Send to all active users in the same organization
      const { data: profile } = await supabase.from('profiles').select('organization_id').eq('id', user.id).single();
      if (profile) {
        const { data: users } = await supabase.from('profiles').select('id').eq('is_active', true).eq('organization_id', profile.organization_id);
        if (users) {
          const notifs = users.map(u => ({
            organization_id: profile.organization_id,
            recipient_id: u.id,
            type: 'system',
            title,
            body,
            metadata: {}
          }));
          const { error } = await supabase.from('notifications').insert(notifs);
          if (error) {
            console.error(error);
            showAlert("Error creating notification: " + error.message, 'Error');
          }
        }
      }
    }
    setIsModalOpen(false);
    fetchNotifications();
  };

  const unreadCount = notifications.filter(n => !n.is_read).length;

  const typeColor = (type: string) => {
    switch (type) {
      case 'lead_assigned': case 'lead_reassigned': return '#3b82f6';
      case 'follow_up_due': case 'follow_up_overdue': return '#ef4444';
      case 'import_completed': return '#10b981';
      case 'status_changed': return '#f59e0b';
      default: return '#8b5cf6';
    }
  };

  return (
    <div>
      <div className="flex justify-between items-center" style={{ marginBottom: '2rem' }}>
        <div>
          <h2>Notifications</h2>
          <p style={{ color: 'var(--text-secondary)' }}>
            {unreadCount > 0 ? `${unreadCount} unread notification${unreadCount !== 1 ? 's' : ''}` : 'All caught up!'}
          </p>
        </div>
        <div className="flex gap-4">
          {unreadCount > 0 && (
            <button className="btn btn-secondary" onClick={markAllRead}>
              <Check size={16} /> Mark All Read
            </button>
          )}
          {role === 'admin' && (
            <button className="btn btn-primary" onClick={openCreate}>
              <Plus size={16} /> Create Announcement
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
        </div>
      ) : notifications.length === 0 ? (
        <Card>
          <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-secondary)' }}>
            <Bell size={48} style={{ marginBottom: '1rem', opacity: 0.3 }} />
            <p>No notifications yet.</p>
          </div>
        </Card>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {notifications.map(n => (
            <Card key={n.id} className={n.is_read ? '' : ''}>
              <div className="flex justify-between items-center">
                <div 
                  className="flex items-center gap-4" 
                  style={{ flex: 1, cursor: 'pointer' }}
                  onClick={() => handleNotificationClick(n)}
                >
                  {!n.is_read && (
                    <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: typeColor(n.type), flexShrink: 0 }} />
                  )}
                  <div style={{ opacity: n.is_read ? 0.6 : 1 }}>
                    <p style={{ fontWeight: n.is_read ? 400 : 600, fontSize: '0.875rem' }}>{n.title}</p>
                    {n.body && <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>{n.body}</p>}
                    <p style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
                      {new Date(n.created_at).toLocaleString()} · {n.type.replace(/_/g, ' ')}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  {!n.is_read && (
                    <button
                      onClick={() => markAsRead(n.id)}
                      style={{ color: 'var(--accent-primary)', fontSize: '0.8rem', fontWeight: 500, flexShrink: 0, background: 'none', border: 'none', cursor: 'pointer' }}
                    >
                      Mark read
                    </button>
                  )}
                  {role === 'admin' && (
                    <>
                      <button onClick={() => openEdit(n)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}>
                        <Edit2 size={16} />
                      </button>
                      <button onClick={() => setDeleteConfirmId(n.id)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--status-lost)' }}>
                        <Trash2 size={16} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title={editId ? "Edit Notification" : "Create Announcement"}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Title</label>
            <input 
              type="text" value={title} onChange={e => setTitle(e.target.value)} 
              style={{ width: '100%', padding: '0.75rem 1rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)', outline: 'none' }} 
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Body</label>
            <textarea 
              value={body} onChange={e => setBody(e.target.value)} rows={3}
              style={{ width: '100%', padding: '0.75rem 1rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)', outline: 'none', resize: 'vertical' }} 
            />
          </div>
          <div className="flex justify-between" style={{ marginTop: '1rem' }}>
            <button className="btn btn-secondary" onClick={() => setIsModalOpen(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={handleSave}>
              {editId ? 'Save Changes' : 'Send Announcement'}
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        isOpen={!!deleteConfirmId}
        onClose={() => setDeleteConfirmId(null)}
        onConfirm={() => { if (deleteConfirmId) executeDelete(deleteConfirmId); }}
        title="Delete Notification"
        message="Are you sure you want to delete this notification?"
        confirmText="Delete"
        isDestructive={true}
      />
    </div>
  );
};
