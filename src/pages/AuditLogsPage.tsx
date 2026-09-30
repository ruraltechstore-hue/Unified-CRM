/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState, useEffect } from 'react';
import { ArrowUp, ArrowDown, ArrowUpDown } from 'lucide-react';
import { Card, Select, TableSkeleton } from '../components/ui';
import { supabase } from '../lib/supabase';

interface AuditLog {
  id: string;
  action: string;
  table_name: string;
  record_id: string | null;
  created_at: string;
  actor: { full_name: string } | null;
}

export const AuditLogsPage: React.FC = () => {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterAction, setFilterAction] = useState<string>('all');
  const [filterTable, setFilterTable] = useState<string>('all');

  const fetchLogs = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('audit_logs')
      .select(`
        id, action, table_name, record_id, created_at,
        profiles!audit_logs_actor_id_fkey ( full_name )
      `)
      .order('created_at', { ascending: false })
      .limit(200);

    if (error) console.error('Error fetching audit logs:', error);
    else {
      setLogs((data || []).map((l: any) => ({
        ...l,
        actor: l.profiles,
      })));
    }
    setLoading(false);
  };

  useEffect(() => {
    fetchLogs();
  }, []);

  const actionColor = (action: string) => {
    switch (action) {
      case 'INSERT': return 'converted';
      case 'UPDATE': return 'interested';
      case 'DELETE': return 'lost';
      case 'ASSIGN': case 'REASSIGN': return 'new';
      default: return 'contacted';
    }
  };

  const tables = [...new Set(logs.map(l => l.table_name))];
  const actions = [...new Set(logs.map(l => l.action))];

  const filtered = logs.filter(l =>
    (filterAction === 'all' || l.action === filterAction) &&
    (filterTable === 'all' || l.table_name === filterTable)
  );

  type SortField = 'created_at' | 'action' | 'table_name' | 'actor' | 'record_id';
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

  const sortedLogs = [...filtered].sort((a, b) => {
    let aVal: any = a[sortField as keyof typeof a];
    let bVal: any = b[sortField as keyof typeof b];
    
    if (sortField === 'actor') {
      aVal = a.actor?.full_name || '';
      bVal = b.actor?.full_name || '';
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

  return (
    <div>
      <div className="flex justify-between items-center" style={{ marginBottom: '2rem' }}>
        <div>
          <h2>Audit Logs</h2>
          <p style={{ color: 'var(--text-inverse-secondary)' }}>
            Immutable record of all system actions
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex gap-4" style={{ marginBottom: '1.5rem', width: '400px' }}>
        <div style={{ flex: 1 }}>
          <Select
            value={filterAction}
            onChange={(v) => setFilterAction(v as string)}
            options={[
              { value: 'all', label: 'All Actions' },
              ...actions.map(a => ({ value: a, label: a }))
            ]}
          />
        </div>
        <div style={{ flex: 1 }}>
          <Select
            value={filterTable}
            onChange={(v) => setFilterTable(v as string)}
            options={[
              { value: 'all', label: 'All Tables' },
              ...tables.map(t => ({ value: t, label: t }))
            ]}
          />
        </div>
      </div>

      <Card>
        <div className="table-container">
          {loading ? (
            <TableSkeleton rows={10} columns={5} />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  {renderSortHeader('created_at', 'Timestamp')}
                  {renderSortHeader('action', 'Action')}
                  {renderSortHeader('table_name', 'Table')}
                  {renderSortHeader('actor', 'Actor')}
                  {renderSortHeader('record_id', 'Record ID')}
                </tr>
              </thead>
              <tbody>
                {sortedLogs.map(log => (
                  <tr key={log.id}>
                    <td style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                      {new Date(log.created_at).toLocaleString()}
                    </td>
                    <td><span className={`badge badge-${actionColor(log.action)}`}>{log.action}</span></td>
                    <td style={{ fontWeight: 500 }}>{log.table_name}</td>
                    <td style={{ color: 'var(--text-secondary)' }}>{log.actor?.full_name || 'System'}</td>
                    <td style={{ color: 'var(--text-secondary)', fontSize: '0.75rem', fontFamily: 'monospace' }}>
                      {log.record_id ? log.record_id.substring(0, 8) + '...' : '—'}
                    </td>
                  </tr>
                ))}
                {sortedLogs.length === 0 && (
                  <tr><td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>No audit logs found.</td></tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </Card>
    </div>
  );
};
