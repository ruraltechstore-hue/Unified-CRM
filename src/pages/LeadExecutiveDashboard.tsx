/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useEffect, useState } from 'react';
import { Card, KPICard } from '../components/ui';
import { DashboardSkeleton } from '../components/ui/Skeleton';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router-dom';

export const LeadExecutiveDashboard: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const [myTeams, setMyTeams] = useState<any[]>([]);

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);

      // Get Dashboard data
      const { data, error } = await supabase.rpc('analytics_le_dashboard');
      if (error) {
        console.error('Error fetching LE dashboard:', error);
      } else {
        setData(data);
      }

      // Get Assigned Teams
      if (user) {
        const { data: teamsData } = await supabase
          .from('team_members')
          .select('team_id, teams(name, description)')
          .eq('profile_id', user.id)
          .eq('status', 'active');

        setMyTeams(teamsData || []);
      }

      setLoading(false);
    };

    fetchData();
  }, [user]);



  if (loading) return <div style={{ padding: '2rem' }}><DashboardSkeleton /></div>;
  if (!data) return <div>Failed to load dashboard data.</div>;

  return (
    <div>
      <div className="flex justify-between items-center" style={{ marginBottom: '2rem' }}>
        <div>
          <h2>My Workspace</h2>
          <p style={{ color: 'var(--text-secondary)' }}>Welcome back. Here is your overview.</p>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1.5rem', marginBottom: '2rem' }}>
        <div onClick={() => navigate('/leads')} style={{ cursor: 'pointer' }}>
          <KPICard title="My Active Leads" value={data.leads?.assigned || 0} />
        </div>
        <div onClick={() => navigate('/leads')} style={{ cursor: 'pointer' }}>
          <KPICard title="Contacted Leads" value={data.leads?.contacted || 0} />
        </div>
        <div onClick={() => navigate('/follow-ups')} style={{ cursor: 'pointer' }}>
          <KPICard title="Pending Follow-ups" value={data.follow_ups?.pending || 0} />
        </div>
        <KPICard title="Conversion Rate" value={`${data.leads?.conversion_rate || 0}%`} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem', marginBottom: '2rem' }}>
        <Card onClick={() => navigate('/follow-ups')} style={{ cursor: 'pointer' }}>
          <div className="card-header">
            <span className="card-title">Follow-ups Status</span>
          </div>
          <div className="flex" style={{ flexDirection: 'column', gap: '1rem' }}>
            <div className="flex justify-between">
              <span>Overdue:</span>
              <span style={{ color: 'var(--status-lost)', fontWeight: 600 }}>{data.follow_ups?.overdue || 0}</span>
            </div>
            <div className="flex justify-between">
              <span>Completed:</span>
              <span style={{ color: 'var(--status-converted)', fontWeight: 600 }}>{data.follow_ups?.completed || 0}</span>
            </div>
          </div>
        </Card>
        <Card>
          <div className="card-header">
            <span className="card-title">Your Teams</span>
          </div>
          <div className="flex" style={{ flexDirection: 'column', gap: '1rem' }}>
            {myTeams.map((tm: any, i: number) => {
              const teamObj = Array.isArray(tm.teams) ? tm.teams[0] : tm.teams;
              return (
                <div key={i} className="flex justify-between items-center" style={{ paddingBottom: '0.75rem', borderBottom: '1px solid var(--border)' }}>
                  <div>
                    <p style={{ fontWeight: 500 }}>{teamObj?.name || 'Team'}</p>
                    <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{teamObj?.description || 'Active Member'}</p>
                  </div>
                </div>
              );
            })}
            {myTeams.length === 0 && (
              <p style={{ color: 'var(--text-secondary)' }}>You are not assigned to any teams.</p>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
};
