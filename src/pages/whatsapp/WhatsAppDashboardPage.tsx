import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { RefreshCw, MessageSquare, Users, AlertTriangle, CheckCheck, Send } from 'lucide-react';
import { Card, KPICard, DashboardSkeleton } from '../../components/ui';
import { supabase } from '../../lib/supabase';
import { formatWhatsAppPhone, getServiceWindowState } from '../../lib/whatsapp';
import type { WhatsAppDashboardData } from '../../types/whatsapp';
import './whatsapp.css';

export const WhatsAppDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const [data, setData] = useState<WhatsAppDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data: rpcData, error: rpcErr } = await supabase.rpc('analytics_whatsapp_dashboard');
    if (rpcErr) {
      setError(rpcErr.message);
    } else {
      setData(rpcData as WhatsAppDashboardData);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  if (loading) {
    return (
      <div style={{ padding: '1rem' }}>
        <DashboardSkeleton />
      </div>
    );
  }

  if (error || !data) {
    return (
      <Card>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <h3>WhatsApp Dashboard</h3>
          <div className="wa-banner wa-banner-error">
            {error || 'Unable to load WhatsApp dashboard data. Ensure migrations 036 and 037 have been applied.'}
          </div>
          <div>
            <button className="btn btn-primary" onClick={fetchDashboard}>
              <RefreshCw size={15} /> Retry
            </button>
          </div>
        </div>
      </Card>
    );
  }

  const usage = data.account_usage;
  const orgPct =
    usage.account_daily_limit && usage.account_daily_limit > 0
      ? Math.min(100, Math.round((usage.org_unique_recipients_today / usage.account_daily_limit) * 100))
      : 0;

  const empPct =
    usage.employee_daily_limit && usage.employee_daily_limit > 0
      ? Math.min(100, Math.round((usage.employee_unique_leads_today / usage.employee_daily_limit) * 100))
      : 0;

  return (
    <div>
      <div className="wa-page-header">
        <div>
          <h2>WhatsApp Dashboard</h2>
          <p className="wa-page-subtitle">
            Live messaging metrics via Gupshup — unique leads contacted and total messages tracked separately.
          </p>
        </div>
        <div className="flex gap-2">
          <button className="btn btn-secondary" onClick={fetchDashboard}>
            <RefreshCw size={15} /> Refresh
          </button>
          <button className="btn btn-primary" onClick={() => navigate('/whatsapp/inbox')}>
            <MessageSquare size={15} /> Open Inbox
          </button>
        </div>
      </div>

      {/* Primary KPIs */}
      <div className="wa-grid-kpi">
        <KPICard title="Sent Today (Messages)" value={data.sent_today} />
        <KPICard title="Incoming Today" value={data.incoming_today} />
        <KPICard title="Unique Leads Today" value={data.unique_leads_contacted_today} />
        <KPICard title="Delivered" value={data.delivered} />
        <KPICard title="Read" value={data.read} />
        <KPICard title="Failed" value={data.failed} />
        <KPICard title="Active Conversations" value={data.active_conversations} />
        <KPICard title="Pending Replies" value={data.pending_replies} />
      </div>

      {/* Shared Account Capacity + Personal Quota */}
      <div className="wa-grid-2">
        <Card>
          <div className="card-header">
            <span className="card-title">Business Account Daily Capacity</span>
            <Send size={18} color="var(--text-secondary)" />
          </div>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '0.75rem' }}>
            Shared across all employees on the E-tailed India WhatsApp Business number.
          </p>
          <div className="flex justify-between" style={{ fontSize: '0.875rem', marginBottom: '0.5rem' }}>
            <span>
              <strong>{usage.org_unique_recipients_today}</strong> unique recipients contacted today
            </span>
            <span>
              {usage.account_daily_limit !== null ? `Limit: ${usage.account_daily_limit}` : 'No CRM limit configured'}
            </span>
          </div>
          {usage.account_daily_limit !== null && (
            <>
              <div className="wa-progress-track">
                <div
                  className="wa-progress-fill"
                  style={{
                    width: `${orgPct}%`,
                    backgroundColor: orgPct >= 90 ? 'var(--status-lost)' : 'var(--accent-lime)',
                  }}
                />
              </div>
              <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.5rem' }}>
                {usage.account_remaining} remaining unique recipients today ({orgPct}% used).
              </p>
            </>
          )}
        </Card>

        <Card>
          <div className="card-header">
            <span className="card-title">My Daily Quota & Activity</span>
            <Users size={18} color="var(--text-secondary)" />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.75rem' }}>
            <div>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Unique Leads Contacted</span>
              <p style={{ fontSize: '1.35rem', fontWeight: 700 }}>{usage.employee_unique_leads_today}</p>
            </div>
            <div>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Total Outgoing Messages</span>
              <p style={{ fontSize: '1.35rem', fontWeight: 700 }}>{usage.employee_messages_today}</p>
            </div>
          </div>
          {usage.employee_daily_limit !== null ? (
            <>
              <div className="wa-progress-track">
                <div
                  className="wa-progress-fill"
                  style={{
                    width: `${empPct}%`,
                    backgroundColor: empPct >= 90 ? 'var(--status-lost)' : 'var(--accent-lime)',
                  }}
                />
              </div>
              <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.5rem' }}>
                {usage.employee_remaining} remaining of {usage.employee_daily_limit} daily unique-lead quota.
              </p>
            </>
          ) : (
            <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              No daily internal quota limit assigned to your account.
            </p>
          )}
        </Card>
      </div>

      {/* Unmatched contacts alert for Admin */}
      {data.role === 'admin' && data.unmatched_pending > 0 && (
        <div className="wa-banner wa-banner-warn" style={{ marginBottom: '1.5rem', justifyContent: 'space-between' }}>
          <div className="flex items-center gap-2">
            <AlertTriangle size={16} />
            <span>
              <strong>{data.unmatched_pending}</strong> unmatched inbound WhatsApp contact(s) are waiting to be linked to CRM leads.
            </span>
          </div>
          <button className="btn btn-secondary" onClick={() => navigate('/whatsapp/inbox?filter=unmatched')}>
            Review Unmatched
          </button>
        </div>
      )}

      {/* 7-day trend + Recent conversations */}
      <div className="wa-grid-3">
        <Card>
          <div className="card-header">
            <span className="card-title">7-Day Messaging Activity</span>
          </div>
          <div style={{ width: '100%', height: 290 }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.daily_trend || []} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="day" stroke="var(--text-secondary)" tick={{ fontSize: 12 }} axisLine={false} tickLine={false} />
                <YAxis stroke="var(--text-secondary)" tick={{ fontSize: 12 }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip
                  contentStyle={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: '8px' }}
                />
                <Legend />
                <Area type="monotone" dataKey="outgoing" name="Outgoing Messages" stroke="#18181b" fill="#18181b" fillOpacity={0.1} />
                <Area type="monotone" dataKey="unique_leads" name="Unique Leads" stroke="#B7F34A" fill="#B7F34A" fillOpacity={0.35} />
                <Area type="monotone" dataKey="incoming" name="Incoming Replies" stroke="#3b82f6" fill="#3b82f6" fillOpacity={0.15} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <div className="card-header">
            <span className="card-title">Recent Conversations</span>
            <CheckCheck size={18} color="var(--text-secondary)" />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            {data.recent_conversations.length === 0 ? (
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', padding: '1rem 0' }}>
                No WhatsApp conversations yet.
              </p>
            ) : (
              data.recent_conversations.map((conv) => {
                const win = getServiceWindowState(conv.service_window_expires_at);
                return (
                  <div
                    key={conv.id}
                    onClick={() => navigate(`/whatsapp/inbox?conversation=${conv.id}`)}
                    style={{
                      padding: '0.65rem',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border)',
                      cursor: 'pointer',
                      backgroundColor: conv.unread_count > 0 ? 'var(--accent-lime-muted)' : 'transparent',
                    }}
                  >
                    <div className="flex justify-between items-center">
                      <span style={{ fontWeight: 600, fontSize: '0.85rem' }}>{conv.display_name}</span>
                      {conv.unread_count > 0 && <span className="wa-unread-pill">{conv.unread_count}</span>}
                    </div>
                    <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                      {conv.last_message_preview || formatWhatsAppPhone(conv.customer_phone)}
                    </p>
                    <div className="flex justify-between items-center" style={{ marginTop: '0.35rem', fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                      <span>{win.isOpen ? 'Window open' : 'Template required'}</span>
                      <span>{conv.last_message_at ? new Date(conv.last_message_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </Card>
      </div>

      {/* Employee-wise activity table */}
      <Card>
        <div className="card-header">
          <span className="card-title">Employee-wise Messaging Activity (Today)</span>
        </div>
        <div className="table-container">
          <table className="table">
            <thead>
              <tr>
                <th>Employee</th>
                <th>Role</th>
                <th>Unique Leads Contacted</th>
                <th>Total Messages Sent</th>
                <th>Delivered</th>
                <th>Failed</th>
                <th>Daily Quota</th>
              </tr>
            </thead>
            <tbody>
              {data.employee_activity.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
                    No employee messaging activity recorded today.
                  </td>
                </tr>
              ) : (
                data.employee_activity.map((emp) => (
                  <tr key={emp.profile_id}>
                    <td style={{ fontWeight: 500 }}>{emp.full_name}</td>
                    <td style={{ textTransform: 'capitalize', color: 'var(--text-secondary)' }}>
                      {emp.role.replace('_', ' ')}
                    </td>
                    <td style={{ fontWeight: 600 }}>{emp.unique_leads_today}</td>
                    <td>{emp.messages_today}</td>
                    <td>{emp.delivered_today}</td>
                    <td style={{ color: emp.failed_today > 0 ? 'var(--status-lost)' : 'inherit' }}>{emp.failed_today}</td>
                    <td style={{ color: 'var(--text-secondary)' }}>
                      {emp.daily_unique_lead_limit !== null ? `${emp.unique_leads_today} / ${emp.daily_unique_lead_limit}` : 'Unlimited'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};
