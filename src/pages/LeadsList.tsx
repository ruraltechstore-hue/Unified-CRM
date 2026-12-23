
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState, useEffect } from 'react';
import { Card, Badge, Select, Pagination, DatePicker, TableSkeleton } from '../components/ui';
import { Modal, ConfirmModal } from '../components/ui/Modal';
import { Drawer } from '../components/ui/Drawer';
import { NoDataDisplay } from '../components/ui/NoDataDisplay';
import { Dropdown } from '../components/ui/Dropdown';
import { LeadWhatsAppSection } from '../components/whatsapp/LeadWhatsAppSection';
import { useAuth } from '../context/AuthContext';
import { useAlert } from '../context/AlertContext';
import { Download, Plus, ChevronDown, ArrowUp, ArrowDown, ArrowUpDown } from 'lucide-react';
import { supabase } from '../lib/supabase';
import Papa from 'papaparse';

const validateCsvRow = (row: any, map: Record<string, string>) => {
  const email = map.email ? row[map.email] : null;
  const phone = map.phone ? row[map.phone] : null;
  
  const emailValid = !email || /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/i.test(email.trim());
  const phoneValid = !phone || /^\+?[0-9\s-()]{7,20}$/.test(phone.trim());
  const hasContact = (email && email.trim() !== '') || (phone && phone.trim() !== '');

  if (!hasContact) return "Missing email or phone";
  if (!emailValid) return "Invalid email format";
  if (!phoneValid) return "Invalid phone format";
  
  return null; // null means valid
};

export const LeadsList: React.FC = () => {
  const { role, branchId, user } = useAuth();
  const { showAlert } = useAlert();
  const [leads, setLeads] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  
  // UI States
  const [isAddLeadOpen, setIsAddLeadOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [selectedLeadDetails, setSelectedLeadDetails] = useState<any>(null);
  
  // Form States
  const [newLeadName, setNewLeadName] = useState('');
  const [newLeadEmail, setNewLeadEmail] = useState('');
  const [newLeadPhone, setNewLeadPhone] = useState('');
  const [newLeadCompany, setNewLeadCompany] = useState('');
  const [newLeadLocation, setNewLeadLocation] = useState('');
  const [newLeadCategory, setNewLeadCategory] = useState('');
  const [newLeadPriority, setNewLeadPriority] = useState('medium');
  const [newLeadNotes, setNewLeadNotes] = useState('');
  const [selectedTeam, setSelectedTeam] = useState('');
  const [teamsList, setTeamsList] = useState<any[]>([]);
  const [isCreatingLead, setIsCreatingLead] = useState(false);

  // CSV Import States
  const [csvData, setCsvData] = useState<any[]>([]);
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [columnMap, setColumnMap] = useState<Record<string, string>>({
    full_name: '', email: '', phone: '', company_name: '', location: '', category: ''
  });
  const [selectedCsvRows, setSelectedCsvRows] = useState<number[]>([]);
  const [isImporting, setIsImporting] = useState(false);
  const [importStep, setImportStep] = useState<1|2|3>(1);
  const [distributeEvenly, setDistributeEvenly] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState(role === 'lead_executive' ? 'new' : '');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [assignmentFilter, setAssignmentFilter] = useState('unassigned');
  const [teamFilter, setTeamFilter] = useState('all');
  const [managerExecutives, setManagerExecutives] = useState<any[]>([]);
  const [selectedLeads, setSelectedLeads] = useState<string[]>([]);
  const [newFollowUpDate, setNewFollowUpDate] = useState('');
  
  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;
  
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter, priorityFilter, assignmentFilter]);
  
  // Bulk Action States
  const [isBulkAssignOpen, setIsBulkAssignOpen] = useState(false);
  const [executives, setExecutives] = useState<any[]>([]);
  const [bulkAssignExec, setBulkAssignExec] = useState('');
  
  const [isBulkPriorityOpen, setIsBulkPriorityOpen] = useState(false);
  const [bulkPriority, setBulkPriority] = useState('medium');
  
  const [isBulkTeamAssignOpen, setIsBulkTeamAssignOpen] = useState(false);
  const [bulkAssignTeam, setBulkAssignTeam] = useState('');

  const [isScheduleFollowUpOpen, setIsScheduleFollowUpOpen] = useState(false);
  const [followUpDate, setFollowUpDate] = useState('');
  const [followUpNotes, setFollowUpNotes] = useState('');
  
  const [dynamicSelectCount, setDynamicSelectCount] = useState(10);
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = useState(false);

  type SortField = 'name' | 'teamName' | 'contact' | 'status' | 'priority' | 'assignedTo' | 'lastInteraction';
  const [sortField, setSortField] = useState<SortField>('lastInteraction');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  const fetchLeads = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('leads')
      .select(`
        id, full_name, email, phone, company_name, location, category, status, priority, updated_at, notes, team_id,
        teams ( name ),
        lead_assignments!left (
          status,
          assigned_to,
          profiles!lead_assignments_assigned_to_fkey ( full_name )
        )
      `)
      .is('archived_at', null)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Error fetching leads:', error);
    } else if (data) {
      const formattedLeads = data.map((l: any) => {
        const activeAssignment = l.lead_assignments?.find((a: any) => a.status === 'active');
        const assignedName = activeAssignment?.profiles?.full_name || 'Unassigned';
        
        return {
          id: l.id,
          name: l.full_name,
          email: l.email || '',
          phone: l.phone || '',
          contact: l.phone || l.email || 'No contact info',
          status: l.status,
          priority: l.priority,
          assignedTo: assignedName,
          team_id: l.team_id,
          teamName: l.teams?.name || 'Unassigned',
          company: l.company_name || 'N/A',
          location: l.location || 'N/A',
          category: l.category || 'N/A',
          updated_at: l.updated_at,
          lastInteraction: new Date(l.updated_at).toLocaleDateString(),
          notes: l.notes || ''
        };
      });
      setLeads(formattedLeads);
    }
    setLoading(false);
  };

  const handleCreateLead = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!newLeadName || (!newLeadEmail && !newLeadPhone) || !user || !selectedTeam) {
      showAlert("Name, Team, and either Email or Phone are required.", 'Validation Error');
      return;
    }
    setIsCreatingLead(true);
    const { data: profile } = await supabase.from('profiles').select('organization_id').eq('id', user.id).single();
    
    if (profile?.organization_id) {
      const selectedTeamData = teamsList.find(t => t.id === selectedTeam);
      const { error } = await supabase.from('leads').insert({
        organization_id: profile.organization_id,
        branch_id: selectedTeamData?.branch_id,
        team_id: selectedTeam,
        created_by: user.id,
        full_name: newLeadName,
        email: newLeadEmail || null,
        phone: newLeadPhone || null,
        company_name: newLeadCompany || null,
        location: newLeadLocation || null,
        category: newLeadCategory || null,
        priority: newLeadPriority,
        notes: newLeadNotes || null,
        source: 'manual',
        status: 'new'
      });
      
      if (!error) {
        setIsAddLeadOpen(false);
        setNewLeadName(''); setNewLeadEmail(''); setNewLeadPhone(''); setNewLeadCompany('');
        setNewLeadLocation(''); setNewLeadCategory(''); setNewLeadPriority('medium'); setNewLeadNotes(''); setSelectedTeam('');
        fetchLeads();
      } else {
        showAlert(error.message, 'Error');
      }
    }
    setIsCreatingLead(false);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      Papa.parse(file, {
        header: true,
        skipEmptyLines: true,
        complete: (results) => {
          setCsvHeaders(results.meta.fields || []);
          setCsvData(results.data);
          setSelectedCsvRows(results.data.map((_, i) => i)); // select all
          setImportStep(2);
        }
      });
    }
  };

  const executeImport = async () => {
    if (!selectedTeam) {
      showAlert("Please select a Product/Team for the imported leads.", 'Validation Error');
      return;
    }
    const { data: { user } } = await supabase.auth.getUser();
    const { data: profile } = await supabase.from('profiles').select('organization_id').eq('id', user?.id).single();
    if (!profile?.organization_id) return;
    
    setIsImporting(true);
    const selectedTeamData = teamsList.find(t => t.id === selectedTeam);
    const rowsToImport = csvData.filter((_, i) => selectedCsvRows.includes(i)).map(row => {
      return {
        organization_id: profile.organization_id,
        branch_id: selectedTeamData?.branch_id,
        team_id: selectedTeam,
        created_by: user?.id,
        source: 'csv_import',
        status: 'new',
        full_name: row[columnMap.full_name] || 'Unknown',
        email: columnMap.email ? row[columnMap.email] : null,
        phone: columnMap.phone ? row[columnMap.phone] : null,
        company_name: columnMap.company_name ? row[columnMap.company_name] : null,
        location: columnMap.location ? row[columnMap.location] : null,
        category: columnMap.category ? row[columnMap.category] : null,
      };
    }).filter(row => row.email || row.phone); // enforce db constraint
    
    if (rowsToImport.length > 0) {
      const { data: insertedLeads, error } = await supabase.from('leads').insert(rowsToImport).select('id');
      if (!error && insertedLeads) {
        if (distributeEvenly) {
          const { data: teamMembers } = await supabase
            .from('team_members')
            .select('profile_id')
            .eq('team_id', selectedTeam)
            .eq('status', 'active');
            
          if (teamMembers && teamMembers.length > 0) {
            const memberIds = teamMembers.map(tm => tm.profile_id);
            const assignments = insertedLeads.map((lead, index) => ({
              lead_id: lead.id,
              assigned_to: memberIds[index % memberIds.length],
              assigned_by: user?.id,
              status: 'active'
            }));
            await supabase.from('lead_assignments').insert(assignments);
          }
        }
        setIsImportOpen(false);
        setImportStep(1);
        setDistributeEvenly(false);
        fetchLeads();
      } else {
        showAlert("Import failed: " + (error?.message || 'Unknown error'), 'Error');
      }
    } else {
      showAlert("No valid rows to import. (Each lead must have an email or phone number)", 'Validation Error');
    }
    setIsImporting(false);
  };

  useEffect(() => {
    fetchLeads();
    const fetchManagerExecs = async () => {
      if (role === 'manager' || role === 'admin') {
        let q = supabase.from('profiles').select('id, full_name').eq('role', 'lead_executive');
        if (role === 'manager' && branchId) {
          q = q.eq('branch_id', branchId);
        }
        const { data } = await q;
        setManagerExecutives(data || []);
      }
    };
    const fetchTeamsList = async () => {
      let q = supabase.from('teams').select('id, name, branch_id');
      if (role === 'manager' && branchId) {
        q = q.eq('branch_id', branchId);
      }
      const { data } = await q;
      setTeamsList(data || []);
    };
    fetchManagerExecs();
    fetchTeamsList();
  }, [role, branchId]);

  const handleStatusChange = async (leadId: string, newStatus: string) => {
    if (newStatus === 'follow_up') {
      setIsScheduleFollowUpOpen(true);
      return;
    }
    
    if (!user) return;
    
    const { error } = await supabase.rpc('update_lead_status', {
      p_lead_id: leadId,
      p_new_status: newStatus,
      p_changed_by: user.id,
      p_notes: ''
    });
    
    if (error) {
      showAlert('Error updating status: ' + error.message, 'Error');
    } else {
      setSelectedLeadDetails((prev: any) => prev ? { ...prev, status: newStatus } : null);
      setLeads((prev) => prev.map(l => l.id === leadId ? { ...l, status: newStatus } : l));
    }
  };

  const handleReassignLead = async (leadId: string, newAssigneeId: string) => {
    if (!user) return;
    
    const { error } = await supabase.rpc('assign_lead', {
      p_lead_id: leadId,
      p_assigned_to: newAssigneeId || null,
      p_assigned_by: user.id,
      p_team_id: null,
      p_notes: 'Reassigned via leads list'
    });
      
    if (error) {
      showAlert('Error reassigning lead: ' + error.message, 'Error');
      return;
    }
    
    showAlert('Lead reassigned successfully!', 'Success');
    const assignedName = newAssigneeId ? (managerExecutives.find(m => m.id === newAssigneeId)?.full_name || 'Assigned') : 'Unassigned';
    setSelectedLeadDetails((prev: any) => prev ? { ...prev, assignedTo: assignedName } : null);
    setLeads((prev) => prev.map(l => l.id === leadId ? { ...l, assignedTo: assignedName } : l));
  };

  const scheduleModalFollowUp = async () => {
    if (!selectedLeadDetails || !user) return;
    
    // get org id
    const { data: leadData } = await supabase.from('leads').select('organization_id').eq('id', selectedLeadDetails.id).single();
    if (!leadData) return;

    const { error } = await supabase.from('follow_ups').insert({
      lead_id: selectedLeadDetails.id,
      organization_id: leadData.organization_id,
      assigned_to: user.id,
      created_by: user.id,
      title: 'Follow up',
      due_at: new Date(followUpDate).toISOString(),
      notes: followUpNotes || 'Scheduled from leads list'
    });
    
    if (error) {
      showAlert('Error scheduling follow up: ' + error.message, 'Error');
    } else {
      await supabase.rpc('update_lead_status', {
        p_lead_id: selectedLeadDetails.id,
        p_new_status: 'follow_up',
        p_changed_by: user.id,
        p_notes: 'Follow up scheduled'
      });
      setSelectedLeadDetails((prev: any) => prev ? { ...prev, status: 'follow_up' } : null);
      setLeads((prev) => prev.map(l => l.id === selectedLeadDetails.id ? { ...l, status: 'follow_up' } : l));

      showAlert('Follow up scheduled successfully', 'Success');
      setIsScheduleFollowUpOpen(false);
      setFollowUpDate('');
      setFollowUpNotes('');
    }
  };

  const handleSaveNote = async (leadId: string, noteText: string) => {
    const { error } = await supabase
      .from('leads')
      .update({ notes: noteText })
      .eq('id', leadId);
    
    if (error) {
      showAlert('Error updating note: ' + error.message, 'Error');
    } else {
      setSelectedLeadDetails((prev: any) => prev ? { ...prev, notes: noteText } : null);
      setLeads((prev) => prev.map(l => l.id === leadId ? { ...l, notes: noteText } : l));
      showAlert('Note saved successfully!', 'Success');
    }
  };

  const handleScheduleFollowUp = async (leadId: string) => {
    if (!newFollowUpDate) return showAlert('Please select a date and time.', 'Error');
    
    const scheduledDate = new Date(newFollowUpDate);
    if (scheduledDate <= new Date()) {
      return showAlert('Follow-up time must be in the future.', 'Validation Error');
    }

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    
    const { data: profile } = await supabase.from('profiles').select('organization_id').eq('id', user.id).single();
    
    const { error } = await supabase.from('follow_ups').insert({
      organization_id: profile?.organization_id,
      title: 'Follow up with ' + (leads.find(l => l.id === leadId)?.name || 'lead'),
      lead_id: leadId,
      assigned_to: user.id,
      created_by: user.id,
      due_at: scheduledDate.toISOString(),
      status: 'pending'
    });
    
    if (error) {
      showAlert('Error scheduling follow-up: ' + error.message, 'Error');
    } else {
      setNewFollowUpDate('');
      showAlert('Follow-up scheduled successfully!', 'Success');
    }
  };

  const handleBulkDelete = async () => {
    if (selectedLeads.length === 0) return showAlert("Select leads first", 'Info');
    setShowBulkDeleteConfirm(true);
  };

  const executeBulkDelete = async () => {
    await supabase.from('leads').update({ archived_at: new Date().toISOString() }).in('id', selectedLeads);
    setSelectedLeads([]);
    fetchLeads();
  };

  const openBulkAssign = async () => {
    if (selectedLeads.length === 0) return showAlert("Select leads first", 'Info');
    setIsBulkAssignOpen(true);
    const { data } = await supabase
      .from('profiles')
      .select(`
        id, full_name,
        team_members(status, teams(name))
      `)
      .eq('role', 'lead_executive');
      
    // Group them
    const grouped: Record<string, any[]> = { 'Unassigned / Multiple Teams': [] };
    
    data?.forEach(prof => {
      const activeTeams = (prof.team_members as any[]).filter((tm: any) => tm.status === 'active');
      if (activeTeams.length === 1) {
        const teamName = activeTeams[0].teams.name;
        if (!grouped[teamName]) grouped[teamName] = [];
        grouped[teamName].push(prof);
      } else {
        grouped['Unassigned / Multiple Teams'].push(prof);
      }
    });
    
    setExecutives(Object.entries(grouped).filter(([, arr]) => arr.length > 0));
  };

  const executeBulkAssign = async () => {
    if (!bulkAssignExec || selectedLeads.length === 0) return;
    const { data: { user } } = await supabase.auth.getUser();
    
    const { error } = await supabase.rpc('bulk_assign_leads', {
      p_lead_ids: selectedLeads,
      p_assigned_to: bulkAssignExec,
      p_assigned_by: user?.id,
      p_team_id: null,
      p_notes: 'Bulk assigned'
    });

    if (error) {
      showAlert('Bulk assignment error: ' + error.message, 'Error');
      return;
    }

    showAlert(`Successfully assigned ${selectedLeads.length} leads!`, 'Success');
    setIsBulkAssignOpen(false);
    setSelectedLeads([]);
    fetchLeads();
  };

  const executeBulkPriority = async () => {
    if (selectedLeads.length === 0) return showAlert("Select leads first", 'Info');
    await supabase.from('leads').update({ priority: bulkPriority }).in('id', selectedLeads);
    setIsBulkPriorityOpen(false);
    setSelectedLeads([]);
    fetchLeads();
  };

  const executeBulkTeamAssign = async () => {
    if (selectedLeads.length === 0) return showAlert("Select leads first", 'Info');
    if (!bulkAssignTeam) return;
    
    const { data: { user } } = await supabase.auth.getUser();
    
    // Update team_id on leads
    await supabase.from('leads').update({ team_id: bulkAssignTeam }).in('id', selectedLeads);
    
    // Distribute evenly among active team members
    const { data: teamMembers } = await supabase
      .from('team_members')
      .select('profile_id')
      .eq('team_id', bulkAssignTeam)
      .eq('status', 'active');
      
    if (teamMembers && teamMembers.length > 0) {
      const memberIds = teamMembers.map(tm => tm.profile_id);
      for (let i = 0; i < selectedLeads.length; i++) {
        await supabase.rpc('assign_lead', {
          p_lead_id: selectedLeads[i],
          p_assigned_to: memberIds[i % memberIds.length],
          p_assigned_by: user?.id,
          p_team_id: bulkAssignTeam,
          p_notes: 'Distributed via team bulk assignment'
        });
      }
    } else {
      // If team has no active members, unassign active leads to team level
      for (let i = 0; i < selectedLeads.length; i++) {
        await supabase.rpc('assign_lead', {
          p_lead_id: selectedLeads[i],
          p_assigned_to: null,
          p_assigned_by: user?.id,
          p_team_id: bulkAssignTeam,
          p_notes: 'Assigned to team without members'
        });
      }
    }
    
    showAlert(`Assigned ${selectedLeads.length} leads to team!`, 'Success');
    setIsBulkTeamAssignOpen(false);
    setBulkAssignTeam('');
    setSelectedLeads([]);
    fetchLeads();
  };

  const filteredLeads = leads.filter(l => 
    (!searchQuery || l.name.toLowerCase().includes(searchQuery.toLowerCase()) || l.contact.toLowerCase().includes(searchQuery.toLowerCase())) &&
    (!statusFilter || l.status === statusFilter) &&
    (!priorityFilter || l.priority === priorityFilter) &&
    (teamFilter === 'all' || l.teamName === teamFilter) &&
    (role === 'lead_executive'
      || assignmentFilter === 'all' 
      || (assignmentFilter === 'unassigned' && l.assignedTo === 'Unassigned') 
      || (assignmentFilter === 'assigned' && l.assignedTo !== 'Unassigned')
      || (assignmentFilter !== 'all' && assignmentFilter !== 'unassigned' && assignmentFilter !== 'assigned' && l.assignedTo === assignmentFilter)
    )
  );

  const sortedLeads = [...filteredLeads].sort((a, b) => {
    let aVal = a[sortField];
    let bVal = b[sortField];
    
    if (sortField === 'priority') {
      const p: Record<string, number> = { urgent: 4, high: 3, medium: 2, low: 1 };
      aVal = p[a.priority as keyof typeof p] || 0;
      bVal = p[b.priority as keyof typeof p] || 0;
    } else if (sortField === 'lastInteraction') {
      aVal = a.updated_at ? new Date(a.updated_at).getTime() : 0;
      bVal = b.updated_at ? new Date(b.updated_at).getTime() : 0;
    }
    
    if (aVal < bVal) return sortDirection === 'asc' ? -1 : 1;
    if (aVal > bVal) return sortDirection === 'asc' ? 1 : -1;
    return 0;
  });

  const paginatedLeads = sortedLeads.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  );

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

  return (
    <div>
      <div className="flex justify-between items-center" style={{ marginBottom: '2rem' }}>
        <div>
          <h2>{role === 'lead_executive' ? 'My Assigned Leads' : 'Leads Management'}</h2>
          <p style={{ color: 'var(--text-secondary)' }}>
            {role === 'lead_executive' ? 'View and manage the leads assigned to you.' : 'View and manage your CRM leads.'}
          </p>
        </div>
        <div className="flex gap-4">
          {(role === 'manager' || role === 'admin') && (
            <>
              <button className="btn btn-secondary" onClick={() => setIsImportOpen(true)}>
                <Download size={16} /> Import CSV
              </button>
              <button className="btn btn-primary" onClick={() => setIsAddLeadOpen(true)}>
                <Plus size={16} /> Add Lead
              </button>
            </>
          )}
        </div>
      </div>

      <Card>
        <div className="flex justify-between items-center" style={{ marginBottom: '1.5rem' }}>
          <div className="flex gap-4">
            <div className="header-search" style={{ width: '250px', backgroundColor: 'var(--bg-card-secondary)', borderColor: 'var(--border)' }}>
              <input type="text" placeholder="Search leads..." style={{ color: 'var(--text-primary)' }} value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
            </div>
            
            {role !== 'lead_executive' && (
              <Dropdown 
                trigger={<button className="btn btn-secondary" style={{textTransform: 'capitalize'}}>Assign: {assignmentFilter.length > 20 ? assignmentFilter.substring(0, 15) + '...' : assignmentFilter} <ChevronDown size={16} /></button>}
                align="left"
                items={[
                  { label: 'Unassigned Leads', onClick: () => setAssignmentFilter('unassigned') },
                  { label: 'Assigned Leads', onClick: () => setAssignmentFilter('assigned') },
                  { label: 'All Leads', onClick: () => setAssignmentFilter('all') },
                  ...((role === 'manager' || role === 'admin') && managerExecutives.length > 0 ? [{ label: '--- Executives ---', onClick: () => {} }] : []),
                  ...(managerExecutives.map(exec => ({
                    label: exec.full_name,
                    onClick: () => setAssignmentFilter(exec.full_name)
                  })))
                ]}
              />
            )}
            
            <Dropdown 
              trigger={<button className="btn btn-secondary" style={{textTransform: 'capitalize'}}>Team: {teamFilter === 'all' ? 'All' : (teamFilter.length > 15 ? teamFilter.substring(0, 15) + '...' : teamFilter)} <ChevronDown size={16} /></button>}
              align="left"
              items={[
                { label: 'All Teams', onClick: () => setTeamFilter('all') },
                ...Array.from(new Set(leads.map(l => l.teamName))).filter(Boolean).map(tName => ({
                  label: tName as string,
                  onClick: () => setTeamFilter(tName as string)
                }))
              ]}
            />
            
            <Dropdown 
              trigger={<button className="btn btn-secondary" style={{textTransform: 'capitalize'}}>Status: {statusFilter || 'All'} <ChevronDown size={16} /></button>}
              align="left"
              items={[
                { label: 'All Statuses', onClick: () => setStatusFilter('') },
                { label: 'New', onClick: () => setStatusFilter('new') },
                { label: 'Contacted', onClick: () => setStatusFilter('contacted') },
                { label: 'Interested', onClick: () => setStatusFilter('interested') },
                { label: 'Follow Up', onClick: () => setStatusFilter('follow_up') },
                { label: 'Qualified', onClick: () => setStatusFilter('qualified') },
                { label: 'Converted', onClick: () => setStatusFilter('converted') },
                { label: 'Not Connected', onClick: () => setStatusFilter('not_connected') },
                { label: 'Unreachable', onClick: () => setStatusFilter('unreachable') },
                { label: 'Invalid', onClick: () => setStatusFilter('invalid') },
                { label: 'On Hold', onClick: () => setStatusFilter('on_hold') },
                { label: 'Not Interested', onClick: () => setStatusFilter('not_interested') },
                { label: 'Lost', onClick: () => setStatusFilter('lost') },
              ]}
            />
            
            <Dropdown 
              trigger={<button className="btn btn-secondary" style={{textTransform: 'capitalize'}}>Priority: {priorityFilter || 'All'} <ChevronDown size={16} /></button>}
              align="left"
              items={[
                { label: 'All Priorities', onClick: () => setPriorityFilter('') },
                { label: 'Urgent', onClick: () => setPriorityFilter('urgent') },
                { label: 'High', onClick: () => setPriorityFilter('high') },
                { label: 'Medium', onClick: () => setPriorityFilter('medium') },
                { label: 'Low', onClick: () => setPriorityFilter('low') },
              ]}
            />
          </div>
          {(role === 'manager' || role === 'admin') && (
            <Dropdown 
              trigger={<button className="btn btn-secondary">Bulk Actions <ChevronDown size={16} /></button>}
              align="right"
              items={[
                { label: 'Assign to Executive', onClick: openBulkAssign },
                { label: 'Assign to Team', onClick: () => setIsBulkTeamAssignOpen(true) },
                { label: 'Set Priority', onClick: () => setIsBulkPriorityOpen(true) },
                { label: 'Delete Selected', onClick: handleBulkDelete, danger: true }
              ]}
            />
          )}
        </div>
        
        {(role === 'manager' || role === 'admin') && (
          <div className="flex gap-2 items-center" style={{ marginBottom: '1rem' }}>
            <span style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>Select:</span>
            <button className="btn btn-secondary" style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem' }} onClick={() => setSelectedLeads(filteredLeads.slice(0, 50).map(l => l.id))}>50</button>
            <button className="btn btn-secondary" style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem' }} onClick={() => setSelectedLeads(filteredLeads.slice(0, 100).map(l => l.id))}>100</button>
            
            <div className="flex items-center gap-2" style={{ marginLeft: '0.5rem', marginRight: '0.5rem' }}>
              <input 
                type="number" 
                value={dynamicSelectCount} 
                onChange={e => setDynamicSelectCount(Number(e.target.value))} 
                style={{ width: '60px', padding: '0.2rem 0.4rem', fontSize: '0.75rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)', outline: 'none' }}
                min={1}
                max={filteredLeads.length}
              />
              <button className="btn btn-secondary" style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem' }} onClick={() => setSelectedLeads(filteredLeads.slice(0, dynamicSelectCount).map(l => l.id))}>Custom</button>
            </div>

            <button className="btn btn-secondary" style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem' }} onClick={() => setSelectedLeads(filteredLeads.map(l => l.id))}>All ({filteredLeads.length})</button>
            <button className="btn btn-secondary" style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem' }} onClick={() => setSelectedLeads([])}>None</button>
            {selectedLeads.length > 0 && <span style={{ marginLeft: '1rem', fontSize: '0.875rem', fontWeight: 600, color: 'var(--status-contacted)' }}>{selectedLeads.length} Selected</span>}
          </div>
        )}

        <div className="table-container">
          {loading ? (
            <TableSkeleton rows={5} columns={7} />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  {(role === 'manager' || role === 'admin') && (
                    <th style={{ width: '40px' }}>
                      <input 
                        type="checkbox" 
                        checked={selectedLeads.length === filteredLeads.length && filteredLeads.length > 0} 
                        onChange={e => setSelectedLeads(e.target.checked ? filteredLeads.map(l => l.id) : [])} 
                      />
                    </th>
                  )}
                  {renderSortHeader("name", "Lead / Company")}
                  {renderSortHeader("teamName", "Product/Team")}
                  {renderSortHeader("contact", "Contact Info")}
                  {renderSortHeader("status", "Status")}
                  {renderSortHeader("priority", "Priority")}
                  {role !== 'lead_executive' && renderSortHeader("assignedTo", "Assigned To")}
                  {renderSortHeader("lastInteraction", "Last Update")}
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedLeads.map(lead => (
                  <tr key={lead.id}>
                    {(role === 'manager' || role === 'admin') && (
                      <td>
                        <input 
                          type="checkbox" 
                          checked={selectedLeads.includes(lead.id)}
                          onChange={e => {
                            if (e.target.checked) setSelectedLeads([...selectedLeads, lead.id]);
                            else setSelectedLeads(selectedLeads.filter(id => id !== lead.id));
                          }}
                        />
                      </td>
                    )}
                    <td style={{ fontWeight: 500 }}>{lead.name}</td>
                    <td style={{ color: 'var(--text-secondary)' }}>{lead.teamName}</td>
                    <td style={{ color: 'var(--text-secondary)' }}>{lead.contact}</td>
                    <td><Badge status={lead.status} /></td>
                    <td>
                      <span style={{ 
                        color: lead.priority === 'urgent' ? 'var(--status-lost)' : 
                               lead.priority === 'high' ? 'var(--status-interested)' : 'var(--text-secondary)',
                        textTransform: 'capitalize',
                        fontWeight: 500,
                        fontSize: '0.875rem'
                      }}>
                        {lead.priority}
                      </span>
                    </td>
                    {role !== 'lead_executive' && <td>{lead.assignedTo}</td>}
                    <td style={{ color: 'var(--text-secondary)' }}>{lead.lastInteraction}</td>
                    <td>
                      <button 
                        style={{ color: 'var(--accent-primary)', fontSize: '0.875rem', fontWeight: 500 }}
                        onClick={() => setSelectedLeadDetails(lead)}
                      >
                        View Details
                      </button>
                    </td>
                  </tr>
                ))}
                {filteredLeads.length === 0 && (
                  <tr>
                    <td colSpan={role !== 'lead_executive' ? 9 : 7} style={{ padding: 0 }}>
                      <NoDataDisplay message={assignmentFilter === 'unassigned' ? "There are no unassigned leads" : "No leads found"} />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
        
        {!loading && filteredLeads.length > 0 && (
          <Pagination 
            currentPage={currentPage}
            totalPages={Math.ceil(filteredLeads.length / itemsPerPage)}
            onPageChange={setCurrentPage}
            totalItems={filteredLeads.length}
            itemsPerPage={itemsPerPage}
          />
        )}
      </Card>

      <Modal isOpen={isAddLeadOpen} onClose={() => setIsAddLeadOpen(false)} title="New Lead">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', maxHeight: '70vh', overflowY: 'auto', paddingRight: '0.5rem' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Product/Team *</label>
            <Select
              value={selectedTeam}
              onChange={v => setSelectedTeam(v as string)}
              placeholder="Select Product/Team..."
              options={teamsList.map(t => ({ value: t.id, label: t.name }))}
              style={{ padding: '0.25rem 0' }}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Full Name *</label>
            <input type="text" value={newLeadName} onChange={e => setNewLeadName(e.target.value)} style={{ width: '100%', padding: '0.75rem 1rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)', outline: 'none' }} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Email Address (Optional if Phone provided)</label>
            <input type="email" value={newLeadEmail} onChange={e => setNewLeadEmail(e.target.value)} style={{ width: '100%', padding: '0.75rem 1rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)', outline: 'none' }} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Phone Number (Optional if Email provided)</label>
            <input type="tel" value={newLeadPhone} onChange={e => setNewLeadPhone(e.target.value)} style={{ width: '100%', padding: '0.75rem 1rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)', outline: 'none' }} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Company Name (Optional)</label>
            <input type="text" value={newLeadCompany} onChange={e => setNewLeadCompany(e.target.value)} style={{ width: '100%', padding: '0.75rem 1rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)', outline: 'none' }} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Location (Optional)</label>
              <input type="text" value={newLeadLocation} onChange={e => setNewLeadLocation(e.target.value)} style={{ width: '100%', padding: '0.75rem 1rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)', outline: 'none' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Category (Optional)</label>
              <input type="text" value={newLeadCategory} onChange={e => setNewLeadCategory(e.target.value)} placeholder="e.g. B2B, SMB" style={{ width: '100%', padding: '0.75rem 1rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)', outline: 'none' }} />
            </div>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Priority</label>
            <Select
              value={newLeadPriority}
              onChange={v => setNewLeadPriority(v as string)}
              options={[
                { value: 'low', label: 'Low' },
                { value: 'medium', label: 'Medium' },
                { value: 'high', label: 'High' },
                { value: 'urgent', label: 'Urgent' }
              ]}
              style={{ padding: '0.25rem 0' }}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Notes (Optional)</label>
            <textarea value={newLeadNotes} onChange={e => setNewLeadNotes(e.target.value)} rows={3} style={{ width: '100%', padding: '0.75rem 1rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)', outline: 'none', resize: 'vertical' }} />
          </div>
          <div className="flex justify-between" style={{ marginTop: '1rem' }}>
            <button className="btn btn-secondary" onClick={() => setIsAddLeadOpen(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={handleCreateLead} disabled={isCreatingLead}>
              {isCreatingLead ? 'Saving...' : 'Create Lead'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={isImportOpen} onClose={() => { setIsImportOpen(false); setImportStep(1); setDistributeEvenly(false); }} title="Import Leads (CSV)">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', maxHeight: '70vh', overflowY: 'auto' }}>
          {importStep === 1 && (
            <>
              <div style={{ border: '2px dashed var(--border)', padding: '3rem', textAlign: 'center', borderRadius: 'var(--radius-lg)', position: 'relative' }}>
                <p style={{ color: 'var(--text-secondary)' }}>Click to upload your CSV file</p>
                <input 
                  type="file" 
                  accept=".csv"
                  onChange={handleFileUpload}
                  style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer' }}
                />
              </div>
            </>
          )}

          {importStep === 2 && (
            <>
              <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>Select Product/Team and map CSV columns to fields.</p>
              <div style={{ marginBottom: '1rem' }}>
                <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Product/Team *</label>
                <Select
                  value={selectedTeam}
                  onChange={v => setSelectedTeam(v as string)}
                  placeholder="Select Product/Team..."
                  options={teamsList.map(t => ({ value: t.id, label: t.name }))}
                  style={{ padding: '0.25rem 0' }}
                />
              </div>
              <div style={{ display: 'grid', gap: '1rem' }}>
                {['full_name', 'email', 'phone', 'company_name', 'location', 'category'].map(dbField => (
                  <div key={dbField} className="flex justify-between items-center" style={{ padding: '0.75rem', backgroundColor: 'var(--bg-surface-hover)', borderRadius: 'var(--radius-sm)' }}>
                    <span style={{ fontSize: '0.875rem', fontWeight: 500 }}>{dbField.replace('_', ' ').toUpperCase()} {['full_name'].includes(dbField) ? '*' : ''}</span>
                    <Select
                      value={columnMap[dbField]}
                      onChange={v => setColumnMap({ ...columnMap, [dbField]: v as string })}
                      options={[
                        { value: '', label: '-- Ignore --' },
                        ...csvHeaders.map(h => ({ value: h, label: h }))
                      ]}
                      style={{ width: '200px' }}
                    />
                  </div>
                ))}
              </div>
              <div className="flex justify-end" style={{ marginTop: '1rem' }}>
                <button className="btn btn-primary" onClick={() => setImportStep(3)}>Next: Preview</button>
              </div>
            </>
          )}

          {importStep === 3 && (
            <>
              {(() => {
                const validCount = csvData.filter(r => validateCsvRow(r, columnMap) === null).length;
                const invalidCount = csvData.length - validCount;
                return (
                  <div className="flex justify-between items-center" style={{ marginBottom: '1rem' }}>
                    <div>
                      <p style={{ fontSize: '1rem', fontWeight: 600 }}>CSV Data Editor</p>
                      <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
                        {csvData.length} total leads ({validCount} valid, <span style={{ color: invalidCount > 0 ? 'var(--status-lost)' : 'inherit' }}>{invalidCount} invalid</span>)
                      </p>
                    </div>
                    {invalidCount > 0 && (
                      <button 
                        className="btn btn-secondary" 
                        onClick={() => setSelectedCsvRows(
                          csvData.map((r, i) => validateCsvRow(r, columnMap) === null ? i : -1).filter(i => i !== -1)
                        )}
                        style={{ fontSize: '0.75rem', padding: '0.25rem 0.75rem' }}
                      >
                        Select Only Valid Leads
                      </button>
                    )}
                  </div>
                );
              })()}
              <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem', textAlign: 'left' }}>
                  <thead style={{ backgroundColor: 'var(--bg-surface-hover)', borderBottom: '1px solid var(--border)' }}>
                    <tr>
                      <th style={{ padding: '0.75rem' }}>
                        <input type="checkbox" checked={selectedCsvRows.length === csvData.length} onChange={e => setSelectedCsvRows(e.target.checked ? csvData.map((_, i) => i) : [])} />
                      </th>
                      {Object.entries(columnMap).filter(([, v]) => v).map(([dbField]) => (
                        <th key={dbField} style={{ padding: '0.75rem', fontWeight: 500, textTransform: 'capitalize' }}>
                          {dbField.replace('_', ' ')}
                        </th>
                      ))}
                      <th style={{ padding: '0.75rem', fontWeight: 500, width: '140px' }}>Validation</th>
                    </tr>
                  </thead>
                  <tbody>
                    {csvData.slice(0, 50).map((row, i) => {
                      const rowError = validateCsvRow(row, columnMap);
                      return (
                        <tr key={i} style={{ borderBottom: '1px solid var(--border)', backgroundColor: rowError ? 'rgba(239, 68, 68, 0.05)' : 'transparent' }}>
                          <td style={{ padding: '0.75rem' }}>
                            <input type="checkbox" checked={selectedCsvRows.includes(i)} onChange={e => {
                              if (e.target.checked) setSelectedCsvRows([...selectedCsvRows, i]);
                              else setSelectedCsvRows(selectedCsvRows.filter(r => r !== i));
                            }} />
                          </td>
                          {Object.entries(columnMap).filter(([, v]) => v).map(([dbField, csvHeader]) => (
                            <td key={dbField} style={{ padding: '0.75rem' }}>
                              <input 
                                type="text"
                                value={row[csvHeader] || ''}
                                onChange={e => {
                                  const newData = [...csvData];
                                  newData[i] = { ...newData[i], [csvHeader]: e.target.value };
                                  setCsvData(newData);
                                }}
                                style={{ 
                                  width: '100%', minWidth: '120px', padding: '0.4rem', 
                                  border: rowError && (dbField === 'email' || dbField === 'phone') ? '1px solid var(--status-lost)' : '1px solid transparent', 
                                  borderRadius: 'var(--radius-sm)', 
                                  backgroundColor: 'transparent', outline: 'none' 
                                }}
                                onFocus={e => e.target.style.border = '1px solid var(--border)'}
                                onBlur={e => e.target.style.border = rowError && (dbField === 'email' || dbField === 'phone') ? '1px solid var(--status-lost)' : '1px solid transparent'}
                              />
                            </td>
                          ))}
                          <td style={{ padding: '0.75rem', color: rowError ? 'var(--status-lost)' : 'var(--status-won)', fontSize: '0.75rem', fontWeight: 500 }}>
                            {rowError ? `⚠️ ${rowError}` : '✓ Valid'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {csvData.length > 50 && <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Showing first 50 rows of {csvData.length} total.</p>}
              <div style={{ padding: '1rem', backgroundColor: 'var(--bg-surface-hover)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.875rem', fontWeight: 500 }}>
                  <input 
                    type="checkbox" 
                    checked={distributeEvenly} 
                    onChange={e => setDistributeEvenly(e.target.checked)}
                    style={{ cursor: 'pointer' }}
                  />
                  Distribute evenly among team members
                </label>
                <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginLeft: '1.5rem', marginTop: '0.25rem' }}>
                  If checked, imported leads will be automatically distributed equally among all active members of the selected team.
                </p>
              </div>
              <div className="flex justify-between" style={{ marginTop: '1rem' }}>
                <button className="btn btn-secondary" onClick={() => setImportStep(2)}>Back</button>
                {(() => {
                  const hasInvalidSelected = selectedCsvRows.some(i => validateCsvRow(csvData[i], columnMap) !== null);
                  return (
                    <button 
                      className="btn btn-primary" 
                      onClick={executeImport} 
                      disabled={isImporting || hasInvalidSelected || selectedCsvRows.length === 0}
                    >
                      {isImporting ? 'Importing...' : hasInvalidSelected ? 'Fix Errors Before Import' : `Import ${selectedCsvRows.length} Rows`}
                    </button>
                  );
                })()}
              </div>
            </>
          )}
        </div>
      </Modal>

      <Modal isOpen={isBulkAssignOpen} onClose={() => setIsBulkAssignOpen(false)} title={`Assign ${selectedLeads.length} Leads`}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
              Select Lead Executive
            </label>
            <Select
              value={bulkAssignExec}
              onChange={v => setBulkAssignExec(v as string)}
              placeholder="Select an executive..."
              options={executives.flatMap(([teamName, execs]) => 
                execs.map((ex: any) => ({ value: ex.id, label: `${ex.full_name} (${teamName})` }))
              )}
              style={{ padding: '0.25rem 0' }}
            />
          </div>
          <div className="flex justify-between" style={{ marginTop: '1rem' }}>
            <button className="btn btn-secondary" onClick={() => setIsBulkAssignOpen(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={executeBulkAssign} disabled={!bulkAssignExec}>
              Assign Leads
            </button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={isBulkPriorityOpen} onClose={() => setIsBulkPriorityOpen(false)} title={`Set Priority for ${selectedLeads.length} Leads`}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
              Select Priority
            </label>
            <Select
              value={bulkPriority}
              onChange={v => setBulkPriority(v as string)}
              options={[
                { value: 'low', label: 'Low' },
                { value: 'medium', label: 'Medium' },
                { value: 'high', label: 'High' },
                { value: 'urgent', label: 'Urgent' }
              ]}
              style={{ padding: '0.25rem 0' }}
            />
          </div>
          <div className="flex justify-between" style={{ marginTop: '1rem' }}>
            <button className="btn btn-secondary" onClick={() => setIsBulkPriorityOpen(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={executeBulkPriority}>
              Set Priority
            </button>
          </div>
        </div>
      </Modal>
      
      <Modal isOpen={isScheduleFollowUpOpen} onClose={() => setIsScheduleFollowUpOpen(false)} title="Schedule Follow-up">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
              Follow-up Date & Time
            </label>
            <DatePicker 
              value={followUpDate}
              onChange={setFollowUpDate}
              placeholder="Select date & time"
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
              Notes
            </label>
            <textarea 
              value={followUpNotes}
              onChange={e => setFollowUpNotes(e.target.value)}
              rows={3}
              style={{ width: '100%', padding: '0.75rem 1rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)', outline: 'none', resize: 'vertical' }}
            />
          </div>
          <div className="flex justify-between" style={{ marginTop: '1rem' }}>
            <button className="btn btn-secondary" onClick={() => setIsScheduleFollowUpOpen(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={scheduleModalFollowUp} disabled={!followUpDate}>
              Schedule
            </button>
          </div>
        </div>
      </Modal>

      <Drawer isOpen={!!selectedLeadDetails} onClose={() => setSelectedLeadDetails(null)} title="Lead Details">
        {selectedLeadDetails && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            <div>
              <h3 style={{ fontSize: '1.25rem', marginBottom: '0.25rem' }}>{selectedLeadDetails.name}</h3>
              <p style={{ color: 'var(--text-secondary)' }}>{selectedLeadDetails.contact}</p>
            </div>
            <div>
              <p style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem', textTransform: 'uppercase' }}>Details</p>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Company</span>
                  <p>{selectedLeadDetails.company}</p>
                </div>
                <div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Location</span>
                  <p>{selectedLeadDetails.location}</p>
                </div>
                <div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Category</span>
                  <p style={{ textTransform: 'capitalize' }}>{selectedLeadDetails.category}</p>
                </div>
                <div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Email</span>
                  <p>{selectedLeadDetails.email || 'N/A'}</p>
                </div>
                <div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Phone</span>
                  <p>{selectedLeadDetails.phone || 'N/A'}</p>
                </div>
              </div>
            </div>
            <div>
              <p style={{ fontSize: '0.875rem', fontWeight: 500, color: 'var(--text-secondary)', marginBottom: '0.5rem', textTransform: 'uppercase' }}>Status</p>
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                <Badge status={selectedLeadDetails.status} />
                <div style={{ width: '160px' }}>
                  <Select
                    value={selectedLeadDetails.status}
                    onChange={(v) => handleStatusChange(selectedLeadDetails.id, v as string)}
                    options={[
                      { value: 'new', label: 'New' },
                      { value: 'contacted', label: 'Contacted' },
                      { value: 'interested', label: 'Interested' },
                      { value: 'follow_up', label: 'Follow Up' },
                      { value: 'qualified', label: 'Qualified' },
                      { value: 'converted', label: 'Converted' },
                      { value: 'not_connected', label: 'Not Connected' },
                      { value: 'unreachable', label: 'Unreachable' },
                      { value: 'invalid', label: 'Invalid' },
                      { value: 'on_hold', label: 'On Hold' },
                      { value: 'not_interested', label: 'Not Interested' },
                      { value: 'lost', label: 'Lost' }
                    ]}
                  />
                </div>
              </div>
            </div>
            <div>
              <p style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem', textTransform: 'uppercase' }}>Assigned To</p>
              {(role === 'manager' || role === 'admin') ? (
                <div style={{ width: '250px' }}>
                  <Select
                    value={managerExecutives.find(e => e.full_name === selectedLeadDetails.assignedTo)?.id || ''}
                    onChange={(v) => handleReassignLead(selectedLeadDetails.id, v as string)}
                    options={[
                      { value: '', label: 'Unassigned' },
                      ...managerExecutives.map(e => ({ value: e.id, label: e.full_name }))
                    ]}
                  />
                </div>
              ) : (
                <p>{selectedLeadDetails.assignedTo}</p>
              )}
            </div>
            <div>
              <p style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem', textTransform: 'uppercase' }}>Notes</p>
              <textarea 
                className="input"
                style={{ width: '100%', minHeight: '80px', backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)', border: '1px solid var(--border)' }}
                defaultValue={selectedLeadDetails.notes}
                onBlur={(e) => {
                  if (e.target.value !== selectedLeadDetails.notes) {
                    handleSaveNote(selectedLeadDetails.id, e.target.value);
                  }
                }}
                placeholder="Add an optional note here..."
              />
            </div>
            {selectedLeadDetails.status === 'follow_up' && (
              <div>
                <p style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem', textTransform: 'uppercase' }}>Schedule Follow-up</p>
                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                  <div style={{ flex: 1 }}>
                    <DatePicker 
                      value={newFollowUpDate}
                      onChange={setNewFollowUpDate}
                      placeholder="Select follow-up date and time..."
                    />
                  </div>
                  <button className="btn btn-primary" onClick={() => handleScheduleFollowUp(selectedLeadDetails.id)}>Schedule</button>
                </div>
              </div>
            )}
            <LeadWhatsAppSection lead={selectedLeadDetails} />
          </div>
        )}
      </Drawer>

      <ConfirmModal
        isOpen={showBulkDeleteConfirm}
        onClose={() => setShowBulkDeleteConfirm(false)}
        onConfirm={executeBulkDelete}
        title="Archive Leads"
        message={`Are you sure you want to archive ${selectedLeads.length} leads?`}
        confirmText="Archive"
        isDestructive={true}
      />
      
      <Modal isOpen={isBulkTeamAssignOpen} onClose={() => setIsBulkTeamAssignOpen(false)} title="Bulk Assign to Product/Team">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
            Select a Product/Team to assign to {selectedLeads.length} leads. 
            The leads will be <strong>distributed evenly</strong> among the active executives of the selected team.
          </p>
          
          {bulkAssignTeam && selectedLeads.some(leadId => {
            const lead = leads.find(l => l.id === leadId);
            return lead && lead.team_id && lead.team_id !== bulkAssignTeam;
          }) && (
            <div style={{ backgroundColor: 'rgba(245, 158, 11, 0.1)', border: '1px solid var(--status-followup)', padding: '1rem', borderRadius: 'var(--radius-md)' }}>
              <strong style={{ color: 'var(--status-followup)', display: 'block', marginBottom: '0.25rem' }}>Warning: Cross-Team Reassignment</strong>
              <span style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
                Some selected leads currently belong to a different Product/Team. Reassigning them will move them to the selected team and clear their existing executive assignments.
              </span>
            </div>
          )}
          
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Product/Team</label>
            <Select
              value={bulkAssignTeam}
              onChange={v => setBulkAssignTeam(v as string)}
              placeholder="Select Team..."
              options={teamsList.map(t => ({ value: t.id, label: t.name }))}
              style={{ padding: '0.25rem 0' }}
            />
          </div>
          <div className="flex justify-end gap-4" style={{ marginTop: '1rem' }}>
            <button className="btn btn-secondary" onClick={() => setIsBulkTeamAssignOpen(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={executeBulkTeamAssign} disabled={!bulkAssignTeam}>Assign to Team</button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
