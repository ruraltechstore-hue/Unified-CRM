import { useState, useEffect } from 'react';
import { Card, CardSkeleton } from '../components/ui';
import { Modal, ConfirmModal } from '../components/ui/Modal';
import { Select } from '../components/ui/Select';
import { Dropdown } from '../components/ui/Dropdown';
import { ImageWithSkeleton } from '../components/ui/ImageWithSkeleton';
import { useAuth } from '../context/AuthContext';
import { useAlert } from '../context/AlertContext';
import { supabase } from '../lib/supabase';
import { Plus, Search, Building2, MoreVertical } from 'lucide-react';

interface Branch {
  id: string;
  name: string;
  slug: string;
  location: string | null;
  cover_image_url: string | null;
  is_active: boolean;
  manager_id: string | null;
  created_at: string;
  manager: { full_name: string } | null;
}

export const BranchesPage: React.FC = () => {
  const { role, user } = useAuth();
  const { showAlert } = useAlert();
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [deleteConfirmBranch, setDeleteConfirmBranch] = useState<string | null>(null);
  const [deleteStats, setDeleteStats] = useState<{teams: number, leads: number, users: number} | null>(null);
  
  // Create/Edit Branch State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingBranchId, setEditingBranchId] = useState<string | null>(null);
  const [branchName, setBranchName] = useState('');
  const [branchLocation, setBranchLocation] = useState('');
  const [coverImage, setCoverImage] = useState<File | null>(null);
  const [coverImagePreview, setCoverImagePreview] = useState<string>('');
  const [managers, setManagers] = useState<{id: string, full_name: string}[]>([]);
  const [selectedManager, setSelectedManager] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  // Branch Details State
  const [viewBranchId, setViewBranchId] = useState<string | null>(null);
  const [branchDetailsData, setBranchDetailsData] = useState<{teams: {id: string, name: string, is_active: boolean}[], leadsCount: number, usersCount: number} | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setCoverImage(file);
      setCoverImagePreview(URL.createObjectURL(file));
    }
  };

  const fetchBranches = async () => {
    setLoading(true);

    const { data, error } = await supabase
      .from('branches')
      .select(`
        id, name, slug, location, cover_image_url, is_active, manager_id, created_at,
        profiles!branches_manager_id_fkey ( full_name )
      `)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Error fetching branches:', error);
      setLoading(false);
      return;
    }

    setBranches(data.map(b => ({
      ...b,
      manager: b.profiles as unknown as { full_name: string }
    })));
    setLoading(false);
  };

  const fetchManagers = async () => {
    const { data } = await supabase
      .from('profiles')
      .select('id, full_name')
      .eq('role', 'manager');
    setManagers(data || []);
  };

  useEffect(() => {
    fetchBranches();
    fetchManagers();
  }, []);

  const openEditBranch = (branch: Branch) => {
    setEditingBranchId(branch.id);
    setBranchName(branch.name);
    setBranchLocation(branch.location || '');
    setCoverImage(null);
    setCoverImagePreview('');
    setSelectedManager(branch.manager_id || '');
    setIsModalOpen(true);
  };
  
  const openCreateBranch = () => {
    setEditingBranchId(null);
    setBranchName('');
    setBranchLocation('');
    setCoverImage(null);
    setCoverImagePreview('');
    setSelectedManager('');
    setIsModalOpen(true);
  };

  const openBranchDetails = async (branchId: string) => {
    setViewBranchId(branchId);
    setLoadingDetails(true);
    
    // Fetch teams, members, leads counts
    const [teamsRes, leadsRes, usersRes] = await Promise.all([
      supabase.from('teams').select('id, name, is_active').eq('branch_id', branchId),
      supabase.from('leads').select('id', { count: 'exact', head: true }).eq('branch_id', branchId),
      supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('branch_id', branchId)
    ]);
    
    setBranchDetailsData({
      teams: teamsRes.data || [],
      leadsCount: leadsRes.count || 0,
      usersCount: usersRes.count || 0
    });
    setLoadingDetails(false);
  };

  const handleSaveBranch = async () => {
    if (!branchName || !user) return;
    setIsCreating(true);
    
    const generatedSlug = branchName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)+/g, '');
    
    let uploadedUrl = null;
    if (coverImage) {
      const fileExt = coverImage.name.split('.').pop();
      const fileName = `${Math.random().toString(36).substring(2, 15)}.${fileExt}`;
      const { error: uploadError, data: uploadData } = await supabase.storage
        .from('branch_covers')
        .upload(fileName, coverImage);
        
      if (!uploadError && uploadData) {
        const { data: urlData } = supabase.storage.from('branch_covers').getPublicUrl(fileName);
        uploadedUrl = urlData.publicUrl;
      } else {
        console.error("Cover image upload failed:", uploadError);
      }
    }

    if (editingBranchId) {
      const updates: Record<string, string | null> = {
        name: branchName,
        slug: generatedSlug,
        location: branchLocation,
        manager_id: selectedManager || null,
      };
      if (uploadedUrl) updates.cover_image_url = uploadedUrl;
      
      const { error } = await supabase.from('branches').update(updates).eq('id', editingBranchId);
      if (!error) {
        setIsModalOpen(false);
        fetchBranches();
      } else {
        showAlert(error.message, 'Error');
      }
    } else {
      const { data: profile } = await supabase.from('profiles').select('organization_id').eq('id', user.id).single();
      if (profile?.organization_id) {
        const { error } = await supabase.from('branches').insert({
          organization_id: profile.organization_id,
          name: branchName,
          slug: generatedSlug,
          location: branchLocation,
          cover_image_url: uploadedUrl,
          manager_id: selectedManager || null,
          is_active: true
        });
        if (!error) {
          setIsModalOpen(false);
          fetchBranches();
        } else {
          showAlert(error.message, 'Error');
        }
      }
    }
    setIsCreating(false);
  };

  const executeDeleteBranch = async (branchId: string) => {
    const { error } = await supabase.from('branches').delete().eq('id', branchId);
    if (error) showAlert("Could not delete branch: " + error.message, 'Error');
    else fetchBranches();
    setDeleteConfirmBranch(null);
  };

  const confirmDelete = async (branchId: string) => {
    const [teams, leads, profiles] = await Promise.all([
      supabase.from('teams').select('id', { count: 'exact', head: true }).eq('branch_id', branchId),
      supabase.from('leads').select('id', { count: 'exact', head: true }).eq('branch_id', branchId),
      supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('branch_id', branchId)
    ]);
    setDeleteStats({
      teams: teams.count || 0,
      leads: leads.count || 0,
      users: profiles.count || 0
    });
    setDeleteConfirmBranch(branchId);
  };

  const filtered = branches.filter(b =>
    !search || b.name.toLowerCase().includes(search.toLowerCase())
  );

  if (role !== 'admin') {
    return <div>Unauthorized access.</div>;
  }

  return (
    <div>
      <div className="flex justify-between items-center" style={{ marginBottom: '2rem' }}>
        <div>
          <h2>Branches</h2>
          <p style={{ color: 'var(--text-inverse-secondary)' }}>
            {branches.length} branches in your organization
          </p>
        </div>
        <button className="btn btn-primary" onClick={openCreateBranch}>
          <Plus size={16} /> Create Branch
        </button>
      </div>

      <div style={{ marginBottom: '1.5rem' }}>
        <div className="header-search" style={{ width: '320px', backgroundColor: '#fff', borderColor: 'var(--border-light)' }}>
          <Search size={16} color="var(--text-inverse-secondary)" />
          <input
            type="text" placeholder="Search branches..."
            value={search} onChange={e => setSearch(e.target.value)}
          />
        </div>
      </div>

      {loading ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: '1.5rem' }}>
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
        </div>
      ) : filtered.length === 0 ? (
        <Card><p style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '2rem' }}>No branches found.</p></Card>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: '1.5rem' }}>
          {filtered.map(branch => (
            <Card 
              key={branch.id} 
              className="team-card cursor-pointer"
              onClick={() => openBranchDetails(branch.id)}
            >
              {branch.cover_image_url && (
                <ImageWithSkeleton
                  src={branch.cover_image_url}
                  alt={branch.name}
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
                    backgroundColor: branch.is_active ? 'var(--accent-lime-muted)' : 'rgba(239,68,68,0.1)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: branch.is_active ? 'var(--accent-lime)' : 'var(--status-lost)'
                  }}>
                    <Building2 size={22} />
                  </div>
                  <div>
                    <p style={{ fontWeight: 600, fontSize: '1rem' }}>{branch.name}</p>
                    <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                      Managed by {branch.manager?.full_name || 'Unassigned'}
                    </p>
                  </div>
                </div>
                <div className="flex gap-2 items-center">
                  <span style={{
                    padding: '0.25rem 0.75rem', borderRadius: 'var(--radius-full)',
                    fontSize: '0.7rem', fontWeight: 600, textTransform: 'uppercase',
                    backgroundColor: branch.is_active ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239,68,68,0.1)',
                    color: branch.is_active ? 'var(--status-converted)' : 'var(--status-lost)'
                  }}>
                    {branch.is_active ? 'Active' : 'Inactive'}
                  </span>
                    <Dropdown 
                      trigger={<button style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '0.25rem', color: 'var(--text-secondary)' }}><MoreVertical size={16} /></button>}
                      align="right"
                      items={[
                        { label: 'Edit Branch', onClick: () => openEditBranch(branch) },
                        { label: 'Delete Branch', onClick: () => confirmDelete(branch.id), danger: true },
                      ]}
                    />
                </div>
              </div>
              
              <div className="flex justify-between" style={{ borderTop: '1px solid var(--border)', paddingTop: '1rem' }}>
                <span style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
                  Location: {branch.location || 'Not set'}
                </span>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  Created {new Date(branch.created_at).toLocaleDateString()}
                </span>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal 
        isOpen={isModalOpen} 
        onClose={() => setIsModalOpen(false)} 
        title={editingBranchId ? "Edit Branch" : "Create New Branch"}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
              Branch Name
            </label>
            <input 
              type="text" 
              value={branchName}
              onChange={e => setBranchName(e.target.value)}
              placeholder="e.g. West Coast Operations"
              style={{
                width: '100%', padding: '0.75rem 1rem', borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border)', backgroundColor: 'var(--bg-app)',
                color: 'var(--text-primary)', outline: 'none'
              }}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
              Location
            </label>
            <input 
              type="text" 
              value={branchLocation}
              onChange={e => setBranchLocation(e.target.value)}
              placeholder="e.g. San Francisco, CA"
              style={{
                width: '100%', padding: '0.75rem 1rem', borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border)', backgroundColor: 'var(--bg-app)',
                color: 'var(--text-primary)', outline: 'none'
              }}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
              Cover Image (Optional)
            </label>
            <div style={{
              border: '2px dashed var(--border)', borderRadius: 'var(--radius-lg)', 
              padding: '2rem', textAlign: 'center', position: 'relative', overflow: 'hidden'
            }}>
              {coverImagePreview || (editingBranchId && branches.find(b=>b.id===editingBranchId)?.cover_image_url) ? (
                <>
                  <img src={coverImagePreview || branches.find(b=>b.id===editingBranchId)?.cover_image_url || ''} alt="Cover Preview" style={{ width: '100%', height: '120px', objectFit: 'cover', borderRadius: 'var(--radius-md)' }} />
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
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
              Manager (Optional)
            </label>
            <Select
              value={selectedManager}
              onChange={v => setSelectedManager(v as string)}
              placeholder="Select a manager..."
              options={[{value: '', label: 'None'}, ...managers.map(m => ({ value: m.id, label: m.full_name }))]}
              style={{ padding: '0.25rem 0' }}
            />
          </div>
          <div className="flex justify-between" style={{ marginTop: '1rem' }}>
            <button className="btn btn-secondary" onClick={() => setIsModalOpen(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={handleSaveBranch} disabled={isCreating}>
              {isCreating ? 'Saving...' : editingBranchId ? 'Save Changes' : 'Create Branch'}
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        isOpen={!!deleteConfirmBranch}
        onClose={() => setDeleteConfirmBranch(null)}
        onConfirm={() => { if (deleteConfirmBranch) executeDeleteBranch(deleteConfirmBranch); }}
        title="Delete Branch"
        message={
          <div>
            <p style={{ marginBottom: '1rem', color: 'var(--status-lost)' }}>
              Are you sure you want to delete this branch? This action cannot be undone.
            </p>
            {deleteStats && (
              <div style={{ padding: '1rem', backgroundColor: 'rgba(239, 68, 68, 0.1)', borderRadius: 'var(--radius-md)' }}>
                <p style={{ fontWeight: 600, marginBottom: '0.5rem' }}>Data that will be permanently lost:</p>
                <ul style={{ listStyleType: 'disc', paddingLeft: '1.5rem', fontSize: '0.875rem' }}>
                  <li>{deleteStats.teams} Product/Teams</li>
                  <li>{deleteStats.leads} Leads</li>
                </ul>
                <p style={{ fontWeight: 600, marginTop: '0.5rem', marginBottom: '0.5rem' }}>Data that will be unassigned:</p>
                <ul style={{ listStyleType: 'disc', paddingLeft: '1.5rem', fontSize: '0.875rem' }}>
                  <li>{deleteStats.users} Users</li>
                </ul>
              </div>
            )}
          </div>
        }
        confirmText="Delete Branch"
        isDestructive={true}
      />

      {/* Branch Details Modal */}
      {viewBranchId && (
        <Modal
          isOpen={!!viewBranchId}
          onClose={() => setViewBranchId(null)}
          title="Branch Details"
        >
          {(() => {
            const branch = branches.find(b => b.id === viewBranchId);
            if (!branch) return null;
            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', maxHeight: '70vh', overflowY: 'auto' }}>
                {branch.cover_image_url && (
                  <img 
                    src={branch.cover_image_url} 
                    alt={branch.name} 
                    style={{ width: '100%', height: '200px', objectFit: 'cover', borderRadius: 'var(--radius-lg)' }} 
                  />
                )}
                <div>
                  <h3 style={{ fontSize: '1.5rem', fontWeight: 600 }}>{branch.name}</h3>
                  <p style={{ color: 'var(--text-secondary)' }}>{branch.location || 'Location not set'}</p>
                </div>
                
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div style={{ padding: '1rem', backgroundColor: 'var(--bg-surface-hover)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)' }}>
                    <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 600 }}>Manager</p>
                    <p style={{ fontSize: '1.125rem', fontWeight: 500, marginTop: '0.25rem' }}>{branch.manager?.full_name || 'Unassigned'}</p>
                  </div>
                  <div style={{ padding: '1rem', backgroundColor: 'var(--bg-surface-hover)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)' }}>
                    <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 600 }}>Status</p>
                    <p style={{ fontSize: '1.125rem', fontWeight: 500, marginTop: '0.25rem', color: branch.is_active ? 'var(--status-converted)' : 'var(--status-lost)' }}>
                      {branch.is_active ? 'Active' : 'Inactive'}
                    </p>
                  </div>
                </div>

                {loadingDetails ? (
                  <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>Loading branch data...</div>
                ) : branchDetailsData && (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                      <div style={{ padding: '1rem', backgroundColor: 'var(--bg-surface-hover)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)' }}>
                        <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 600 }}>Total Leads</p>
                        <p style={{ fontSize: '1.125rem', fontWeight: 500, marginTop: '0.25rem' }}>{branchDetailsData.leadsCount}</p>
                      </div>
                      <div style={{ padding: '1rem', backgroundColor: 'var(--bg-surface-hover)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)' }}>
                        <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 600 }}>Total Users</p>
                        <p style={{ fontSize: '1.125rem', fontWeight: 500, marginTop: '0.25rem' }}>{branchDetailsData.usersCount}</p>
                      </div>
                    </div>

                    <div>
                      <h4 style={{ fontSize: '1rem', fontWeight: 500, marginBottom: '0.5rem' }}>Teams ({branchDetailsData.teams.length})</h4>
                      {branchDetailsData.teams.length > 0 ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                          {branchDetailsData.teams.map((t: {id: string, name: string, is_active: boolean}) => (
                            <div key={t.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.75rem', backgroundColor: 'var(--bg-app)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)' }}>
                              <span style={{ fontWeight: 500 }}>{t.name}</span>
                              <span style={{ color: t.is_active ? 'var(--status-converted)' : 'var(--status-lost)', fontSize: '0.75rem', fontWeight: 600 }}>{t.is_active ? 'Active' : 'Inactive'}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p style={{ color: 'var(--text-secondary)' }}>No teams in this branch.</p>
                      )}
                    </div>
                  </>
                )}
                
                <div className="flex justify-end mt-4">
                  <button className="btn btn-secondary" onClick={() => setViewBranchId(null)}>Close</button>
                </div>
              </div>
            );
          })()}
        </Modal>
      )}
    </div>
  );
};
