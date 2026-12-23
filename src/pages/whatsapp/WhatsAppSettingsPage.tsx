import React, { useEffect, useState, useCallback } from 'react';
import { Save, Copy, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { Card, Select, TableSkeleton } from '../../components/ui';
import { Modal } from '../../components/ui/Modal';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAlert } from '../../context/AlertContext';
import { formatWhatsAppPhone, getWebhookCallbackUrl, normalizeWhatsAppPhone } from '../../lib/whatsapp';
import type {
  WhatsAppAccount,
  WhatsAppEmployeeQuotaRow,
  WhatsAppSuppressionEntry,
} from '../../types/whatsapp';
import './whatsapp.css';

export const WhatsAppSettingsPage: React.FC = () => {
  const { role, user } = useAuth();
  const { showAlert } = useAlert();
  const isAdmin = role === 'admin';

  const [tab, setTab] = useState<'account' | 'quotas' | 'suppression'>(isAdmin ? 'account' : 'quotas');
  const [loading, setLoading] = useState(true);

  // Account form state (NO API keys stored or collected in frontend!)
  const [account, setAccount] = useState<WhatsAppAccount | null>(null);
  const [displayName, setDisplayName] = useState('E-tailed India WhatsApp');
  const [appName, setAppName] = useState('');
  const [appId, setAppId] = useState('');
  const [sourcePhone, setSourcePhone] = useState('');
  const [defaultCC, setDefaultCC] = useState('91');
  const [unmatchedMode, setUnmatchedMode] = useState<'queue' | 'ignore'>('queue');
  const [dailyLimit, setDailyLimit] = useState('');
  const [rateLimit, setRateLimit] = useState('30');
  const [savingAccount, setSavingAccount] = useState(false);

  // Quotas state
  const [quotaRows, setQuotaRows] = useState<WhatsAppEmployeeQuotaRow[]>([]);
  const [editingQuota, setEditingQuota] = useState<WhatsAppEmployeeQuotaRow | null>(null);
  const [qLimitInput, setQLimitInput] = useState('');
  const [qCanInd, setQCanInd] = useState(true);
  const [qCanCamp, setQCanCamp] = useState(false);

  // Suppression list state (opt-outs only — no consent management UI)
  const [suppressions, setSuppressions] = useState<WhatsAppSuppressionEntry[]>([]);
  const [isAddSupOpen, setIsAddSupOpen] = useState(false);
  const [supPhone, setSupPhone] = useState('');
  const [supReason, setSupReason] = useState('');

  const webhookUrl = getWebhookCallbackUrl();

  const loadAll = useCallback(async () => {
    setLoading(true);
    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);

    const [accRes, profRes, quotaRes, todayMsgRes, supRes] = await Promise.all([
      supabase.from('whatsapp_accounts').select('*').eq('is_active', true).maybeSingle(),
      supabase.from('profiles').select('id, full_name, email, role, branch_id, branches!profiles_branch_id_fkey(name)').eq('is_active', true).order('full_name'),
      supabase.from('whatsapp_employee_quotas').select('*'),
      supabase.from('whatsapp_messages').select('employee_id, customer_phone').eq('direction', 'outgoing').gte('created_at', todayStart.toISOString()),
      isAdmin || role === 'manager'
        ? supabase.from('whatsapp_suppression_list').select('*').order('created_at', { ascending: false })
        : Promise.resolve({ data: [] }),
    ]);

    if (accRes.data) {
      const a = accRes.data as WhatsAppAccount;
      setAccount(a);
      setDisplayName(a.display_name || '');
      setAppName(a.app_name || '');
      setAppId(a.app_id || '');
      setSourcePhone(a.source_phone || '');
      setDefaultCC(a.default_country_code || '91');
      setUnmatchedMode(a.unmatched_contact_mode || 'queue');
      setDailyLimit(a.daily_unique_recipient_limit !== null ? String(a.daily_unique_recipient_limit) : '');
      setRateLimit(String(a.rate_limit_per_minute || 30));
    }

    const qByProfile = new Map<string, Record<string, unknown>>();
    for (const q of (quotaRes.data || []) as Array<Record<string, unknown>>) {
      qByProfile.set(String(q.profile_id), q);
    }

    const msgCountByEmp = new Map<string, number>();
    const uniqueByEmp = new Map<string, Set<string>>();
    for (const m of (todayMsgRes.data || []) as Array<{ employee_id: string | null; customer_phone: string }>) {
      if (!m.employee_id) continue;
      msgCountByEmp.set(m.employee_id, (msgCountByEmp.get(m.employee_id) || 0) + 1);
      if (!uniqueByEmp.has(m.employee_id)) uniqueByEmp.set(m.employee_id, new Set());
      uniqueByEmp.get(m.employee_id)!.add(m.customer_phone);
    }

    const mappedQuotas: WhatsAppEmployeeQuotaRow[] = ((profRes.data || []) as Array<Record<string, unknown>>).map((p) => {
      const pid = String(p.id);
      const q = qByProfile.get(pid);
      const br = p.branches as { name: string } | null;
      return {
        id: q ? String(q.id) : undefined,
        profile_id: pid,
        daily_unique_lead_limit: q && q.daily_unique_lead_limit !== null && q.daily_unique_lead_limit !== undefined ? Number(q.daily_unique_lead_limit) : null,
        can_send_individual: q ? Boolean(q.can_send_individual) : true,
        can_send_campaigns: q ? Boolean(q.can_send_campaigns) : false,
        notes: q ? (q.notes as string | null) : null,
        full_name: String(p.full_name),
        email: String(p.email || ''),
        role: String(p.role),
        branch_name: br?.name || null,
        unique_leads_today: uniqueByEmp.get(pid)?.size || 0,
        messages_today: msgCountByEmp.get(pid) || 0,
      };
    });

    setQuotaRows(mappedQuotas);
    setSuppressions((supRes.data as WhatsAppSuppressionEntry[]) || []);
    setLoading(false);
  }, [isAdmin, role]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSaveAccount = async () => {
    if (!user || !isAdmin) return;
    setSavingAccount(true);

    const { data: prof } = await supabase.from('profiles').select('organization_id').eq('id', user.id).single();
    if (!prof?.organization_id) {
      showAlert('Could not determine organization context.', 'Error');
      setSavingAccount(false);
      return;
    }

    const parsedDaily = dailyLimit.trim() ? parseInt(dailyLimit, 10) : null;
    const parsedRate = Math.min(1000, Math.max(1, parseInt(rateLimit || '30', 10)));

    const payload = {
      organization_id: prof.organization_id,
      provider: 'gupshup',
      display_name: displayName.trim() || 'E-tailed India WhatsApp',
      app_name: appName.trim() || null,
      app_id: appId.trim() || null,
      source_phone: sourcePhone.trim() ? normalizeWhatsAppPhone(sourcePhone, defaultCC) : null,
      default_country_code: defaultCC.trim() || '91',
      unmatched_contact_mode: unmatchedMode,
      daily_unique_recipient_limit: parsedDaily && parsedDaily > 0 ? parsedDaily : null,
      rate_limit_per_minute: parsedRate,
      is_active: true,
    };

    const { error } = account
      ? await supabase.from('whatsapp_accounts').update(payload).eq('id', account.id)
      : await supabase.from('whatsapp_accounts').insert(payload);

    if (error) showAlert(error.message, 'Error');
    else {
      showAlert('WhatsApp account configuration saved.', 'Saved');
      loadAll();
    }
    setSavingAccount(false);
  };

  const handleSaveQuota = async () => {
    if (!editingQuota || !user || !isAdmin) return;
    const { data: prof } = await supabase.from('profiles').select('organization_id').eq('id', user.id).single();
    if (!prof?.organization_id) return;

    const limitVal = qLimitInput.trim() === '' ? null : Math.max(0, parseInt(qLimitInput, 10));
    const { error } = await supabase.from('whatsapp_employee_quotas').upsert(
      {
        organization_id: prof.organization_id,
        profile_id: editingQuota.profile_id,
        daily_unique_lead_limit: Number.isNaN(limitVal as number) ? null : limitVal,
        can_send_individual: qCanInd,
        can_send_campaigns: qCanCamp,
        updated_by: user.id,
      },
      { onConflict: 'organization_id,profile_id' },
    );

    if (error) showAlert(error.message, 'Error');
    else {
      setEditingQuota(null);
      loadAll();
    }
  };

  const handleAddSuppression = async () => {
    if (!user || !isAdmin) return;
    const normalized = normalizeWhatsAppPhone(supPhone, defaultCC);
    if (!normalized) {
      showAlert('Please enter a valid phone number.', 'Validation Error');
      return;
    }
    const { data: prof } = await supabase.from('profiles').select('organization_id').eq('id', user.id).single();
    if (!prof?.organization_id) return;

    const { error } = await supabase.from('whatsapp_suppression_list').upsert(
      {
        organization_id: prof.organization_id,
        phone: normalized,
        reason: supReason.trim() || 'Manual opt-out suppression',
        source: 'manual_admin',
        suppressed_by: user.id,
        is_active: true,
      },
      { onConflict: 'organization_id,phone' },
    );
    if (error) showAlert(error.message, 'Error');
    else {
      setSupPhone('');
      setSupReason('');
      setIsAddSupOpen(false);
      loadAll();
    }
  };

  const handleToggleSuppression = async (entry: WhatsAppSuppressionEntry) => {
    if (!isAdmin) return;
    const { error } = await supabase
      .from('whatsapp_suppression_list')
      .update({ is_active: !entry.is_active })
      .eq('id', entry.id);
    if (error) showAlert(error.message, 'Error');
    else loadAll();
  };

  const copyText = (text: string) => {
    navigator.clipboard.writeText(text);
    showAlert('Copied to clipboard.', 'Copied');
  };

  return (
    <div>
      <div className="wa-page-header">
        <div>
          <h2>WhatsApp Settings</h2>
          <p className="wa-page-subtitle">
            Gupshup account metadata, configurable internal employee quotas, and opt-out suppression list.
          </p>
        </div>
      </div>

      <div className="wa-tabs">
        {isAdmin && (
          <button className={`wa-tab-btn ${tab === 'account' ? 'active' : ''}`} onClick={() => setTab('account')}>
            Account & Webhook
          </button>
        )}
        <button className={`wa-tab-btn ${tab === 'quotas' ? 'active' : ''}`} onClick={() => setTab('quotas')}>
          Employee Quotas
        </button>
        {(isAdmin || role === 'manager') && (
          <button className={`wa-tab-btn ${tab === 'suppression' ? 'active' : ''}`} onClick={() => setTab('suppression')}>
            Opt-Out Suppression List
          </button>
        )}
      </div>

      {tab === 'account' && isAdmin && (
        <div className="wa-grid-2">
          <Card>
            <div className="card-header">
              <span className="card-title">Gupshup Application Settings</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div>
                <label className="wa-label">Display Name</label>
                <input className="wa-input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div>
                  <label className="wa-label">Gupshup App Name</label>
                  <input className="wa-input" placeholder="e.g. EtailedIndiaWA" value={appName} onChange={(e) => setAppName(e.target.value)} />
                </div>
                <div>
                  <label className="wa-label">Gupshup App ID</label>
                  <input className="wa-input" placeholder="UUID from Gupshup dashboard" value={appId} onChange={(e) => setAppId(e.target.value)} />
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px', gap: '0.75rem' }}>
                <div>
                  <label className="wa-label">WhatsApp Business Source Number</label>
                  <input className="wa-input" placeholder="91XXXXXXXXXX" value={sourcePhone} onChange={(e) => setSourcePhone(e.target.value)} />
                </div>
                <div>
                  <label className="wa-label">Country Code</label>
                  <input className="wa-input" value={defaultCC} onChange={(e) => setDefaultCC(e.target.value)} />
                </div>
              </div>
              <div>
                <label className="wa-label">Unmatched Inbound Contact Handling</label>
                <Select
                  value={unmatchedMode}
                  onChange={(v) => setUnmatchedMode(v as 'queue' | 'ignore')}
                  options={[
                    { value: 'queue', label: 'Queue for Admin review & linking (Recommended)' },
                    { value: 'ignore', label: 'Ignore inbound messages without a matching CRM lead' },
                  ]}
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div>
                  <label className="wa-label">Daily Account Unique Recipient Limit</label>
                  <input className="wa-input" type="number" min={1} placeholder="Optional (blank = uncapped)" value={dailyLimit} onChange={(e) => setDailyLimit(e.target.value)} />
                </div>
                <div>
                  <label className="wa-label">Campaign Rate Limit (msgs / min)</label>
                  <input className="wa-input" type="number" min={1} max={1000} value={rateLimit} onChange={(e) => setRateLimit(e.target.value)} />
                </div>
              </div>
              <div>
                <button className="btn btn-primary" onClick={handleSaveAccount} disabled={savingAccount}>
                  <Save size={15} /> {savingAccount ? 'Saving...' : 'Save Configuration'}
                </button>
              </div>
            </div>
          </Card>

          <Card>
            <div className="card-header">
              <span className="card-title">Webhook & Server Secrets</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div className="wa-banner wa-banner-info">
                <ShieldAlert size={16} />
                <span>
                  API keys are NEVER stored in the browser or database tables. Configure them exclusively as Supabase Edge Function secrets.
                </span>
              </div>

              <div>
                <label className="wa-label">Gupshup Callback (Webhook) URL</label>
                <div className="flex gap-2">
                  <input className="wa-input" readOnly value={webhookUrl || 'Set VITE_SUPABASE_URL first'} style={{ fontFamily: 'monospace', fontSize: '0.78rem' }} />
                  <button className="btn btn-secondary" onClick={() => webhookUrl && copyText(`${webhookUrl}?secret=YOUR_GUPSHUP_WEBHOOK_SECRET`)}>
                    <Copy size={14} />
                  </button>
                </div>
                <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.35rem' }}>
                  Append <code>?secret=YOUR_GUPSHUP_WEBHOOK_SECRET</code> in Gupshup dashboard so only authenticated callbacks are accepted.
                </p>
              </div>

              <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.7 }}>
                <strong>Required Edge Function Secrets:</strong>
                <ul style={{ paddingLeft: '1.25rem', marginTop: '0.35rem', fontFamily: 'monospace', fontSize: '0.78rem' }}>
                  <li>GUPSHUP_API_KEY</li>
                  <li>GUPSHUP_APP_NAME</li>
                  <li>GUPSHUP_APP_ID</li>
                  <li>GUPSHUP_SOURCE_PHONE</li>
                  <li>GUPSHUP_WEBHOOK_SECRET</li>
                  <li>GUPSHUP_WEBHOOK_ALLOWED_IPS (optional)</li>
                  <li>CAMPAIGN_WORKER_SECRET (for scheduled cron)</li>
                </ul>
              </div>

              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                Last webhook received:{' '}
                <strong>{account?.last_webhook_received_at ? new Date(account.last_webhook_received_at).toLocaleString() : 'Never'}</strong>
                <br />
                Last template sync:{' '}
                <strong>{account?.last_template_sync_at ? new Date(account.last_template_sync_at).toLocaleString() : 'Never'}</strong>
              </div>
            </div>
          </Card>
        </div>
      )}

      {tab === 'quotas' && (
        <Card>
          <div className="card-header">
            <span className="card-title">Internal Employee WhatsApp Quotas</span>
          </div>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
            These are internal CRM controls per employee and are separate from your shared Meta business account messaging limits.
          </p>
          <div className="table-container">
            {loading ? (
              <TableSkeleton rows={5} columns={6} />
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Role / Branch</th>
                    <th>Unique Leads Today</th>
                    <th>Messages Today</th>
                    <th>Daily Quota</th>
                    <th>Permissions</th>
                    {isAdmin && <th>Action</th>}
                  </tr>
                </thead>
                <tbody>
                  {quotaRows.map((q) => (
                    <tr key={q.profile_id}>
                      <td>
                        <div style={{ fontWeight: 500 }}>{q.full_name}</div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>{q.email}</div>
                      </td>
                      <td style={{ color: 'var(--text-secondary)', textTransform: 'capitalize' }}>
                        {q.role.replace('_', ' ')}{q.branch_name ? ` · ${q.branch_name}` : ''}
                      </td>
                      <td style={{ fontWeight: 600 }}>{q.unique_leads_today}</td>
                      <td>{q.messages_today}</td>
                      <td>
                        {q.daily_unique_lead_limit !== null
                          ? `${q.daily_unique_lead_limit} (${Math.max(q.daily_unique_lead_limit - q.unique_leads_today, 0)} left)`
                          : 'Uncapped'}
                      </td>
                      <td style={{ fontSize: '0.78rem' }}>
                        Individual: <strong>{q.can_send_individual ? 'On' : 'Off'}</strong> · Campaigns:{' '}
                        <strong>{q.can_send_campaigns ? 'On' : 'Off'}</strong>
                      </td>
                      {isAdmin && (
                        <td>
                          <button
                            className="btn btn-secondary"
                            style={{ padding: '0.3rem 0.7rem', fontSize: '0.78rem' }}
                            onClick={() => {
                              setEditingQuota(q);
                              setQLimitInput(q.daily_unique_lead_limit !== null ? String(q.daily_unique_lead_limit) : '');
                              setQCanInd(q.can_send_individual);
                              setQCanCamp(q.can_send_campaigns);
                            }}
                          >
                            Edit
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </Card>
      )}

      {tab === 'suppression' && (isAdmin || role === 'manager') && (
        <Card>
          <div className="card-header">
            <div>
              <span className="card-title">Opt-Out Suppression List</span>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                Contacts who sent opt-out keywords (e.g. STOP) or were manually suppressed are automatically excluded from marketing campaigns.
              </p>
            </div>
            {isAdmin && (
              <button className="btn btn-primary" onClick={() => setIsAddSupOpen(true)}>
                <Plus size={14} /> Add Suppression
              </button>
            )}
          </div>
          <div className="table-container">
            <table className="table">
              <thead>
                <tr>
                  <th>Phone</th>
                  <th>Source</th>
                  <th>Reason</th>
                  <th>Status</th>
                  <th>Recorded</th>
                  {isAdmin && <th>Action</th>}
                </tr>
              </thead>
              <tbody>
                {suppressions.length === 0 ? (
                  <tr><td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>No suppressed phone numbers.</td></tr>
                ) : (
                  suppressions.map((s) => (
                    <tr key={s.id}>
                      <td style={{ fontWeight: 500 }}>{formatWhatsAppPhone(s.phone)}</td>
                      <td style={{ textTransform: 'capitalize', color: 'var(--text-secondary)' }}>{s.source.replace(/_/g, ' ')}</td>
                      <td style={{ fontSize: '0.82rem' }}>{s.reason || '—'}</td>
                      <td>
                        <span className={`badge ${s.is_active ? 'badge-failed' : 'badge-resolved'}`}>
                          {s.is_active ? 'Suppressed' : 'Inactive'}
                        </span>
                      </td>
                      <td style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{new Date(s.created_at).toLocaleString()}</td>
                      {isAdmin && (
                        <td>
                          <button
                            className="btn btn-secondary"
                            style={{ padding: '0.3rem 0.65rem', fontSize: '0.75rem' }}
                            onClick={() => handleToggleSuppression(s)}
                          >
                            <Trash2 size={13} /> {s.is_active ? 'Deactivate' : 'Re-enable'}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Edit Quota Modal */}
      <Modal isOpen={!!editingQuota} onClose={() => setEditingQuota(null)} title={`Quota: ${editingQuota?.full_name || ''}`} width="440px">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <label className="wa-label">Daily Unique-Lead Quota (leave blank for uncapped)</label>
            <input className="wa-input" type="number" min={0} value={qLimitInput} onChange={(e) => setQLimitInput(e.target.value)} />
          </div>
          <label className="flex items-center gap-2" style={{ fontSize: '0.875rem', cursor: 'pointer' }}>
            <input type="checkbox" checked={qCanInd} onChange={(e) => setQCanInd(e.target.checked)} />
            Allow individual WhatsApp messaging
          </label>
          <label className="flex items-center gap-2" style={{ fontSize: '0.875rem', cursor: 'pointer' }}>
            <input type="checkbox" checked={qCanCamp} onChange={(e) => setQCanCamp(e.target.checked)} />
            Allow bulk campaign execution
          </label>
          <div className="flex justify-between">
            <button className="btn btn-secondary" onClick={() => setEditingQuota(null)}>Cancel</button>
            <button className="btn btn-primary" onClick={handleSaveQuota}>Save Quota</button>
          </div>
        </div>
      </Modal>

      {/* Add Suppression Modal */}
      <Modal isOpen={isAddSupOpen} onClose={() => setIsAddSupOpen(false)} title="Suppress Phone Number" width="440px">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <label className="wa-label">Phone Number *</label>
            <input className="wa-input" placeholder="+91 9876543210" value={supPhone} onChange={(e) => setSupPhone(e.target.value)} />
          </div>
          <div>
            <label className="wa-label">Reason</label>
            <input className="wa-input" placeholder="Customer requested no marketing messages" value={supReason} onChange={(e) => setSupReason(e.target.value)} />
          </div>
          <div className="flex justify-between">
            <button className="btn btn-secondary" onClick={() => setIsAddSupOpen(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={handleAddSuppression}>Save Suppression</button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
