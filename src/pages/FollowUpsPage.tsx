/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState, useEffect } from 'react';
import { Card, Badge, TableSkeleton, Select, DatePicker } from '../components/ui';
import { Modal } from '../components/ui/Modal';
import { useAuth } from '../context/AuthContext';
import { useAlert } from '../context/AlertContext';
import { NoDataDisplay } from '../components/ui/NoDataDisplay';
import { Dropdown } from '../components/ui/Dropdown';
import { supabase } from '../lib/supabase';
import { AlertTriangle, CheckCircle, Clock, Edit2, XCircle, MoreVertical, ArrowUp, ArrowDown, ArrowUpDown } from 'lucide-react';

interface FollowUp {
  id: string;
  title: string;
  notes: string | null;
  due_at: string;
  status: string;
  completed_at: string | null;
  created_at: string;
  lead: { id: string, full_name: string, status: string } | null;
  assigned_profile: { full_name: string } | null;
}

export const FollowUpsPage: React.FC = () => {
  const { role, user } = useAuth();
  const { showAlert } = useAlert();
  const [followUps, setFollowUps] = useState<FollowUp[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState<string>('all');
  
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [createLeadId, setCreateLeadId] = useState('');
  const [createTitle, setCreateTitle] = useState('');
  const [createNotes, setCreateNotes] = useState('');
  const [createDate, setCreateDate] = useState('');
  const [myLeads, setMyLeads] = useState<{value: string, label: string}[]>([]);
  
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingFollowUpId, setEditingFollowUpId] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editDate, setEditDate] = useState('');

  const fetchFollowUps = async () => {
    setLoading(true);

    const { data, error } = await supabase
      .from('follow_ups')
      .select(`
        id, title, notes, due_at, status, completed_at, created_at,
        leads!follow_ups_lead_id_fkey ( id, full_name, status ),
        profiles!follow_ups_assigned_to_fkey ( full_name )
      `)
      .order('due_at', { ascending: true });

    if (error) {
      console.error('Error fetching follow-ups:', error);
    } else {
      const mapped = (data || []).map((f: any) => ({
        ...f,
        lead: f.leads,
        assigned_profile: f.profiles,
      }));
      setFollowUps(mapped);
    }
    setLoading(false);
  };

  const fetchMyLeads = async () => {
    if (!user) return;
    if (role === 'admin' || role === 'manager') {
      const { data } = await supabase
        .from('leads')
        .select('id, full_name')
        .is('archived_at', null)
        .order('full_name', { ascending: true });
      if (data) {
        setMyLeads(data.map((l: any) => ({ value: l.id, label: l.full_name })));
      }
    } else {
      const { data } = await supabase
        .from('lead_assignments')
        .select(`lead_id, leads!inner(full_name, archived_at)`)
        .eq('assigned_to', user.id)
        .eq('status', 'active')
        .is('leads.archived_at', null);
      
      if (data) {
        setMyLeads(data.map((a: any) => ({ value: a.lead_id, label: a.leads.full_name })));
      }
    }
  };

  useEffect(() => {
    fetchFollowUps();
    fetchMyLeads();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, role]);

  const completeFollowUp = async (id: string) => {
    const { error } = await supabase
      .from('follow_ups')
      .update({ status: 'completed', completed_at: new Date().toISOString() })
      .eq('id', id);
    if (error) console.error('Error completing follow-up:', error);
    else fetchFollowUps();
  };

  const cancelFollowUp = async (id: string) => {
    const { error } = await supabase
      .from('follow_ups')
      .update({ status: 'cancelled', cancelled_at: new Date().toISOString() })
      .eq('id', id);
    if (error) showAlert(error.message, 'Error');
    else {
      showAlert('Follow-up cancelled', 'Success');
      fetchFollowUps();
    }
  };

  const openEditModal = (f: FollowUp) => {
    setEditingFollowUpId(f.id);
    setEditTitle(f.title);
    setEditNotes(f.notes || '');
    setEditDate(f.due_at);
    setIsEditModalOpen(true);
  };

  const handleUpdateFollowUp = async () => {
    if (!editTitle || !editDate) {
      showAlert('Title and due date are required', 'Validation Error');
      return;
    }
    const { error } = await supabase
      .from('follow_ups')
      .update({ title: editTitle, notes: editNotes, due_at: new Date(editDate).toISOString() })
      .eq('id', editingFollowUpId);
      
    if (error) {
      showAlert(error.message, 'Error');
    } else {
      showAlert('Follow-up updated successfully', 'Success');
      setIsEditModalOpen(false);
      fetchFollowUps();
    }
  };

  const handleCreateFollowUp = async () => {
    if (!createTitle || !createDate || !createLeadId || !user) {
      showAlert('Lead, title, and due date are required', 'Validation Error');
      return;
    }
    
    const { data: leadData } = await supabase.from('leads').select('organization_id').eq('id', createLeadId).single();
    
    // Check if lead has an active assignment
    const { data: activeAssign } = await supabase
      .from('lead_assignments')
      .select('assigned_to')
      .eq('lead_id', createLeadId)
      .eq('status', 'active')
      .maybeSingle();

    const targetAssignee = (role === 'admin' || role === 'manager') 
      ? (activeAssign?.assigned_to || user.id) 
      : user.id;

    const { error } = await supabase.from('follow_ups').insert({
      lead_id: createLeadId,
      organization_id: leadData?.organization_id,
      assigned_to: targetAssignee,
      created_by: user.id,
      title: createTitle,
      due_at: new Date(createDate).toISOString(),
      notes: createNotes
    });
    
    if (error) {
      showAlert(error.message, 'Error');
    } else {
      showAlert('Follow-up created successfully', 'Success');
      setIsCreateModalOpen(false);
      setCreateTitle('');
      setCreateNotes('');
      setCreateDate('');
      setCreateLeadId('');
      fetchFollowUps();
    }
  };

  const handleLeadStatusChange = async (leadId: string | undefined, newStatus: string) => {
    if (!leadId || !user) return;
    const { error } = await supabase.rpc('update_lead_status', {
      p_lead_id: leadId,
      p_new_status: newStatus,
      p_changed_by: user.id,
      p_notes: ''
    });
    
    if (error) {
      showAlert(error.message, 'Error');
    } else {
      showAlert('Lead status updated successfully', 'Success');
      fetchFollowUps();
    }
  };

  const filtered = followUps.filter(f =>
    filterStatus === 'all' || f.status === filterStatus
  );

  type SortField = 'title' | 'leadName' | 'assignedTo' | 'due_at' | 'status';
  const [sortField, setSortField] = useState<SortField>('due_at');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  const sortedFollowUps = [...filtered].sort((a, b) => {
    let aVal: any = (a as any)[sortField];
    let bVal: any = (b as any)[sortField];
    
    if (sortField === 'due_at') {
      aVal = new Date(a.due_at).getTime();
      bVal = new Date(b.due_at).getTime();
    } else if (sortField === 'leadName') {
      aVal = a.lead?.full_name || '';
      bVal = b.lead?.full_name || '';
    } else if (sortField === 'assignedTo') {
      aVal = a.assigned_profile?.full_name || '';
      bVal = b.assigned_profile?.full_name || '';
    }
    
    if (aVal < bVal) return sortDirection === 'asc' ? -1 : 1;
    if (aVal > bVal) return sortDirection === 'asc' ? 1 : -1;
    return 0;
  });

  const renderSortHeader = (field: SortField, label: string) => (
    <th 
      key={field}
      onClick={() => handleSort(field)} 
      style={{ cursor: 'pointer', userSelect: 'none' }}
    >
      <div className="flex items-center gap-1">
        {label}
        {sortField === field ? (
          sortDirection === 'asc' ? <ArrowUp size={14} color="var(--accent-primary)" /> : <ArrowDown size={14} color="var(--accent-primary)" />
        ) : (
          <ArrowUpDown size={14} color="var(--text-secondary)" style={{ opacity: 0.3 }} />
        )}
      </div>
    </th>
  );

  const counts = {
    pending: followUps.filter(f => f.status === 'pending').length,
    overdue: followUps.filter(f => f.status === 'overdue').length,
    completed: followUps.filter(f => f.status === 'completed').length,
  };

  const isOverdue = (f: FollowUp) => new Date(f.due_at) < new Date() && f.status === 'pending';

  return (
    <div>
      <div className="flex justify-between items-center" style={{ marginBottom: '2rem' }}>
        <div>
          <h2>{role === 'lead_executive' ? 'My Follow-ups' : 'Follow-ups'}</h2>
          <p style={{ color: 'var(--text-secondary)' }}>
            {followUps.length} total follow-ups
          </p>
        </div>
        <div className="flex gap-4">
          <button className="btn btn-primary" onClick={() => setIsCreateModalOpen(true)}>
            Create Follow-up
          </button>
        </div>
      </div>

      {/* Summary cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '1rem', marginBottom: '1.5rem' }}>
        <Card>
          <div className="flex items-center gap-4">
            <div style={{ width: '40px', height: '40px', borderRadius: 'var(--radius-md)', backgroundColor: 'rgba(59, 130, 246, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Clock size={20} color="#3b82f6" />
            </div>
            <div>
              <p style={{ fontSize: '1.5rem', fontWeight: 700 }}>{counts.pending}</p>
              <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Pending</p>
            </div>
          </div>
        </Card>
        <Card>
          <div className="flex items-center gap-4">
            <div style={{ width: '40px', height: '40px', borderRadius: 'var(--radius-md)', backgroundColor: 'rgba(239, 68, 68, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <AlertTriangle size={20} color="#ef4444" />
            </div>
            <div>
              <p style={{ fontSize: '1.5rem', fontWeight: 700 }}>{counts.overdue}</p>
              <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Overdue</p>
            </div>
          </div>
        </Card>
        <Card>
          <div className="flex items-center gap-4">
            <div style={{ width: '40px', height: '40px', borderRadius: 'var(--radius-md)', backgroundColor: 'rgba(16, 185, 129, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <CheckCircle size={20} color="#10b981" />
            </div>
            <div>
              <p style={{ fontSize: '1.5rem', fontWeight: 700 }}>{counts.completed}</p>
              <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Completed</p>
            </div>
          </div>
        </Card>
      </div>

      {/* Filter */}
      <div className="flex gap-2" style={{ marginBottom: '1.5rem' }}>
        {['all', 'pending', 'overdue', 'completed', 'cancelled'].map(s => (
          <button
            key={s}
            onClick={() => setFilterStatus(s)}
            className={filterStatus === s ? 'btn btn-primary' : 'btn btn-secondary'}
            style={{ textTransform: 'capitalize' }}
          >
            {s === 'all' ? 'All' : s}
          </button>
        ))}
      </div>

      <Card>
        <div className="table-container" style={{ overflow: 'visible' }}>
          {loading ? (
            <TableSkeleton rows={5} columns={6} />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  {renderSortHeader('title', 'Title')}
                  {renderSortHeader('leadName', 'Lead')}
                  {role !== 'lead_executive' && renderSortHeader('assignedTo', 'Assigned To')}
                  <th>Lead Status</th>
                  {renderSortHeader('due_at', 'Due Date')}
                  {renderSortHeader('status', 'Follow-up Status')}
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {sortedFollowUps.map(f => (
                  <tr key={f.id}>
                    <td style={{ fontWeight: 500 }}>{f.title}</td>
                    <td style={{ color: 'var(--text-secondary)' }}>{f.lead?.full_name || '—'}</td>
                    {role !== 'lead_executive' && (
                      <td style={{ color: 'var(--text-secondary)' }}>{f.assigned_profile?.full_name || '—'}</td>
                    )}
                    <td>
                      {f.lead ? (
                        <div style={{ width: '130px' }}>
                            <Select
                              value={f.lead.status || 'new'}
                              onChange={(v) => handleLeadStatusChange(f.lead?.id, v as string)}
                              options={[
                                { value: 'new', label: 'New' },
                                { value: 'contacted', label: 'Contacted' },
                                { value: 'not_connected', label: 'Not Connected' },
                                { value: 'unreachable', label: 'Unreachable' },
                                { value: 'interested', label: 'Interested' },
                                { value: 'follow_up', label: 'Follow Up' },
                                { value: 'qualified', label: 'Qualified' },
                                { value: 'converted', label: 'Converted' },
                                { value: 'not_interested', label: 'Not Interested' },
                                { value: 'invalid', label: 'Invalid' },
                                { value: 'on_hold', label: 'On Hold' },
                                { value: 'lost', label: 'Lost' }
                              ]}
                              style={{ padding: '0.25rem 0', fontSize: '0.75rem' }}
                            />
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      <span style={{
                        color: isOverdue(f) ? 'var(--status-lost)' : 'var(--text-secondary)',
                        fontWeight: isOverdue(f) ? 600 : 400,
                      }}>
                        {new Date(f.due_at).toLocaleString()}
                        {isOverdue(f) && ' (Overdue)'}
                      </span>
                    </td>
                    <td><Badge status={f.status} /></td>
                    <td>
                      <div className="flex justify-end">
                        {(f.status === 'pending' || f.status === 'overdue') && (
                          <Dropdown
                            align="right"
                            trigger={
                              <button className="btn btn-secondary" style={{ padding: '0.25rem', border: 'none' }}>
                                <MoreVertical size={16} />
                              </button>
                            }
                            items={[
                              { label: 'Complete', icon: <CheckCircle size={14} />, onClick: () => completeFollowUp(f.id) },
                              { label: 'Edit', icon: <Edit2 size={14} />, onClick: () => openEditModal(f) },
                              { label: 'Cancel', icon: <XCircle size={14} />, danger: true, onClick: () => cancelFollowUp(f.id) }
                            ]}
                          />
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {sortedFollowUps.length === 0 && (
                  <tr>
                    <td colSpan={role !== 'lead_executive' ? 7 : 6} style={{ padding: 0 }}>
                      <NoDataDisplay message="No follow-ups found" />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </Card>

      <Modal isOpen={isEditModalOpen} onClose={() => setIsEditModalOpen(false)} title="Edit Follow-up">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Title</label>
            <input 
              type="text" 
              value={editTitle} 
              onChange={e => setEditTitle(e.target.value)} 
              style={{ width: '100%', padding: '0.75rem 1rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)', outline: 'none' }} 
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Due Date</label>
            <DatePicker 
              value={editDate} 
              onChange={setEditDate} 
              placeholder="Select date & time" 
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Notes</label>
            <textarea 
              value={editNotes} 
              onChange={e => setEditNotes(e.target.value)} 
              rows={4} 
              style={{ width: '100%', padding: '0.75rem 1rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)', outline: 'none', resize: 'vertical' }} 
            />
          </div>
          <div className="flex justify-between" style={{ marginTop: '1rem' }}>
            <button className="btn btn-secondary" onClick={() => setIsEditModalOpen(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={handleUpdateFollowUp}>Save Changes</button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={isCreateModalOpen} onClose={() => setIsCreateModalOpen(false)} title="Create Follow-up">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Lead *</label>
            <Select
              value={createLeadId}
              onChange={v => setCreateLeadId(v as string)}
              placeholder="Select a lead..."
              options={myLeads}
              style={{ padding: '0.25rem 0' }}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Title *</label>
            <input 
              type="text" 
              value={createTitle} 
              onChange={e => setCreateTitle(e.target.value)} 
              style={{ width: '100%', padding: '0.75rem 1rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)', outline: 'none' }} 
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Due Date *</label>
            <DatePicker 
              value={createDate} 
              onChange={setCreateDate} 
              placeholder="Select date & time" 
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Notes</label>
            <textarea 
              value={createNotes} 
              onChange={e => setCreateNotes(e.target.value)} 
              rows={4} 
              style={{ width: '100%', padding: '0.75rem 1rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)', outline: 'none', resize: 'vertical' }} 
            />
          </div>
          <div className="flex justify-between" style={{ marginTop: '1rem' }}>
            <button className="btn btn-secondary" onClick={() => setIsCreateModalOpen(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={handleCreateFollowUp}>Create</button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
