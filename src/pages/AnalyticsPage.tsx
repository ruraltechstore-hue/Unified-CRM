/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState, useEffect } from 'react';
import { Card, KPICard } from '../components/ui';
import { ConversionFunnelChart, UserRolesChart } from '../components/ui/Charts';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { ArrowUp, ArrowDown, ArrowUpDown } from 'lucide-react';

export const AnalyticsPage: React.FC = () => {
  const { role } = useAuth();
  const [data, setData] = useState<any>(null);
  const [teamPerf, setTeamPerf] = useState<any[]>([]);
  const [workload, setWorkload] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Admin Team Performance Sorting
  type TeamPerfSortField = 'team_name' | 'manager_name' | 'member_count' | 'active_leads' | 'converted_leads' | 'conversion_rate';
  const [teamSortField, setTeamSortField] = useState<TeamPerfSortField>('active_leads');
  const [teamSortDirection, setTeamSortDirection] = useState<'asc' | 'desc'>('desc');

  const handleTeamSort = (field: TeamPerfSortField) => {
    if (teamSortField === field) {
      setTeamSortDirection(teamSortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setTeamSortField(field);
      setTeamSortDirection('desc');
    }
  };

  // Manager Executive Workload Sorting
  type WorkloadSortField = 'full_name' | 'active_leads' | 'converted' | 'pending_follow_ups' | 'overdue_follow_ups' | 'conversion_rate';
  const [workloadSortField, setWorkloadSortField] = useState<WorkloadSortField>('active_leads');
  const [workloadSortDirection, setWorkloadSortDirection] = useState<'asc' | 'desc'>('desc');

  const handleWorkloadSort = (field: WorkloadSortField) => {
    if (workloadSortField === field) {
      setWorkloadSortDirection(workloadSortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setWorkloadSortField(field);
      setWorkloadSortDirection('desc');
    }
  };

  useEffect(() => {
    const fetchAnalytics = async () => {
      setLoading(true);

      if (role === 'admin') {
        const [dashRes, teamRes] = await Promise.all([
          supabase.rpc('analytics_admin_dashboard'),
          supabase.rpc('analytics_admin_team_performance'),
        ]);
        if (!dashRes.error) setData(dashRes.data);
        if (!teamRes.error) setTeamPerf(teamRes.data || []);
      } else if (role === 'manager') {
        const [dashRes, workRes] = await Promise.all([
          supabase.rpc('analytics_manager_dashboard'),
          supabase.rpc('analytics_manager_employee_workload'),
        ]);
        if (!dashRes.error) setData(dashRes.data);
        if (!workRes.error) setWorkload(workRes.data || []);
      } else {
        const { data: leData } = await supabase.rpc('analytics_le_dashboard');
        setData(leData);
      }

      setLoading(false);
    };

    fetchAnalytics();
  }, [role]);

  if (loading) return <div style={{ padding: '2rem' }}>Loading analytics...</div>;
  if (!data) return <div style={{ padding: '2rem' }}>Failed to load analytics data.</div>;

  const sortedTeamPerf = [...teamPerf].sort((a, b) => {
    const aVal = a[teamSortField];
    const bVal = b[teamSortField];
    if (aVal < bVal) return teamSortDirection === 'asc' ? -1 : 1;
    if (aVal > bVal) return teamSortDirection === 'asc' ? 1 : -1;
    return 0;
  });

  const sortedWorkload = [...workload].sort((a, b) => {
    const aVal = a[workloadSortField];
    const bVal = b[workloadSortField];
    if (aVal < bVal) return workloadSortDirection === 'asc' ? -1 : 1;
    if (aVal > bVal) return workloadSortDirection === 'asc' ? 1 : -1;
    return 0;
  });

  const renderTeamSortHeader = (field: TeamPerfSortField, label: string) => (
    <th 
      key={field}
      onClick={() => handleTeamSort(field)} 
      style={{ cursor: 'pointer', userSelect: 'none' }}
    >
      <div className="flex items-center gap-1">
        {label}
        {teamSortField === field ? (
          teamSortDirection === 'asc' ? <ArrowUp size={14} color="var(--accent-primary)" /> : <ArrowDown size={14} color="var(--accent-primary)" />
        ) : (
          <ArrowUpDown size={14} color="var(--text-secondary)" style={{ opacity: 0.3 }} />
        )}
      </div>
    </th>
  );

  const renderWorkloadSortHeader = (field: WorkloadSortField, label: string) => (
    <th 
      key={field}
      onClick={() => handleWorkloadSort(field)} 
      style={{ cursor: 'pointer', userSelect: 'none' }}
    >
      <div className="flex items-center gap-1">
        {label}
        {workloadSortField === field ? (
          workloadSortDirection === 'asc' ? <ArrowUp size={14} color="var(--accent-primary)" /> : <ArrowDown size={14} color="var(--accent-primary)" />
        ) : (
          <ArrowUpDown size={14} color="var(--text-secondary)" style={{ opacity: 0.3 }} />
        )}
      </div>
    </th>
  );

  return (
    <div>
      <div style={{ marginBottom: '2rem' }}>
        <h2>Analytics</h2>
        <p style={{ color: 'var(--text-inverse-secondary)' }}>
          {role === 'admin' ? 'Organization-wide' : role === 'manager' ? 'Team' : 'Personal'} performance insights
        </p>
      </div>

      {/* Admin Analytics */}
      {role === 'admin' && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1.5rem', marginBottom: '2rem' }}>
            <KPICard title="Total Leads" value={data.leads?.total || 0} />
            <KPICard title="Created This Period" value={data.leads?.created_in_period || 0} />
            <KPICard title="Conversion Rate" value={`${data.conversion_rate || 0}%`} />
            <KPICard title="Overdue Follow-ups" value={data.follow_ups?.overdue || 0} />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '1.5rem', marginBottom: '2rem' }}>
            <Card>
              <div className="card-header"><span className="card-title">User Roles</span></div>
              <UserRolesChart data={[
                { name: 'Admins', value: data.users?.admins || 0 },
                { name: 'Managers', value: data.users?.managers || 0 },
                { name: 'Executives', value: data.users?.lead_executives || 0 }
              ].filter(d => d.value > 0)} />
            </Card>
            <div style={{ gridColumn: 'span 2' }}>
              <Card>
                <div className="card-header"><span className="card-title">Lead Status Distribution</span></div>
                <ConversionFunnelChart data={(data.lead_status_distribution || []).map((d: any) => ({
                  name: d.status.replace('_', ' '),
                  value: d.count
                }))} />
              </Card>
            </div>
          </div>

          <Card>
            <div className="card-header"><span className="card-title">Team Performance</span></div>
            <div className="table-container">
                <table className="table">
                  <thead>
                    <tr>
                      {renderTeamSortHeader('team_name', 'Team')}
                      {renderTeamSortHeader('manager_name', 'Manager')}
                      {renderTeamSortHeader('member_count', 'Members')}
                      {renderTeamSortHeader('active_leads', 'Active Leads')}
                      {renderTeamSortHeader('converted_leads', 'Converted')}
                      {renderTeamSortHeader('conversion_rate', 'Rate')}
                    </tr>
                  </thead>
                  <tbody>
                    {sortedTeamPerf.map((t: any) => (
                      <tr key={t.team_id}>
                        <td style={{ fontWeight: 500 }}>{t.team_name}</td>
                        <td style={{ color: 'var(--text-secondary)' }}>{t.manager_name}</td>
                        <td>{t.member_count}</td>
                        <td>{t.active_leads}</td>
                        <td>{t.converted_leads}</td>
                        <td style={{ color: 'var(--accent-lime)' }}>{t.conversion_rate}%</td>
                      </tr>
                    ))}
                    {sortedTeamPerf.length === 0 && <tr><td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>No team data.</td></tr>}
                  </tbody>
                </table>
              </div>
            </Card>
        </>
      )}

      {/* Manager Analytics */}
      {role === 'manager' && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1.5rem', marginBottom: '2rem' }}>
            <KPICard title="My Teams" value={data.my_teams || 0} />
            <KPICard title="My Executives" value={data.my_lead_executives || 0} />
            <KPICard title="Total Leads" value={data.leads?.total || 0} />
            <KPICard title="Converted" value={data.leads?.converted || 0} />
          </div>
          <Card>
            <div className="card-header"><span className="card-title">Executive Workload</span></div>
            <div className="table-container">
              <table className="table">
                <thead>
                  <tr>
                    {renderWorkloadSortHeader('full_name', 'Executive')}
                    {renderWorkloadSortHeader('active_leads', 'Active Leads')}
                    {renderWorkloadSortHeader('converted', 'Converted')}
                    {renderWorkloadSortHeader('pending_follow_ups', 'Pending Follow-ups')}
                    {renderWorkloadSortHeader('overdue_follow_ups', 'Overdue')}
                    {renderWorkloadSortHeader('conversion_rate', 'Rate')}
                  </tr>
                </thead>
                <tbody>
                  {sortedWorkload.map((w: any) => (
                    <tr key={w.profile_id}>
                      <td style={{ fontWeight: 500 }}>{w.full_name}</td>
                      <td>{w.active_leads}</td>
                      <td>{w.converted}</td>
                      <td>{w.pending_follow_ups}</td>
                      <td style={{ color: w.overdue_follow_ups > 0 ? 'var(--status-lost)' : 'inherit' }}>{w.overdue_follow_ups}</td>
                      <td style={{ color: 'var(--accent-lime)' }}>{w.conversion_rate}%</td>
                    </tr>
                  ))}
                  {sortedWorkload.length === 0 && <tr><td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>No workload data.</td></tr>}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      {/* LE Analytics */}
      {role === 'lead_executive' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1.5rem' }}>
          <KPICard title="Assigned Leads" value={data.leads?.assigned || 0} />
          <KPICard title="Converted" value={data.leads?.converted || 0} />
          <KPICard title="Conversion Rate" value={`${data.leads?.conversion_rate || 0}%`} />
          <KPICard title="Total Interactions" value={data.interactions?.total_in_period || 0} />
          <KPICard title="Pending Follow-ups" value={data.follow_ups?.pending || 0} />
          <KPICard title="Overdue Follow-ups" value={data.follow_ups?.overdue || 0} />
        </div>
      )}
    </div>
  );
};
