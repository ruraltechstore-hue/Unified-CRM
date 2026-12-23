import React, { useEffect, useState, useCallback } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { RefreshCw } from 'lucide-react';
import { Card, KPICard, Badge, DashboardSkeleton } from '../../components/ui';
import { supabase } from '../../lib/supabase';
import type { WhatsAppReportData } from '../../types/whatsapp';
import './whatsapp.css';

type RangeKey = '7d' | '30d' | '90d' | 'custom';

export const WhatsAppAnalyticsPage: React.FC = () => {
  const [rangeKey, setRangeKey] = useState<RangeKey>('30d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [report, setReport] = useState<WhatsAppReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchReport = useCallback(async () => {
    setLoading(true);
    setError(null);

    const now = new Date();
    let from = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    let to = now;

    if (rangeKey === '7d') from = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    else if (rangeKey === '90d') from = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
    else if (rangeKey === 'custom' && customFrom && customTo) {
      from = new Date(customFrom);
      to = new Date(customTo + 'T23:59:59.999Z');
    }

    const { data, error: rpcErr } = await supabase.rpc('analytics_whatsapp_report', {
      p_from: from.toISOString(),
      p_to: to.toISOString(),
    });

    if (rpcErr) setError(rpcErr.message);
    else setReport(data as WhatsAppReportData);
    setLoading(false);
  }, [rangeKey, customFrom, customTo]);

  useEffect(() => {
    if (rangeKey === 'custom' && (!customFrom || !customTo)) return;
    fetchReport();
  }, [fetchReport, rangeKey, customFrom, customTo]);

  if (loading) {
    return (
      <div style={{ padding: '1rem' }}>
        <DashboardSkeleton />
      </div>
    );
  }

  if (error || !report) {
    return (
      <Card>
        <div className="wa-banner wa-banner-error">
          {error || 'Failed to load WhatsApp analytics.'}
        </div>
      </Card>
    );
  }

  const s = report.summary;
  const usage = report.account_usage;

  return (
    <div>
      <div className="wa-page-header">
        <div>
          <h2>WhatsApp Analytics</h2>
          <p className="wa-page-subtitle">
            {report.role === 'admin'
              ? 'Organisation-wide WhatsApp performance & account capacity.'
              : report.role === 'manager'
              ? 'Branch-level team messaging activity & delivery metrics.'
              : 'Your personal WhatsApp outreach, replies, and daily quota usage.'}
          </p>
        </div>

        <div className="flex items-center gap-2" style={{ flexWrap: 'wrap' }}>
          {(['7d', '30d', '90d', 'custom'] as RangeKey[]).map((k) => (
            <button
              key={k}
              className={`wa-chip ${rangeKey === k ? 'active' : ''}`}
              onClick={() => setRangeKey(k)}
              style={{ textTransform: 'uppercase' }}
            >
              {k}
            </button>
          ))}
          {rangeKey === 'custom' && (
            <>
              <input type="date" className="wa-input" style={{ width: '150px' }} value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
              <input type="date" className="wa-input" style={{ width: '150px' }} value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
            </>
          )}
          <button className="btn btn-secondary" onClick={fetchReport}>
            <RefreshCw size={15} />
          </button>
        </div>
      </div>

      {/* Primary KPIs — unique leads vs total messages kept strictly separate */}
      <div className="wa-grid-kpi">
        <KPICard title="Unique Leads Contacted" value={s.unique_leads_contacted} />
        <KPICard title="Total Outgoing Messages" value={s.total_outgoing} />
        <KPICard title="Incoming Messages" value={s.total_incoming} />
        <KPICard title="Delivery Rate" value={`${s.delivery_rate}%`} />
        <KPICard title="Read Rate" value={`${s.read_rate}%`} />
        <KPICard title="Failure Rate" value={`${s.failure_rate}%`} />
        <KPICard title="Reply Rate" value={`${s.reply_rate}%`} />
        <KPICard title="Follow-ups from WA" value={s.follow_ups_from_conversations} />
      </div>

      <div className="wa-grid-2">
        <Card>
          <div className="card-header">
            <span className="card-title">Unique Leads vs Total Messages</span>
          </div>
          <div style={{ width: '100%', height: 280 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={report.daily_series || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="day" stroke="var(--text-secondary)" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis stroke="var(--text-secondary)" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip contentStyle={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: '8px' }} />
                <Legend />
                <Bar dataKey="unique_leads" name="Unique Leads" fill="#B7F34A" radius={[4, 4, 0, 0]} />
                <Bar dataKey="outgoing" name="Outgoing Messages" fill="#18181b" radius={[4, 4, 0, 0]} />
                <Bar dataKey="incoming" name="Incoming Replies" fill="#3b82f6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <div className="card-header">
            <span className="card-title">Conversation Breakdown & Capacity</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', fontSize: '0.875rem' }}>
            <div>
              <span style={{ color: 'var(--text-secondary)' }}>Template-Initiated</span>
              <p style={{ fontSize: '1.4rem', fontWeight: 700 }}>{s.template_initiated}</p>
            </div>
            <div>
              <span style={{ color: 'var(--text-secondary)' }}>Customer-Initiated</span>
              <p style={{ fontSize: '1.4rem', fontWeight: 700 }}>{s.customer_initiated}</p>
            </div>
            <div>
              <span style={{ color: 'var(--text-secondary)' }}>Delivered / Read</span>
              <p style={{ fontSize: '1.4rem', fontWeight: 700 }}>{s.delivered} / {s.read}</p>
            </div>
            <div>
              <span style={{ color: 'var(--text-secondary)' }}>Failed Messages</span>
              <p style={{ fontSize: '1.4rem', fontWeight: 700, color: s.failed > 0 ? 'var(--status-lost)' : 'inherit' }}>{s.failed}</p>
            </div>
            <div>
              <span style={{ color: 'var(--text-secondary)' }}>Org Unique Today</span>
              <p style={{ fontSize: '1.1rem', fontWeight: 600 }}>
                {usage.org_unique_recipients_today}
                {usage.account_daily_limit !== null ? ` / ${usage.account_daily_limit}` : ''}
              </p>
            </div>
            <div>
              <span style={{ color: 'var(--text-secondary)' }}>My Quota Today</span>
              <p style={{ fontSize: '1.1rem', fontWeight: 600 }}>
                {usage.employee_unique_leads_today}
                {usage.employee_daily_limit !== null ? ` / ${usage.employee_daily_limit}` : ' (No cap)'}
              </p>
            </div>
          </div>
        </Card>
      </div>

      {/* Admin Branch Breakdown */}
      {report.role === 'admin' && report.by_branch.length > 0 && (
        <Card style={{ marginBottom: '1.5rem' }}>
          <div className="card-header">
            <span className="card-title">Branch-wise Messaging Activity</span>
          </div>
          <div className="table-container">
            <table className="table">
              <thead>
                <tr>
                  <th>Branch</th>
                  <th>Unique Leads Contacted</th>
                  <th>Outgoing Messages</th>
                  <th>Incoming Replies</th>
                  <th>Delivered</th>
                  <th>Failed</th>
                </tr>
              </thead>
              <tbody>
                {report.by_branch.map((b) => (
                  <tr key={b.branch_id}>
                    <td style={{ fontWeight: 500 }}>{b.branch_name}</td>
                    <td style={{ fontWeight: 600 }}>{b.unique_leads}</td>
                    <td>{b.total_outgoing}</td>
                    <td>{b.total_incoming}</td>
                    <td>{b.delivered}</td>
                    <td style={{ color: b.failed > 0 ? 'var(--status-lost)' : 'inherit' }}>{b.failed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Employee Performance Table */}
      <Card style={{ marginBottom: '1.5rem' }}>
        <div className="card-header">
          <span className="card-title">Employee-wise Performance</span>
        </div>
        <div className="table-container">
          <table className="table">
            <thead>
              <tr>
                <th>Employee</th>
                {report.role === 'admin' && <th>Branch</th>}
                <th>Unique Leads</th>
                <th>Total Messages</th>
                <th>Delivered</th>
                <th>Read</th>
                <th>Failed</th>
                <th>Replied Convs</th>
                <th>Delivery Rate</th>
              </tr>
            </thead>
            <tbody>
              {report.by_employee.length === 0 ? (
                <tr><td colSpan={9} style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>No data for selected period.</td></tr>
              ) : (
                report.by_employee.map((emp) => (
                  <tr key={emp.profile_id}>
                    <td style={{ fontWeight: 500 }}>{emp.full_name}</td>
                    {report.role === 'admin' && <td style={{ color: 'var(--text-secondary)' }}>{emp.branch_name || '—'}</td>}
                    <td style={{ fontWeight: 600 }}>{emp.unique_leads}</td>
                    <td>{emp.total_outgoing}</td>
                    <td>{emp.delivered}</td>
                    <td>{emp.read_cnt}</td>
                    <td style={{ color: emp.failed > 0 ? 'var(--status-lost)' : 'inherit' }}>{emp.failed}</td>
                    <td>{emp.replied_conversations}</td>
                    <td style={{ fontWeight: 600 }}>{emp.delivery_rate}%</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Campaign Performance (Admin / Manager) */}
      {(report.role === 'admin' || report.role === 'manager') && (
        <Card>
          <div className="card-header">
            <span className="card-title">Campaign Performance</span>
          </div>
          <div className="table-container">
            <table className="table">
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th>Status</th>
                  <th>Selected</th>
                  <th>Sent</th>
                  <th>Delivered</th>
                  <th>Read</th>
                  <th>Failed</th>
                  <th>Replies</th>
                </tr>
              </thead>
              <tbody>
                {report.campaigns.length === 0 ? (
                  <tr><td colSpan={8} style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>No campaigns in this period.</td></tr>
                ) : (
                  report.campaigns.map((c) => (
                    <tr key={c.id}>
                      <td style={{ fontWeight: 500 }}>{c.name}</td>
                      <td><Badge status={c.status} /></td>
                      <td>{c.total_selected}</td>
                      <td>{c.sent_count}</td>
                      <td>{c.delivered_count}</td>
                      <td>{c.read_count}</td>
                      <td style={{ color: c.failed_count > 0 ? 'var(--status-lost)' : 'inherit' }}>{c.failed_count}</td>
                      <td>{c.reply_count}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
};
