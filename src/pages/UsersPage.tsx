import { useState, useEffect } from 'react';
import { Card, Select, Pagination, TableSkeleton } from '../components/ui';
import { Modal } from '../components/ui/Modal';
import { Dropdown } from '../components/ui/Dropdown';
import { ConfirmModal } from '../components/ui/Modal';
import { useAuth } from '../context/AuthContext';
import { useAlert } from '../context/AlertContext';
import { supabase } from '../lib/supabase';
import { UserPlus, Search, Shield, Users as UsersIcon, Headphones, MoreVertical, Eye, EyeOff, ArrowUp, ArrowDown, ArrowUpDown } from 'lucide-react';

interface Profile {
  id: string;
  full_name: string;
  email: string;
  role: string;
  is_active: boolean;
  phone: string | null;
  avatar_url: string | null;
  last_seen_at: string | null;
  created_at: string;
  branch_id?: string | null;
  branches?: { name: string } | null;
}

export const UsersPage: React.FC = () => {
  const { role, user, branchId } = useAuth();
  const { showAlert } = useAlert();
  const [users, setUsers] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;
  
  const [search, setSearch] = useState('');
  const [filterRole, setFilterRole] = useState<string>('all');
  
  useEffect(() => {
    setCurrentPage(1);
  }, [search, filterRole]);
  
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<Profile | null>(null);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [invitePassword, setInvitePassword] = useState('');
  const [inviteRole, setInviteRole] = useState('lead_executive');
  const [inviteBranch, setInviteBranch] = useState('');
  const [inviteTeam, setInviteTeam] = useState('');
  const [branches, setBranches] = useState<{id: string, name: string}[]>([]);
  const [teams, setTeams] = useState<{id: string, name: string}[]>([]);
  const [isInviting, setIsInviting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [deleteConfirmUser, setDeleteConfirmUser] = useState<string | null>(null);

  const fetchUsers = async () => {
    setLoading(true);
    let query = supabase
      .from('profiles')
      .select('id, full_name, email, role, is_active, phone, avatar_url, last_seen_at, created_at, branch_id, branches!profiles_branch_id_fkey(name)')
      .order('created_at', { ascending: false });

    if (role === 'manager') {
      if (branchId) {
        query = query.eq('branch_id', branchId);
      } else {
        query = query.eq('id', user?.id || '');
      }
    }

    const { data, error } = await query;

    if (error) console.error('Error fetching users:', error);
    else setUsers((data as unknown as Profile[]) || []);
    setLoading(false);
  };

  const fetchBranches = async () => {
    const { data } = await supabase.from('branches').select('id, name');
    setBranches(data || []);
  };

  const fetchTeamsForBranch = async (bId: string | null) => {
    if (!bId) {
      setTeams([]);
      return;
    }
    const { data } = await supabase.from('teams').select('id, name').eq('branch_id', bId).eq('is_active', true);
    setTeams(data || []);
  };

  useEffect(() => {
    if (role === 'manager' && branchId) {
      fetchTeamsForBranch(branchId);
    } else if (inviteBranch) {
      fetchTeamsForBranch(inviteBranch);
    } else {
      setTeams([]);
    }
  }, [role, branchId, inviteBranch]);

  const handleCreateUser = async () => {
    if (!inviteEmail || !inviteName || !invitePassword || !user) return;
    setIsInviting(true);
    
    // Get org id of current user
    const { data: profile, error: profileErr } = await supabase
      .from('profiles')
      .select('organization_id')
      .eq('id', user.id)
      .single();
      
    if (profileErr || !profile) {
      showAlert('Error fetching organization context', 'Error');
      setIsInviting(false);
      return;
    }
    
    if (selectedUser) {
      // Edit User
      const { error } = await supabase
        .from('profiles')
        .update({
          full_name: inviteName,
          role: inviteRole,
          branch_id: inviteBranch || null
        })
        .eq('id', selectedUser.id);
        
      if (error) showAlert(error.message, 'Error');
      else {
        setIsInviteModalOpen(false);
        fetchUsers();
      }
    } else {
      // Create User
      const { error } = await supabase.rpc('provision_employee_account', {
        p_email: inviteEmail,
        p_password: invitePassword,
        p_full_name: inviteName,
        p_role: inviteRole,
        p_organization_id: profile.organization_id,
        p_branch_id: role === 'manager' ? branchId : (inviteBranch || null),
        p_team_id: inviteTeam || null
      });
      
      if (error) {
        showAlert(error.message, 'Error');
      } else {
        setIsInviteModalOpen(false);
        fetchUsers();
      }
    }
    setIsInviting(false);
  };

  const executeDeleteUser = async (id: string) => {
    const { error } = await supabase.rpc('delete_employee', { p_user_id: id });
    if (error) showAlert(error.message, 'Error');
    else fetchUsers();
  };

  const handleResetPassword = async () => {
    if (!selectedUser || !invitePassword) return;
    setIsInviting(true);
    const { error } = await supabase.rpc('reset_employee_password', { 
      p_user_id: selectedUser.id, 
      p_new_password: invitePassword 
    });
    if (error) showAlert(error.message, 'Error');
    else setIsResetModalOpen(false);
    setIsInviting(false);
  };

  const openEditUser = (u: Profile) => {
    setSelectedUser(u);
    setInviteName(u.full_name);
    setInviteEmail(u.email);
    setInviteRole(u.role);
    setInviteBranch(u.branch_id || '');
    setInviteTeam('');
    setInvitePassword('');
    setIsInviteModalOpen(true);
  };
  
  const openCreateUser = () => {
    setSelectedUser(null);
    setInviteName('');
    setInviteEmail('');
    setInviteRole('lead_executive');
    setInviteBranch('');
    setInviteTeam('');
    setInvitePassword('');
    setIsInviteModalOpen(true);
  };

  const openResetPassword = (u: Profile) => {
    setSelectedUser(u);
    setInvitePassword('');
    setIsResetModalOpen(true);
  };

  useEffect(() => {
    fetchUsers();
    fetchBranches();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredUsers = users.filter(u => {
    const matchesSearch = !search || 
      u.full_name?.toLowerCase().includes(search.toLowerCase()) ||
      u.email?.toLowerCase().includes(search.toLowerCase());
    const matchesRole = filterRole === 'all' || u.role === filterRole;
    return matchesSearch && matchesRole;
  });

  type SortField = 'full_name' | 'role' | 'branch' | 'phone' | 'created_at';
  const [sortField, setSortField] = useState<SortField>('created_at');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  const sortedUsers = [...filteredUsers].sort((a, b) => {
    let aVal: unknown = a[sortField as keyof typeof a];
    let bVal: unknown = b[sortField as keyof typeof b];
    
    if (sortField === 'branch') {
      aVal = a.branches?.name || '';
      bVal = b.branches?.name || '';
    }
    
    if ((aVal as string) < (bVal as string)) return sortDirection === 'asc' ? -1 : 1;
    if ((aVal as string) > (bVal as string)) return sortDirection === 'asc' ? 1 : -1;
    return 0;
  });

  const paginatedUsers = sortedUsers.slice(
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

  const roleIcon = (r: string) => {
    switch (r) {
      case 'admin': return <Shield size={14} />;
      case 'manager': return <UsersIcon size={14} />;
      case 'lead_executive': return <Headphones size={14} />;
      default: return null;
    }
  };

  const roleCounts = {
    admin: users.filter(u => u.role === 'admin').length,
    manager: users.filter(u => u.role === 'manager').length,
    lead_executive: users.filter(u => u.role === 'lead_executive').length,
  };

  return (
    <div>
      <div className="flex justify-between items-center" style={{ marginBottom: '2rem' }}>
        <div>
          <h2>Users Management</h2>
          <p style={{ color: 'var(--text-inverse-secondary)' }}>
            {users.length} total users in your organization
          </p>
        </div>
        {(role === 'admin' || (role === 'manager' && branchId)) && (
          <button className="btn btn-primary" onClick={openCreateUser}>
            <UserPlus size={16} /> Invite User
          </button>
        )}
      </div>

      {/* Role summary cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '1rem', marginBottom: '1.5rem' }}>
        <Card>
          <div className="flex items-center gap-4">
            <div style={{ width: '40px', height: '40px', borderRadius: 'var(--radius-md)', backgroundColor: 'rgba(239, 68, 68, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Shield size={20} color="#ef4444" />
            </div>
            <div>
              <p style={{ fontSize: '1.5rem', fontWeight: 700 }}>{roleCounts.admin}</p>
              <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Admins</p>
            </div>
          </div>
        </Card>
        <Card>
          <div className="flex items-center gap-4">
            <div style={{ width: '40px', height: '40px', borderRadius: 'var(--radius-md)', backgroundColor: 'rgba(139, 92, 246, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <UsersIcon size={20} color="#8b5cf6" />
            </div>
            <div>
              <p style={{ fontSize: '1.5rem', fontWeight: 700 }}>{roleCounts.manager}</p>
              <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Managers</p>
            </div>
          </div>
        </Card>
        <Card>
          <div className="flex items-center gap-4">
            <div style={{ width: '40px', height: '40px', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--accent-lime-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Headphones size={20} color="var(--accent-lime)" />
            </div>
            <div>
              <p style={{ fontSize: '1.5rem', fontWeight: 700 }}>{roleCounts.lead_executive}</p>
              <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Lead Executives</p>
            </div>
          </div>
        </Card>
      </div>

      <Card>
        {/* Filters */}
        <div className="flex justify-between items-center" style={{ marginBottom: '1.5rem' }}>
          <div className="flex gap-4 items-center">
            <div className="header-search" style={{ width: '280px', backgroundColor: 'var(--bg-card-secondary)', borderColor: 'var(--border)' }}>
              <Search size={16} color="var(--text-secondary)" />
              <input 
                type="text" placeholder="Search users..." 
                style={{ color: 'var(--text-primary)' }}
                value={search} onChange={e => setSearch(e.target.value)} 
              />
            </div>
            <div style={{ width: '180px' }}>
              <Select
                value={filterRole}
                onChange={v => setFilterRole(v as string)}
                options={[
                  { value: 'all', label: 'All Roles' },
                  { value: 'admin', label: 'Admin' },
                  { value: 'manager', label: 'Manager' },
                  { value: 'lead_executive', label: 'Lead Executive' }
                ]}
              />
            </div>
          </div>
        </div>

        {/* Table */}
        <div className="table-container">
          {loading ? (
            <TableSkeleton rows={5} columns={5} />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  {renderSortHeader('full_name', 'User')}
                  {renderSortHeader('role', 'Role')}
                  {renderSortHeader('branch', 'Branch')}
                  {renderSortHeader('phone', 'Phone')}
                  {renderSortHeader('created_at', 'Joined')}
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedUsers.map(user => (
                  <tr key={user.id}>
                    <td>
                      <div className="flex items-center gap-4">
                        <div style={{
                          width: '36px', height: '36px', borderRadius: 'var(--radius-full)',
                          backgroundColor: 'var(--accent-lime-muted)',
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          color: 'var(--accent-lime)', fontWeight: 600, fontSize: '0.875rem'
                        }}>
                          {user.full_name?.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <p style={{ fontWeight: 500 }}>{user.full_name}</p>
                          <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{user.email}</p>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="flex items-center gap-2">
                        {roleIcon(user.role)}
                        <span style={{ textTransform: 'capitalize', fontSize: '0.875rem' }}>
                          {user.role.replace('_', ' ')}
                        </span>
                      </div>
                    </td>
                    <td style={{ color: 'var(--text-secondary)' }}>{user.branches?.name || '—'}</td>
                    <td style={{ color: 'var(--text-secondary)' }}>{user.phone || '—'}</td>
                    <td style={{ color: 'var(--text-secondary)' }}>
                      {new Date(user.created_at).toLocaleDateString()}
                    </td>
                    <td>
                      {role === 'admin' && (
                        <Dropdown 
                          trigger={<button style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '0.25rem', color: 'var(--text-secondary)' }}><MoreVertical size={16} /></button>}
                          align="right"
                          items={[
                            { label: 'Edit User', onClick: () => openEditUser(user) },
                            { label: 'Reset Password', onClick: () => openResetPassword(user) },
                            { label: 'Delete User', onClick: () => setDeleteConfirmUser(user.id), danger: true },
                          ]}
                        />
                      )}
                    </td>
                  </tr>
                ))}
                {filteredUsers.length === 0 && (
                  <tr><td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>No users found.</td></tr>
                )}
              </tbody>
            </table>
          )}
        </div>
        {!loading && filteredUsers.length > 0 && (
          <Pagination 
            currentPage={currentPage}
            totalPages={Math.ceil(filteredUsers.length / itemsPerPage)}
            onPageChange={setCurrentPage}
            totalItems={filteredUsers.length}
            itemsPerPage={itemsPerPage}
          />
        )}
      </Card>

      <Modal 
        isOpen={isInviteModalOpen} 
        onClose={() => setIsInviteModalOpen(false)} 
        title={selectedUser ? "Edit User" : "Create New User"}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
              Full Name
            </label>
            <input 
              type="text" 
              value={inviteName}
              onChange={e => setInviteName(e.target.value)}
              placeholder="Jane Doe"
              style={{
                width: '100%', padding: '0.75rem 1rem', borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border)', backgroundColor: 'var(--bg-app)',
                color: 'var(--text-primary)', outline: 'none'
              }}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
              Email Address
            </label>
            <input 
              type="email" 
              value={inviteEmail}
              onChange={e => setInviteEmail(e.target.value)}
              placeholder="user@company.com"
              disabled={!!selectedUser}
              style={{
                width: '100%', padding: '0.75rem 1rem', borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border)', backgroundColor: 'var(--bg-app)',
                color: 'var(--text-primary)', outline: 'none', opacity: selectedUser ? 0.6 : 1
              }}
            />
          </div>
          {!selectedUser && (
            <div>
              <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
                Initial Password
              </label>
              <div style={{ position: 'relative' }}>
                <input 
                  type={showPassword ? "text" : "password"} 
                  value={invitePassword}
                  onChange={e => setInvitePassword(e.target.value)}
                  placeholder="Temporary password"
                  style={{
                    width: '100%', padding: '0.75rem 1rem', borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border)', backgroundColor: 'var(--bg-app)',
                    color: 'var(--text-primary)', outline: 'none', paddingRight: '2.5rem'
                  }}
                />
                <button 
                  type="button"
                  onClick={() => setShowPassword(!showPassword)} 
                  style={{ position: 'absolute', right: '0.75rem', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
          )}
          {!selectedUser && inviteRole === 'lead_executive' && (
            <div>
              <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
                Team (Optional)
              </label>
              <Select
                value={inviteTeam}
                onChange={v => setInviteTeam(v as string)}
                options={[{value: '', label: 'None'}, ...teams.map(t => ({ value: t.id, label: t.name }))]}
                style={{ padding: '0.25rem 0' }}
              />
            </div>
          )}
          {role === 'admin' && (
            <>
              <div>
                <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
                  Role
                </label>
                <Select
                  value={inviteRole}
                  onChange={v => setInviteRole(v as string)}
                  options={[
                    { value: 'lead_executive', label: 'Lead Executive' },
                    { value: 'manager', label: 'Manager' },
                    { value: 'admin', label: 'Admin' }
                  ]}
                  style={{ padding: '0.25rem 0' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
                  Branch
                </label>
                <Select
                  value={inviteBranch}
                  onChange={v => setInviteBranch(v as string)}
                  options={[{value: '', label: 'None'}, ...branches.map(b => ({ value: b.id, label: b.name }))]}
                  style={{ padding: '0.25rem 0' }}
                />
              </div>
            </>
          )}
          <div className="flex justify-between" style={{ marginTop: '1rem' }}>
            <button className="btn btn-secondary" onClick={() => setIsInviteModalOpen(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={handleCreateUser} disabled={isInviting}>
              {isInviting ? 'Saving...' : selectedUser ? 'Save Changes' : 'Create User'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal 
        isOpen={isResetModalOpen} 
        onClose={() => setIsResetModalOpen(false)} 
        title={`Reset Password: ${selectedUser?.full_name}`}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
              New Password
            </label>
            <div style={{ position: 'relative' }}>
              <input 
                type={showPassword ? "text" : "password"} 
                value={invitePassword}
                onChange={e => setInvitePassword(e.target.value)}
                placeholder="Enter new password"
                style={{
                  width: '100%', padding: '0.75rem 1rem', borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border)', backgroundColor: 'var(--bg-app)',
                  color: 'var(--text-primary)', outline: 'none', paddingRight: '2.5rem'
                }}
              />
              <button 
                type="button"
                onClick={() => setShowPassword(!showPassword)} 
                style={{ position: 'absolute', right: '0.75rem', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>
          <div className="flex justify-between" style={{ marginTop: '1rem' }}>
            <button className="btn btn-secondary" onClick={() => setIsResetModalOpen(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={handleResetPassword} disabled={isInviting}>
              {isInviting ? 'Resetting...' : 'Reset Password'}
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        isOpen={!!deleteConfirmUser}
        onClose={() => setDeleteConfirmUser(null)}
        onConfirm={() => { if (deleteConfirmUser) executeDeleteUser(deleteConfirmUser); }}
        title="Delete User"
        message="Are you sure you want to delete this user? This action cannot be undone."
        confirmText="Delete"
        isDestructive={true}
      />
    </div>
  );
};
