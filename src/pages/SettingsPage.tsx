/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState, useEffect } from 'react';
import { Card } from '../components/ui';
import { DashboardSkeleton } from '../components/ui/Skeleton';
import { supabase } from '../lib/supabase';
import { Save, Eye, EyeOff } from 'lucide-react';
import { useAlert } from '../context/AlertContext';
import { useAuth } from '../context/AuthContext';

export const SettingsPage: React.FC = () => {
  const { role } = useAuth();
  const { showAlert } = useAlert();
  const [org, setOrg] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [updatingPassword, setUpdatingPassword] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [profile, setProfile] = useState<any>(null);
  const [fullName, setFullName] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  const handleUpdatePassword = async () => {
    if (!newPassword) return;
    setUpdatingPassword(true);
    const { error } = await supabase.auth.updateUser({
      password: newPassword
    });
    if (error) {
      showAlert(error.message, 'Error');
    } else {
      showAlert('Password updated successfully', 'Success');
      setNewPassword('');
    }
    setUpdatingPassword(false);
  };

  const fetchOrg = async () => {
    setLoading(true);
    // Get current user
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      setLoading(false);
      return;
    }
    
    // Get current user's org via their profile
    const { data: prof } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .single();

    if (prof?.organization_id) {
      setProfile(prof);
      setFullName(prof.full_name || '');

      const { data, error } = await supabase
        .from('organizations')
        .select('*')
        .eq('id', prof.organization_id)
        .single();

      if (!error && data) {
        setOrg(data);
        setName(data.name);
        setSlug(data.slug);
      }
    }
    setLoading(false);
  };

  useEffect(() => {
    fetchOrg();
  }, []);

  const handleSave = async () => {
    if (!org) return;
    setSaving(true);
    const { error } = await supabase
      .from('organizations')
      .update({ name, slug })
      .eq('id', org.id);

    if (error) {
      console.error('Error saving:', error);
      showAlert(error.message, 'Error');
    } else {
      showAlert('Organization settings saved!', 'Success');
      fetchOrg();
    }
    setSaving(false);
  };

  const handleSaveProfile = async () => {
    if (!profile) return;
    setSavingProfile(true);
    const { error } = await supabase
      .from('profiles')
      .update({ full_name: fullName })
      .eq('id', profile.id);

    if (error) {
      console.error('Error saving profile:', error);
      showAlert(error.message, 'Error');
    } else {
      showAlert('Profile updated successfully!', 'Success');
      fetchOrg();
    }
    setSavingProfile(false);
  };

  if (loading) return <div style={{ padding: '2rem' }}><DashboardSkeleton /></div>;
  if (!org) return <div style={{ padding: '2rem' }}>Could not load organization settings.</div>;

  return (
    <div>
      <div style={{ marginBottom: '2rem' }}>
        <h2>{role === 'admin' ? 'Organization Settings' : 'Account Settings'}</h2>
        <p style={{ color: 'var(--text-inverse-secondary)' }}>
          {role === 'admin' ? 'Manage your organization configuration' : 'Manage your personal account'}
        </p>
      </div>

      <div style={{ maxWidth: '600px', display: 'flex', flexDirection: 'column', gap: '2rem' }}>
        <Card>
          <h3 style={{ marginBottom: '1.5rem', fontSize: '1rem', fontWeight: 600 }}>Personal Information</h3>
          
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.875rem', color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>
                Full Name
              </label>
              <input
                type="text" value={fullName} onChange={e => setFullName(e.target.value)}
                style={{
                  width: '100%', padding: '0.75rem', borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--bg-surface-hover)', border: '1px solid var(--border)',
                  color: 'var(--text-primary)', outline: 'none'
                }}
              />
            </div>
          </div>

          <div style={{ marginTop: '2rem', borderTop: '1px solid var(--border)', paddingTop: '1.5rem' }}>
            <button className="btn btn-primary" onClick={handleSaveProfile} disabled={savingProfile || !fullName}>
              <Save size={16} /> {savingProfile ? 'Saving...' : 'Update Profile'}
            </button>
          </div>
        </Card>

        {role === 'admin' && (
          <Card>
            <h3 style={{ marginBottom: '1.5rem', fontSize: '1rem', fontWeight: 600 }}>General</h3>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.875rem', color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>
                Organization Name
              </label>
              <input
                type="text" value={name} onChange={e => setName(e.target.value)}
                style={{
                  width: '100%', padding: '0.75rem', borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--bg-surface-hover)', border: '1px solid var(--border)',
                  color: 'var(--text-primary)', outline: 'none'
                }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.875rem', color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>
                Organization Slug
              </label>
              <input
                type="text" value={slug} onChange={e => setSlug(e.target.value)}
                style={{
                  width: '100%', padding: '0.75rem', borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--bg-surface-hover)', border: '1px solid var(--border)',
                  color: 'var(--text-primary)', outline: 'none'
                }}
              />
              <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
                URL-safe identifier (lowercase, hyphens only)
              </p>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.875rem', color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>
                Organization ID
              </label>
              <input
                type="text" value={org.id} readOnly
                style={{
                  width: '100%', padding: '0.75rem', borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--bg-surface-hover)', border: '1px solid var(--border)',
                  color: 'var(--text-secondary)', outline: 'none', fontFamily: 'monospace', fontSize: '0.8rem'
                }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.875rem', color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>
                Created
              </label>
              <p style={{ fontSize: '0.875rem' }}>{new Date(org.created_at).toLocaleString()}</p>
            </div>
          </div>

            <div style={{ marginTop: '2rem', borderTop: '1px solid var(--border)', paddingTop: '1.5rem' }}>
              <button className="btn btn-primary" onClick={handleSave} disabled={saving}>
                <Save size={16} /> {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </Card>
        )}

        <Card>
            <h3 style={{ marginBottom: '1.5rem', fontSize: '1rem', fontWeight: 600 }}>Security</h3>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.875rem', color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>
                  New Password
                </label>
                <div style={{ position: 'relative' }}>
                  <input
                    type={showPassword ? 'text' : 'password'} value={newPassword} onChange={e => setNewPassword(e.target.value)}
                    placeholder="Enter new password"
                    style={{
                      width: '100%', padding: '0.75rem', borderRadius: 'var(--radius-sm)',
                      backgroundColor: 'var(--bg-surface-hover)', border: '1px solid var(--border)',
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
            </div>

            <div style={{ marginTop: '2rem', borderTop: '1px solid var(--border)', paddingTop: '1.5rem' }}>
              <button className="btn btn-primary" onClick={handleUpdatePassword} disabled={updatingPassword || !newPassword}>
                <Save size={16} /> {updatingPassword ? 'Updating...' : 'Update Password'}
              </button>
            </div>
        </Card>
      </div>
    </div>
  );
};
