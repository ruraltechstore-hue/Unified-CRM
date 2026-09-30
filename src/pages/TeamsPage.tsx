/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState, useEffect } from 'react';
import { Card, CardSkeleton } from '../components/ui';
import { Modal, ConfirmModal } from '../components/ui/Modal';
import { Select } from '../components/ui/Select';
import { Dropdown } from '../components/ui/Dropdown';
import { ImageWithSkeleton } from '../components/ui/ImageWithSkeleton';
import { useAuth } from '../context/AuthContext';
import { useAlert } from '../context/AlertContext';
import { supabase } from '../lib/supabase';
import { Plus, Search, Users as UsersIcon, MoreVertical } from 'lucide-react';

interface Team {
  id: string;
  name: string;
  description: string | null;
  is_active: boolean;
  manager_id?: string | null;
  branch_id: string;
  cover_image_url: string | null;
  created_at: string;
  manager?: { full_name: string } | null;
  branch?: { name: string, profiles?: { full_name: string } | null } | null;
  member_count?: number;
}

export const TeamsPage: React.FC = () => {
  const { role, user, branchId } = useAuth();
  const { showAlert } = useAlert();
  const [teams, setTeams] = useState<Team[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterBranch, setFilterBranch] = useState<string>('all');
  const [branches, setBranches] = useState<{id: string, name: string}[]>([]);
  const [deleteConfirmTeam, setDeleteConfirmTeam] = useState<string | null>(null);
  const [deleteStats, setDeleteStats] = useState<{members: number, leads: number} | null>(null);
  const [removeMemberConfirm, setRemoveMemberConfirm] = useState<string | null>(null);
  
  // Create/Edit Team State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [teamName, setTeamName] = useState('');
  const [teamDesc, setTeamDesc] = useState('');
  const [coverImage, setCoverImage] = useState<File | null>(null);
  const [coverImagePreview, setCoverImagePreview] = useState<string | null>(null);
  const [selectedBranch, setSelectedBranch] = useState('');
  const [selectedBranches, setSelectedBranches] = useState<string[]>([]);
  const [isCreating, setIsCreating] = useState(false);
  
  // Manage Members State
  const [isMembersModalOpen, setIsMembersModalOpen] = useState(false);
  const [activeTeamId, setActiveTeamId] = useState<string | null>(null);
  const [leadExecutives, setLeadExecutives] = useState<any[]>([]);
  const [teamMembers, setTeamMembers] = useState<any[]>([]);
  
  // Team Details State
  const [viewTeamId, setViewTeamId] = useState<string | null>(null);

  const fetchTeams = async () => {
    setLoading(true);

    const { data, error } = await supabase
      .from('teams')
      .select(`
        id, name, description, is_active, branch_id, cover_image_url, created_at,
        branches ( name, profiles:manager_id ( full_name ) )
      `)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Error fetching teams:', error);
      setLoading(false);
      return;
    }

    // Fetch member counts per team
    const teamsWithCounts: Team[] = [];
    for (const t of (data || [])) {
      const { count } = await supabase
        .from('team_members')
        .select('*', { count: 'exact', head: true })
        .eq('team_id', t.id)
        .eq('status', 'active');
      
      teamsWithCounts.push({
        ...t,
        branch: t.branches as any,
        member_count: count || 0,
      });
    }

    setTeams(teamsWithCounts);
    setLoading(false);
  };


  const fetchBranches = async () => {
    if (role === 'admin') {
      const { data } = await supabase.from('branches').select('id, name');
      setBranches(data || []);
    }
  };

  useEffect(() => {
    fetchTeams();
    fetchBranches();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role]);

  const openEditTeam = (team: Team) => {
    setEditingTeamId(team.id);
    setTeamName(team.name);
    setTeamDesc(team.description || '');
    setSelectedBranch(team.branch_id);
    setSelectedBranches([]);
    setCoverImage(null);
    setCoverImagePreview(null);
    setIsModalOpen(true);
  };
  
  const openCreateTeam = () => {
    setEditingTeamId(null);
    setTeamName('');
    setTeamDesc('');
    setSelectedBranch('');
    setSelectedBranches([]);
    setCoverImage(null);
    setCoverImagePreview(null);
    setIsModalOpen(true);
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setCoverImage(e.target.files[0]);
      setCoverImagePreview(URL.createObjectURL(e.target.files[0]));
    }
  };

  const handleSaveTeam = async () => {
    if (!teamName || !user) return;
    if (role === 'admin' && !editingTeamId && selectedBranches.length === 0) {
      showAlert('Please select at least one branch', 'Error');
      return;
    }
    if (role === 'admin' && editingTeamId && !selectedBranch) {
      showAlert('Please select a branch', 'Error');
      return;
    }
    setIsCreating(true);
    
    let uploadedUrl = null;
    if (coverImage) {
      const fileExt = coverImage.name.split('.').pop();
      const fileName = `${Math.random().toString(36).substring(2, 15)}.${fileExt}`;
      const { error: uploadError, data: uploadData } = await supabase.storage
        .from('team_covers')
        .upload(fileName, coverImage);
        
      if (!uploadError && uploadData) {
        const { data: urlData } = supabase.storage.from('team_covers').getPublicUrl(fileName);
        uploadedUrl = urlData.publicUrl;
      } else {
        console.error("Cover image upload failed:", uploadError);
      }
    }
    
    if (editingTeamId) {
      const updates: any = {
        name: teamName,
        description: teamDesc,
      };
      if (role === 'admin' && selectedBranch) updates.branch_id = selectedBranch;
      if (uploadedUrl) updates.cover_image_url = uploadedUrl;
      
      const { error } = await supabase.from('teams').update(updates).eq('id', editingTeamId);
      if (!error) {
        setIsModalOpen(false);
        fetchTeams();
      } else {
        showAlert(error.message, 'Error');
      }
    } else {
      const { data: profile } = await supabase.from('profiles').select('organization_id').eq('id', user.id).single();
      if (profile?.organization_id) {
        let insertData: any;
        if (role === 'admin') {
          insertData = selectedBranches.map(bId => ({
            organization_id: profile.organization_id,
            branch_id: bId,
            name: teamName,
            description: teamDesc,
            cover_image_url: uploadedUrl,
            is_active: true
          }));
        } else {
          insertData = [{
            organization_id: profile.organization_id,
            branch_id: branchId,
            name: teamName,
            description: teamDesc,
            cover_image_url: uploadedUrl,
            is_active: true
          }];
        }
        
        const { error } = await supabase.from('teams').insert(insertData);
        if (!error) {
          setIsModalOpen(false);
          fetchTeams();
        } else {
          showAlert(error.message, 'Error');
        }
      }
    }
    setIsCreating(false);
  };

  const executeDeleteTeam = async (teamId: string) => {
    const { error } = await supabase.from('teams').delete().eq('id', teamId);
    if (error) showAlert("Could not delete team: " + error.message, 'Error');
    else fetchTeams();
    setDeleteConfirmTeam(null);
  };

  const confirmDelete = async (teamId: string) => {
    const [members, leads] = await Promise.all([
      supabase.from('team_members').select('id', { count: 'exact', head: true }).eq('team_id', teamId),
      supabase.from('leads').select('id', { count: 'exact', head: true }).eq('team_id', teamId)
    ]);
    setDeleteStats({
      members: members.count || 0,
      leads: leads.count || 0
    });
    setDeleteConfirmTeam(teamId);
  };

  const openManageMembers = async (teamId: string) => {
    setActiveTeamId(teamId);
    setIsMembersModalOpen(true);
    
    const { data: les } = await supabase
      .from('profiles')
      .select('id, full_name, email')
      .eq('role', 'lead_executive');
    setLeadExecutives(les || []);
      
    const { data: members } = await supabase
      .from('team_members')
      .select('profile_id, status')
      .eq('team_id', teamId)
      .eq('status', 'active');
    setTeamMembers(members || []);
  };

  const executeRemoveMember = async (profileId: string) => {
    if (!activeTeamId) return;
    
    // Needs delete or status='removed' based on your RLS/schema
    const { error } = await supabase.from('team_members')
      .update({ status: 'removed', left_at: new Date().toISOString() })
      .eq('team_id', activeTeamId)
      .eq('profile_id', profileId)
      .eq('status', 'active');
      
    if (error) {
      showAlert('Error removing member: ' + error.message, 'Error');
      console.error('Remove error:', error);
    } else {
      setTeamMembers(teamMembers.filter(m => m.profile_id !== profileId));
    }
  };

  const handleToggleMember = async (profileId: string, isMember: boolean) => {
    if (!activeTeamId) return;
    if (isMember) {
      setRemoveMemberConfirm(profileId);
    } else {
      // Insert to create a new active membership record
      const { error } = await supabase.from('team_members').insert({
        team_id: activeTeamId,
        profile_id: profileId,
        status: 'active'
      });
      
      if (error) {
        showAlert('Error adding member: ' + error.message, 'Error');
        console.error('Insert error:', error);
      } else {
        setTeamMembers([...teamMembers, { profile_id: profileId, status: 'active' }]);
      }
    }
    fetchTeams();
  };

  const filtered = teams.filter(t => {
    const matchesSearch = !search || t.name.toLowerCase().includes(search.toLowerCase());
    const matchesBranch = filterBranch === 'all' || t.branch_id === filterBranch;
    return matchesSearch && matchesBranch;
  });

  return (
    <div>
      <div className="flex justify-between items-center" style={{ marginBottom: '2rem' }}>
        <div>
          <h2>Teams</h2>
          <p style={{ color: 'var(--text-inverse-secondary)' }}>
            {teams.length} teams in your organization
          </p>
        </div>
        {role === 'admin' && (
          <button className="btn btn-primary" onClick={openCreateTeam}>
            <Plus size={16} /> Create Team
          </button>
        )}
      </div>

      {/* Search */}
      <div style={{ marginBottom: '1.5rem', display: 'flex', gap: '1rem' }}>
        <div className="header-search" style={{ width: '320px', backgroundColor: '#fff', borderColor: 'var(--border-light)' }}>
          <Search size={16} color="var(--text-inverse-secondary)" />
          <input
            type="text" placeholder="Search teams..."
            value={search} onChange={e => setSearch(e.target.value)}
          />
        </div>
        {role === 'admin' && (
          <div style={{ width: '240px' }}>
            <Select
              value={filterBranch}
              onChange={v => setFilterBranch(v as string)}
              options={[{value: 'all', label: 'All Branches'}, ...branches.map(b => ({ value: b.id, label: b.name }))]}
            />
          </div>
        )}
      </div>

      {loading ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: '1.5rem' }}>
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
        </div>
      ) : filtered.length === 0 ? (
        <Card><p style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '2rem' }}>No teams found.</p></Card>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: '1.5rem' }}>
          {filtered.map(team => (
            <Card 
              key={team.id} 
              className="team-card cursor-pointer"
              onClick={() => setViewTeamId(team.id)}
            >
              {team.cover_image_url && (
                <ImageWithSkeleton
                  src={team.cover_image_url}
                  alt={team.name}
                  containerStyle={{
                    height: '100px', margin: '-1.5rem -1.5rem 1rem -1.5rem',
                    borderTopLeftRadius: 'var(--radius-lg)', borderTopRightRadius: 'var(--radius-lg)'
                  }}
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              )}
              <div className="flex justify-between items-center" style={{ marginBottom: '1rem' }}>
                <div className="flex items-center gap-4">
                  <div style={{
                    width: '44px', height: '44px', borderRadius: 'var(--radius-md)',
                    backgroundColor: team.is_active ? 'var(--accent-lime-muted)' : 'rgba(239,68,68,0.1)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: team.is_active ? 'var(--accent-lime)' : 'var(--status-lost)'
                  }}>
                    <UsersIcon size={22} />
                  </div>
                  <div>
                    <p style={{ fontWeight: 600, fontSize: '1rem' }}>{team.name}</p>
                    <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                      Managed by {team.branch?.profiles?.full_name || 'Unassigned'} 
                      {role === 'admin' && team.branch?.name ? ` • ${team.branch.name}` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex gap-2 items-center">
                  <span style={{
                    padding: '0.25rem 0.75rem', borderRadius: 'var(--radius-full)',
                    fontSize: '0.7rem', fontWeight: 600, textTransform: 'uppercase',
                    backgroundColor: team.is_active ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239,68,68,0.1)',
                    color: team.is_active ? 'var(--status-converted)' : 'var(--status-lost)'
                  }}>
                    {team.is_active ? 'Active' : 'Inactive'}
                  </span>
                  {(role === 'admin' || role === 'manager') && (
                    <Dropdown 
                      trigger={<button style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '0.25rem', color: 'var(--text-secondary)' }}><MoreVertical size={16} /></button>}
                      align="right"
                      items={[
                        { label: 'Edit Team', onClick: () => openEditTeam(team) },
                        ...(role === 'admin' ? [{ label: 'Delete Team', onClick: () => confirmDelete(team.id), danger: true }] : []),
                      ]}
                    />
                  )}
                </div>
              </div>
              {team.description && (
                <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
                  {team.description}
                </p>
              )}
              <div className="flex justify-between" style={{ borderTop: '1px solid var(--border)', paddingTop: '1rem' }}>
                <span style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
                  {team.member_count} member{team.member_count !== 1 ? 's' : ''}
                </span>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  Created {new Date(team.created_at).toLocaleDateString()}
                </span>
              </div>
              
              {role !== 'admin' && (
                <div style={{ marginTop: '1rem' }}>
                  <button 
                    className="btn btn-secondary" 
                    style={{ width: '100%', justifyContent: 'center' }}
                    onClick={(e) => { e.stopPropagation(); openManageMembers(team.id); }}
                  >
                    {role === 'lead_executive' ? 'View Members' : 'Manage Members'}
                  </button>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      <Modal 
        isOpen={isModalOpen} 
        onClose={() => setIsModalOpen(false)} 
        title={editingTeamId ? "Edit Team" : "Create New Team"}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
              Team Name
            </label>
            <input 
              type="text" 
              value={teamName}
              onChange={e => setTeamName(e.target.value)}
              placeholder="e.g. Enterprise Sales"
              style={{
                width: '100%', padding: '0.75rem 1rem', borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border)', backgroundColor: 'var(--bg-app)',
                color: 'var(--text-primary)', outline: 'none'
              }}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
              Description
            </label>
            <textarea 
              value={teamDesc}
              onChange={e => setTeamDesc(e.target.value)}
              placeholder="What does this team do?"
              rows={3}
              style={{
                width: '100%', padding: '0.75rem 1rem', borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border)', backgroundColor: 'var(--bg-app)',
                color: 'var(--text-primary)', outline: 'none', resize: 'vertical'
              }}
            />
          </div>

          {role === 'admin' && (
            <div>
              <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
                Branch {editingTeamId ? '' : '(Select one or more)'}
              </label>
              {editingTeamId ? (
                <Select
                  value={selectedBranch}
                  onChange={v => setSelectedBranch(v as string)}
                  placeholder="Select a branch..."
                  options={branches.map(b => ({ value: b.id, label: b.name }))}
                  style={{ padding: '0.25rem 0' }}
                />
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', maxHeight: '150px', overflowY: 'auto', padding: '0.75rem', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-app)' }}>
                  {branches.map(b => (
                    <label key={b.id} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', cursor: 'pointer', fontSize: '0.875rem', color: 'var(--text-primary)' }}>
                      <input 
                        type="checkbox" 
                        checked={selectedBranches.includes(b.id)}
                        onChange={(e) => {
                          if (e.target.checked) setSelectedBranches([...selectedBranches, b.id]);
                          else setSelectedBranches(selectedBranches.filter(id => id !== b.id));
                        }}
                        style={{ accentColor: 'var(--accent-lime)', width: '16px', height: '16px' }}
                      />
                      {b.name}
                    </label>
                  ))}
                  {branches.length === 0 && <span style={{color: 'var(--text-secondary)', fontSize: '0.875rem'}}>No branches available</span>}
                </div>
              )}
            </div>
          )}
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
              Cover Image (Optional)
            </label>
            <div style={{
              border: '2px dashed var(--border)', borderRadius: 'var(--radius-lg)', 
              padding: '2rem', textAlign: 'center', position: 'relative', overflow: 'hidden'
            }}>
              {coverImagePreview || (editingTeamId && teams.find(t=>t.id===editingTeamId)?.cover_image_url) ? (
                <>
                  <img src={coverImagePreview || teams.find(t=>t.id===editingTeamId)?.cover_image_url || ''} alt="Cover Preview" style={{ width: '100%', height: '120px', objectFit: 'cover', borderRadius: 'var(--radius-md)' }} />
                  <div style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: 0, transition: 'opacity 0.2s', cursor: 'pointer' }}
                       onMouseEnter={e => e.currentTarget.style.opacity = '1'}
                       onMouseLeave={e => e.currentTarget.style.opacity = '0'}
                  >
                    <span style={{ color: 'white', fontWeight: 500 }}>Change Image</span>
                    <input type="file" accept="image/*" onChange={handleFileSelect} style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }} />
                  </div>
                </>
              ) : (
                <>
                  <div style={{ color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>Drag & drop or click to upload cover</div>
                  <button className="btn btn-secondary btn-sm" style={{ pointerEvents: 'none' }}>Select Image</button>
                  <input type="file" accept="image/*" onChange={handleFileSelect} style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }} />
                </>
              )}
            </div>
          </div>
          <div className="flex justify-between" style={{ marginTop: '1rem' }}>
            <button className="btn btn-secondary" onClick={() => setIsModalOpen(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={handleSaveTeam} disabled={isCreating}>
              {isCreating ? 'Saving...' : editingTeamId ? 'Save Changes' : 'Create Team'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={isMembersModalOpen}
        onClose={() => setIsMembersModalOpen(false)}
        title={role === 'manager' ? "Manage Team Members" : "Team Members"}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', maxHeight: '60vh', overflowY: 'auto' }}>
          {role === 'manager' && (
            <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>Assign Lead Executives to this team.</p>
          )}
          {leadExecutives.map(le => {
            const isMember = teamMembers.some(m => m.profile_id === le.id);
            
            // If not a manager, only show current members
            if (role !== 'manager' && !isMember) return null;
            
            return (
              <div key={le.id} className="flex justify-between items-center" style={{ padding: '0.75rem', backgroundColor: 'var(--bg-surface-hover)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)' }}>
                <div>
                  <p style={{ fontWeight: 500, fontSize: '0.875rem' }}>{le.full_name}</p>
                  <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{le.email}</p>
                </div>
                {role === 'manager' ? (
                  <button 
                    className={isMember ? 'btn btn-secondary' : 'btn btn-primary'}
                    style={{ padding: '0.4rem 0.75rem', fontSize: '0.75rem' }}
                    onClick={() => handleToggleMember(le.id, isMember)}
                  >
                    {isMember ? 'Remove' : 'Add to Team'}
                  </button>
                ) : (
                  <span style={{ color: 'var(--status-converted)', fontSize: '0.75rem', fontWeight: 600 }}>Member</span>
                )}
              </div>
            );
          })}
          {leadExecutives.length === 0 && (
            <p style={{ color: 'var(--text-secondary)', textAlign: 'center' }}>No Lead Executives found.</p>
          )}
        </div>
      </Modal>

      <ConfirmModal
        isOpen={!!deleteConfirmTeam}
        onClose={() => setDeleteConfirmTeam(null)}
        onConfirm={() => { if (deleteConfirmTeam) executeDeleteTeam(deleteConfirmTeam); }}
        title="Delete Team"
        message={
          <div>
            <p style={{ marginBottom: '1rem', color: 'var(--status-lost)' }}>
              Are you sure you want to delete this team? This action cannot be undone.
            </p>
            {deleteStats && (
              <div style={{ padding: '1rem', backgroundColor: 'rgba(239, 68, 68, 0.1)', borderRadius: 'var(--radius-md)' }}>
                <p style={{ fontWeight: 600, marginBottom: '0.5rem' }}>Data that will be permanently lost:</p>
                <ul style={{ listStyleType: 'disc', paddingLeft: '1.5rem', fontSize: '0.875rem' }}>
                  <li>{deleteStats.members} Team Memberships</li>
                  <li>{deleteStats.leads} Leads</li>
                </ul>
              </div>
            )}
          </div>
        }
        confirmText="Delete Team"
        isDestructive={true}
      />

      <ConfirmModal
        isOpen={!!removeMemberConfirm}
        onClose={() => setRemoveMemberConfirm(null)}
        onConfirm={() => { if (removeMemberConfirm) executeRemoveMember(removeMemberConfirm); }}
        title="Remove Member"
        message="Are you sure you want to remove this member from the team?"
        confirmText="Remove"
        isDestructive={true}
      />

      {/* Team Details Modal */}
      {viewTeamId && (
        <Modal
          isOpen={!!viewTeamId}
          onClose={() => setViewTeamId(null)}
          title="Team Details"
        >
          {(() => {
            const team = teams.find(t => t.id === viewTeamId);
            if (!team) return null;
            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', maxHeight: '70vh', overflowY: 'auto' }}>
                {team.cover_image_url && (
                  <img 
                    src={team.cover_image_url} 
                    alt={team.name} 
                    style={{ width: '100%', height: '200px', objectFit: 'cover', borderRadius: 'var(--radius-lg)' }} 
                  />
                )}
                <div>
                  <h3 style={{ fontSize: '1.5rem', fontWeight: 600 }}>{team.name}</h3>
                  <p style={{ color: 'var(--text-secondary)' }}>Branch: {team.branch?.name || 'Not assigned'}</p>
                </div>
                
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div style={{ padding: '1rem', backgroundColor: 'var(--bg-surface-hover)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)' }}>
                    <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 600 }}>Manager</p>
                    <p style={{ fontSize: '1.125rem', fontWeight: 500, marginTop: '0.25rem' }}>{team.branch?.profiles?.full_name || 'Unassigned'}</p>
                  </div>
                  <div style={{ padding: '1rem', backgroundColor: 'var(--bg-surface-hover)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)' }}>
                    <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 600 }}>Total Members</p>
                    <p style={{ fontSize: '1.125rem', fontWeight: 500, marginTop: '0.25rem' }}>{team.member_count}</p>
                  </div>
                </div>
                
                <div>
                  <h4 style={{ fontSize: '1rem', fontWeight: 500, marginBottom: '0.5rem' }}>Description</h4>
                  <p style={{ color: 'var(--text-secondary)', lineHeight: '1.6' }}>
                    {team.description || 'No description provided.'}
                  </p>
                </div>
                
                <div className="flex justify-end mt-4">
                  <button className="btn btn-secondary" onClick={() => setViewTeamId(null)}>Close</button>
                </div>
              </div>
            );
          })()}
        </Modal>
      )}
    </div>
  );
};
