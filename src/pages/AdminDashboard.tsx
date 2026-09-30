/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useEffect, useState } from 'react';
import { Card, KPICard } from '../components/ui';
import { PipelineChart, ConversionFunnelChart, UserRolesChart, BranchesChart } from '../components/ui/Charts';
import { Dropdown } from '../components/ui/Dropdown';
import { DashboardSkeleton } from '../components/ui/Skeleton';
import { Download } from 'lucide-react';
import { supabase } from '../lib/supabase';

export const AdminDashboard: React.FC = () => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      const { data, error } = await supabase.rpc('analytics_admin_dashboard');
      if (error) {
        console.error('Error fetching admin dashboard:', error);
      } else {
        setData(data);
      }
      setLoading(false);
    };

    fetchData();
  }, []);

  if (loading) return <div style={{ padding: '2rem' }}><DashboardSkeleton /></div>;
  if (!data) return <div>Failed to load dashboard data.</div>;

  // Transform status distribution into pipeline data
  const pipelineData = data.lead_status_distribution?.map((item: any) => ({
    name: item.status.replace('_', ' '),
    value: item.count,
    new: item.status === 'new' ? item.count : 0,
    converted: item.status === 'converted' ? item.count : 0
  })) || [];

  const rolesData = [
    { name: 'Admins', value: data.users?.admins || 0 },
    { name: 'Managers', value: data.users?.managers || 0 },
    { name: 'Lead Executives', value: data.users?.lead_executives || 0 }
  ];

  const funnelData = [
    { name: 'New', value: data.lead_status_distribution?.find((s:any)=>s.status==='new')?.count || 0 },
    { name: 'Contacted', value: data.lead_status_distribution?.find((s:any)=>s.status==='contacted')?.count || 0 },
    { name: 'Interested', value: data.lead_status_distribution?.find((s:any)=>s.status==='interested')?.count || 0 },
    { name: 'Qualified', value: data.lead_status_distribution?.find((s:any)=>s.status==='qualified')?.count || 0 },
    { name: 'Converted', value: data.leads?.converted || 0 }
  ];

  const branchesData = data.branches_distribution?.map((item: any) => ({
    name: item.name,
    value: item.leads_count
  })) || [];

  const exportCsv = () => {
    if (!data) return;
    const csvStr = [
      ['Metric', 'Value'],
      ['Total Leads', data.leads?.total || 0],
      ['Active Teams', data.teams?.total || 0],
      ['Lead Executives', data.users?.lead_executives || 0],
      ['Conversion Rate (%)', data.conversion_rate || 0]
    ].map(row => row.join(',')).join('\n');
    
    const blob = new Blob([csvStr], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `admin_report_${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <div className="flex justify-between items-center" style={{ marginBottom: '2rem' }}>
        <div>
          <h2>Organization Dashboard</h2>
          <p style={{ color: 'var(--text-secondary)' }}>Company-wide performance and metrics.</p>
        </div>
        <Dropdown 
          trigger={<button className="btn btn-primary"><Download size={16} /> Download Report</button>}
          align="right"
          items={[
            { label: 'Export as CSV', onClick: exportCsv },
            { label: 'Export as PDF', onClick: () => window.print() }
          ]}
        />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1.5rem', marginBottom: '2rem' }}>
        <KPICard title="Total Leads" value={data.leads?.total || 0} />
        <KPICard title="Active Teams" value={data.teams?.total || 0} />
        <KPICard title="Lead Executives" value={data.users?.lead_executives || 0} />
        <KPICard title="Conversion Rate" value={`${data.conversion_rate || 0}%`} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '1.5rem', marginBottom: '2rem' }}>
        <Card>
          <div className="card-header">
            <span className="card-title">Lead Status Distribution</span>
          </div>
          <PipelineChart data={pipelineData} />
        </Card>
        
        <Card>
          <div className="card-header">
            <span className="card-title">User Roles</span>
          </div>
          <UserRolesChart data={rolesData} />
        </Card>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '1.5rem', marginBottom: '2rem' }}>
        <Card>
          <div className="card-header">
            <span className="card-title">Conversion Funnel</span>
          </div>
          <ConversionFunnelChart data={funnelData} />
        </Card>
        
        <Card>
          <div className="card-header">
            <span className="card-title">Recent Activity</span>
          </div>
          <div className="flex" style={{ flexDirection: 'column', gap: '1rem' }}>
            <div className="flex items-center gap-4" style={{ paddingBottom: '1rem', borderBottom: '1px solid var(--border)' }}>
              <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: 'var(--accent-lime)' }} />
              <div>
                <p style={{ fontSize: '0.875rem' }}>Active Users</p>
                <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{data.users?.active || 0} currently active</p>
              </div>
            </div>
            <div className="flex items-center gap-4" style={{ paddingBottom: '1rem', borderBottom: '1px solid var(--border)' }}>
              <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: 'var(--status-lost)' }} />
              <div>
                <p style={{ fontSize: '0.875rem' }}>Overdue Follow-ups</p>
                <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{data.follow_ups?.overdue || 0} follow-ups</p>
              </div>
            </div>
          </div>
        </Card>
      </div>

      <div style={{ marginBottom: '2rem' }}>
        <Card>
          <div className="card-header">
            <span className="card-title">Leads per Branch</span>
          </div>
          <BranchesChart data={branchesData} />
        </Card>
      </div>
    </div>
  );
};
