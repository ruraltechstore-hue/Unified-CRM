import React, { useEffect, useState } from 'react';
import { Card, KPICard, Badge } from '../components/ui';
import { ConversionFunnelChart, ExecutivePerformanceChart } from '../components/ui/Charts';
import { Drawer } from '../components/ui/Drawer';
import { DashboardSkeleton, CardSkeleton } from '../components/ui/Skeleton';
import { supabase } from '../lib/supabase';
import { ArrowUp, ArrowDown, ArrowUpDown, Users } from 'lucide-react';

export const ManagerDashboard: React.FC = () => {
  type DashboardData = {
    my_lead_executives?: number;
    leads?: { total?: number; converted?: number; created_in_period?: number };
    follow_ups?: { pending?: number };
  };
  type WorkloadData = {
    profile_id: string;
    full_name: string;
    active_leads: number;
    assigned_leads: number;
    converted: number;
    pending_follow_ups: number;
    conversion_rate: number;
  };
  type LeadData = {
    id: string;
    full_name: string;
    status: string;
    priority: string;
    updated_at: string;
    lead_assignments?: unknown;
  };

  const [data, setData] = useState<DashboardData | null>(null);
  const [workload, setWorkload] = useState<WorkloadData[] | null>(null);
  const [loading, setLoading] = useState(true);

  const [selectedExecutive, setSelectedExecutive] = useState<WorkloadData | null>(null);
  const [executiveLeads, setExecutiveLeads] = useState<LeadData[]>([]);
  const [loadingLeads, setLoadingLeads] = useState(false);

  type WorkloadSortField = 'full_name' | 'active_leads' | 'converted' | 'pending_follow_ups' | 'conversion_rate';
  const [sortField, setSortField] = useState<WorkloadSortField>('active_leads');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');

  const handleSort = (field: WorkloadSortField) => {
    if (sortField === field) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection('desc');
    }
  };

  const openExecutiveLeads = async (exec: WorkloadData) => {
    setSelectedExecutive(exec);
    setLoadingLeads(true);
    
    const { data, error } = await supabase
      .from('leads')
      .select('id, full_name, status, priority, updated_at, lead_assignments!inner(assigned_to, status)')
      .eq('lead_assignments.assigned_to', exec.profile_id)
      .eq('lead_assignments.status', 'active')
      .is('archived_at', null)
      .order('updated_at', { ascending: false });

    if (!error) {
      setExecutiveLeads(data || []);
    }
    setLoadingLeads(false);
  };

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      const [dashRes, workRes] = await Promise.all([
        supabase.rpc('analytics_manager_dashboard'),
        supabase.rpc('analytics_manager_employee_workload')
      ]);

      if (dashRes.error) console.error('Dashboard error:', dashRes.error);
      else setData(dashRes.data);

      if (workRes.error) console.error('Workload error:', workRes.error);
      else setWorkload(workRes.data);
      
      setLoading(false);
    };

    fetchData();
  }, []);

  if (loading) return <div style={{ padding: '2rem' }}><DashboardSkeleton /></div>;
  if (!data) return <div>Failed to load dashboard data.</div>;

  const totalAssigned = workload?.reduce((acc: number, curr: WorkloadData) => acc + (curr.assigned_leads || 0), 0) || 0;

  const funnelData = [
    { name: 'Total Created', value: data.leads?.created_in_period || 0 },
    { name: 'Assigned', value: totalAssigned },
    { name: 'Converted', value: data.leads?.converted || 0 },
  ].filter(item => item.value > 0);

  const sortedWorkload = [...(workload || [])].sort((a: WorkloadData, b: WorkloadData) => {
    const aVal = a[sortField as keyof WorkloadData] as number | string;
    const bVal = b[sortField as keyof WorkloadData] as number | string;
    if (aVal < bVal) return sortDirection === 'asc' ? -1 : 1;
    if (aVal > bVal) return sortDirection === 'asc' ? 1 : -1;
    return 0;
  });

  const renderSortHeader = (field: WorkloadSortField, label: string) => (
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
          <h2>Team Dashboard</h2>
          <p style={{ color: 'var(--text-secondary)' }}>Overview of your team's leads and performance.</p>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1.5rem', marginBottom: '2rem' }}>
        <KPICard title="My Lead Executives" value={data.my_lead_executives || 0} />
        <KPICard title="Total Team Leads" value={data.leads?.total || 0} />
        <KPICard title="Converted" value={data.leads?.converted || 0} />
        <KPICard title="Pending Follow-ups" value={data.follow_ups?.pending || 0} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(400px, 1fr))', gap: '1.5rem', marginBottom: '2rem' }}>
        <Card style={{ minHeight: 0, overflow: 'hidden' }}>
          <div className="card-header">
            <span className="card-title">Team Funnel Overview</span>
          </div>
          <ConversionFunnelChart data={funnelData} />
        </Card>
        
        <Card style={{ minHeight: 0, overflow: 'hidden' }}>
          <div className="card-header">
            <span className="card-title">Executive Performance</span>
          </div>
          <ExecutivePerformanceChart data={workload?.map((w: WorkloadData) => ({
            name: w.full_name,
            active_leads: w.active_leads,
            conversion_rate: w.conversion_rate
          })) || []} />
        </Card>
      </div>

      {/* Team Executives Workload Breakdown */}
      <Card style={{ marginBottom: '2rem' }}>
        <div className="card-header flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users size={18} color="var(--text-secondary)" />
            <span className="card-title">Executive Workload & Lead Actions</span>
          </div>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Click "View Leads" to inspect active pipeline</span>
        </div>
        <div className="table-container">
          <table className="table">
            <thead>
              <tr>
                {renderSortHeader('full_name', 'Executive')}
                {renderSortHeader('active_leads', 'Active Leads')}
                {renderSortHeader('converted', 'Converted')}
                {renderSortHeader('pending_follow_ups', 'Pending Follow-ups')}
                {renderSortHeader('conversion_rate', 'Rate (%)')}
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {sortedWorkload.map((w: WorkloadData) => (
                <tr key={w.profile_id}>
                  <td style={{ fontWeight: 500 }}>{w.full_name}</td>
                  <td>{w.active_leads}</td>
                  <td>{w.converted}</td>
                  <td>{w.pending_follow_ups}</td>
                  <td style={{ color: 'var(--status-converted)', fontWeight: 600 }}>{w.conversion_rate}%</td>
                  <td>
                    <button 
                      className="btn btn-secondary"
                      style={{ fontSize: '0.75rem', padding: '0.3rem 0.75rem' }}
                      onClick={() => openExecutiveLeads(w)}
                    >
                      View Leads
                    </button>
                  </td>
                </tr>
              ))}
              {sortedWorkload.length === 0 && (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>No executive data available.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Drawer
        isOpen={!!selectedExecutive}
        onClose={() => setSelectedExecutive(null)}
        title={selectedExecutive ? `Leads assigned to ${selectedExecutive.full_name}` : 'Leads'}
        width="400px"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {loadingLeads ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <CardSkeleton />
              <CardSkeleton />
            </div>
          ) : executiveLeads.length === 0 ? (
            <p style={{ color: 'var(--text-secondary)' }}>No active leads found.</p>
          ) : (
            executiveLeads.map(lead => (
              <div key={lead.id} style={{ 
                padding: '1rem', 
                border: '1px solid var(--border)', 
                borderRadius: 'var(--radius-md)',
                backgroundColor: 'var(--bg-app)'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.5rem' }}>
                  <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: 600 }}>{lead.full_name}</h4>
                  <Badge status={lead.status} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    Priority: <span style={{ textTransform: 'capitalize' }}>{lead.priority}</span>
                  </span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                    Updated: {new Date(lead.updated_at).toLocaleDateString()}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </Drawer>

    </div>
  );
};
