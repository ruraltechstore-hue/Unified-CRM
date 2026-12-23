import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { Plus, Play, Pause, XCircle, Eye, RefreshCw, Search, ArrowLeft, ArrowRight } from 'lucide-react';
import { Card, Badge, Select, DatePicker, Pagination, TableSkeleton } from '../../components/ui';
import { ConfirmModal } from '../../components/ui/Modal';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAlert } from '../../context/AlertContext';
import {
  formatWhatsAppPhone,
  invokeCampaignWorker,
  normalizeWhatsAppPhone,
  renderTemplateBody,
  resolveTemplateVariable,
  VARIABLE_SOURCE_OPTIONS,
} from '../../lib/whatsapp';
import type {
  WhatsAppAccount,
  WhatsAppCampaign,
  WhatsAppCampaignRecipient,
  WhatsAppTemplate,
} from '../../types/whatsapp';
import './whatsapp.css';

interface CampaignLeadRow {
  id: string;
  full_name: string;
  phone: string | null;
  company_name: string | null;
  location: string | null;
  status: string;
  branch_id: string | null;
  team_id: string | null;
  created_at: string;
  assigned_to: string | null;
  assigned_name: string | null;
  branch_name: string | null;
  team_name: string | null;
}

const LEAD_STATUS_OPTIONS = [
  { value: 'all', label: 'All CRM Statuses' },
  { value: 'new', label: 'New' },
  { value: 'contacted', label: 'Contacted' },
  { value: 'interested', label: 'Interested' },
  { value: 'follow_up', label: 'Follow Up' },
  { value: 'qualified', label: 'Qualified' },
  { value: 'converted', label: 'Converted' },
  { value: 'not_interested', label: 'Not Interested' },
  { value: 'not_connected', label: 'Not Connected' },
  { value: 'unreachable', label: 'Unreachable' },
  { value: 'invalid', label: 'Invalid' },
  { value: 'on_hold', label: 'On Hold' },
  { value: 'lost', label: 'Lost' },
];

export const WhatsAppCampaignsPage: React.FC = () => {
  const { role, user, organizationName } = useAuth();
  const { showAlert } = useAlert();

  const [view, setView] = useState<'list' | 'wizard' | 'report'>('list');
  const [campaigns, setCampaigns] = useState<WhatsAppCampaign[]>([]);
  const [account, setAccount] = useState<WhatsAppAccount | null>(null);
  const [templates, setTemplates] = useState<WhatsAppTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [processingId, setProcessingId] = useState<string | null>(null);

  // Report state
  const [activeCampaign, setActiveCampaign] = useState<WhatsAppCampaign | null>(null);
  const [recipients, setRecipients] = useState<WhatsAppCampaignRecipient[]>([]);
  const [loadingRecipients, setLoadingRecipients] = useState(false);
  const [recPage, setRecPage] = useState(1);
  const recPageSize = 15;
  const [cancelConfirmId, setCancelConfirmId] = useState<string | null>(null);

  // Wizard state (Steps 1–5)
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [campName, setCampName] = useState('');
  const [campDesc, setCampDesc] = useState('');
  const [leads, setLeads] = useState<CampaignLeadRow[]>([]);
  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);
  const [teams, setTeams] = useState<{ id: string; name: string; branch_id: string | null }[]>([]);
  const [employees, setEmployees] = useState<{ id: string; full_name: string }[]>([]);
  const [suppressedPhones, setSuppressedPhones] = useState<Set<string>>(new Set());

  // Step 1 filters (status filter is ONLY for selection, never blocks messaging)
  const [leadSearch, setLeadSearch] = useState('');
  const [filterBranch, setFilterBranch] = useState('all');
  const [filterTeam, setFilterTeam] = useState('all');
  const [filterEmployee, setFilterEmployee] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [selectedLeadIds, setSelectedLeadIds] = useState<Set<string>>(new Set());

  // Step 2 & 3 template & personalisation
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [varMappings, setVarMappings] = useState<Record<string, { source: string; custom: string }>>({});
  const [mediaUrl, setMediaUrl] = useState('');

  // Step 5 execution
  const [sendMode, setSendMode] = useState<'now' | 'schedule'>('now');
  const [scheduledAt, setScheduledAt] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const selectedTemplate = templates.find((t) => t.id === selectedTemplateId) || null;
  const isAdmin = role === 'admin';

  const loadBaseData = useCallback(async () => {
    setLoading(true);
    const [campRes, accRes, tplRes] = await Promise.all([
      supabase
        .from('whatsapp_campaigns')
        .select(`
          *,
          whatsapp_templates ( element_name, language_code, category, status ),
          profiles!whatsapp_campaigns_created_by_fkey ( full_name )
        `)
        .order('created_at', { ascending: false }),
      supabase.from('whatsapp_accounts').select('*').eq('is_active', true).maybeSingle(),
      supabase.from('whatsapp_templates').select('*').order('element_name'),
    ]);

    if (!campRes.error) setCampaigns((campRes.data as unknown as WhatsAppCampaign[]) || []);
    if (!accRes.error) setAccount(accRes.data as WhatsAppAccount | null);
    if (!tplRes.error) setTemplates((tplRes.data as WhatsAppTemplate[]) || []);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadBaseData();
  }, [loadBaseData]);

  const openWizard = async () => {
    if (!account) {
      showAlert('Please configure your WhatsApp Business Account in WhatsApp Settings first.', 'Account Required');
      return;
    }
    setStep(1);
    setCampName('');
    setCampDesc('');
    setSelectedLeadIds(new Set());
    setSelectedTemplateId('');
    setVarMappings({});
    setMediaUrl('');
    setSendMode('now');
    setScheduledAt('');
    setView('wizard');

    const [leadsRes, brRes, tmRes, empRes, supRes] = await Promise.all([
      supabase
        .from('leads')
        .select(`
          id, full_name, phone, company_name, location, status, branch_id, team_id, created_at,
          branches ( name ),
          teams ( name ),
          lead_assignments!left ( status, assigned_to, profiles!lead_assignments_assigned_to_fkey ( full_name ) )
        `)
        .is('archived_at', null)
        .order('created_at', { ascending: false })
        .limit(1000),
      supabase.from('branches').select('id, name').order('name'),
      supabase.from('teams').select('id, name, branch_id').order('name'),
      supabase.from('profiles').select('id, full_name').eq('is_active', true).order('full_name'),
      supabase.from('whatsapp_suppression_list').select('phone').eq('is_active', true),
    ]);

    const mappedLeads: CampaignLeadRow[] = ((leadsRes.data || []) as Array<Record<string, unknown>>).map((l) => {
      const assignments = (l.lead_assignments as Array<{ status: string; assigned_to: string; profiles?: { full_name: string } }>) || [];
      const active = assignments.find((a) => a.status === 'active');
      const br = l.branches as { name: string } | null;
      const tm = l.teams as { name: string } | null;
      return {
        id: String(l.id),
        full_name: String(l.full_name),
        phone: (l.phone as string | null) || null,
        company_name: (l.company_name as string | null) || null,
        location: (l.location as string | null) || null,
        status: String(l.status),
        branch_id: (l.branch_id as string | null) || null,
        team_id: (l.team_id as string | null) || null,
        created_at: String(l.created_at),
        assigned_to: active?.assigned_to || null,
        assigned_name: active?.profiles?.full_name || null,
        branch_name: br?.name || null,
        team_name: tm?.name || null,
      };
    });

    setLeads(mappedLeads);
    setBranches((brRes.data || []) as { id: string; name: string }[]);
    setTeams((tmRes.data || []) as { id: string; name: string; branch_id: string | null }[]);
    setEmployees((empRes.data || []) as { id: string; full_name: string }[]);
    setSuppressedPhones(new Set(((supRes.data || []) as Array<{ phone: string }>).map((s) => s.phone)));
  };

  const selectedTemplateIdVal = selectedTemplate?.id || '';
  const selectedTemplateVarCount = selectedTemplate?.variables_count || 0;

  useEffect(() => {
    if (!selectedTemplateIdVal) return;
    const next: Record<string, { source: string; custom: string }> = {};
    for (let i = 1; i <= selectedTemplateVarCount; i++) {
      next[String(i)] = { source: i === 1 ? 'full_name' : 'custom', custom: '' };
    }
    setVarMappings(next);
  }, [selectedTemplateIdVal, selectedTemplateVarCount]);

  const filteredLeads = useMemo(() => {
    const q = leadSearch.toLowerCase();
    return leads.filter((l) => {
      if (q && !l.full_name.toLowerCase().includes(q) && !(l.phone || '').includes(q)) return false;
      if (filterBranch !== 'all' && l.branch_id !== filterBranch) return false;
      if (filterTeam !== 'all' && l.team_id !== filterTeam) return false;
      if (filterEmployee !== 'all' && l.assigned_to !== filterEmployee) return false;
      if (filterStatus !== 'all' && l.status !== filterStatus) return false;
      if (filterDateFrom && new Date(l.created_at) < new Date(filterDateFrom)) return false;
      return true;
    });
  }, [leads, leadSearch, filterBranch, filterTeam, filterEmployee, filterStatus, filterDateFrom]);

  const previewStats = useMemo(() => {
    const defaultCC = account?.default_country_code || '91';
    const seenPhones = new Set<string>();
    const valid: Array<{ lead: CampaignLeadRow; phone: string; params: string[] }> = [];
    const invalid: CampaignLeadRow[] = [];
    const suppressed: CampaignLeadRow[] = [];
    const duplicates: CampaignLeadRow[] = [];

    for (const lead of leads) {
      if (!selectedLeadIds.has(lead.id)) continue;
      const phone = normalizeWhatsAppPhone(lead.phone, defaultCC);
      if (!phone) {
        invalid.push(lead);
        continue;
      }
      if (seenPhones.has(phone)) {
        duplicates.push(lead);
        continue;
      }
      seenPhones.add(phone);

      if (selectedTemplate?.category === 'marketing' && suppressedPhones.has(phone)) {
        suppressed.push(lead);
        continue;
      }

      const params: string[] = [];
      if (selectedTemplate) {
        for (let i = 1; i <= selectedTemplate.variables_count; i++) {
          const map = varMappings[String(i)] || { source: 'custom', custom: '' };
          params.push(resolveTemplateVariable(map.source, lead, organizationName, map.custom));
        }
      }
      valid.push({ lead, phone, params });
    }

    return {
      totalSelected: selectedLeadIds.size,
      valid,
      invalid,
      suppressed,
      duplicates,
    };
  }, [leads, selectedLeadIds, account, selectedTemplate, suppressedPhones, varMappings, organizationName]);

  const handleLaunchCampaign = async () => {
    if (!account || !user || !selectedTemplate) return;
    if (!campName.trim()) {
      showAlert('Please enter a campaign name.', 'Validation Error');
      return;
    }
    if (selectedTemplate.status !== 'approved') {
      showAlert('Only Meta-approved templates can be used for campaigns.', 'Template Not Approved');
      return;
    }
    if (previewStats.valid.length === 0) {
      showAlert('No valid recipients remain after validation and suppression checks.', 'No Recipients');
      return;
    }
    if (sendMode === 'schedule' && !scheduledAt) {
      showAlert('Please select a schedule date and time.', 'Validation Error');
      return;
    }

    setSubmitting(true);
    try {
      const { data: camp, error: campErr } = await supabase
        .from('whatsapp_campaigns')
        .insert({
          organization_id: account.organization_id,
          account_id: account.id,
          branch_id: filterBranch !== 'all' ? filterBranch : null,
          created_by: user.id,
          template_id: selectedTemplate.id,
          name: campName.trim(),
          description: campDesc.trim() || null,
          status: sendMode === 'schedule' ? 'scheduled' : 'queued',
          variable_mappings: varMappings,
          filter_snapshot: {
            branch: filterBranch,
            team: filterTeam,
            employee: filterEmployee,
            crm_status_filter_only: filterStatus,
            date_from: filterDateFrom || null,
          },
          media_url: mediaUrl.trim() || null,
          scheduled_at: sendMode === 'schedule' ? new Date(scheduledAt).toISOString() : null,
          total_selected: previewStats.totalSelected,
          valid_count: previewStats.valid.length,
          invalid_count: previewStats.invalid.length,
          suppressed_count: previewStats.suppressed.length,
          restricted_count: previewStats.duplicates.length,
        })
        .select('*')
        .single();

      if (campErr || !camp) {
        showAlert(campErr?.message || 'Failed to create campaign.', 'Error');
        setSubmitting(false);
        return;
      }

      // Insert recipients (deduped by customer_phone)
      const recipientRows = [
        ...previewStats.valid.map((v) => ({
          organization_id: account.organization_id,
          campaign_id: camp.id,
          lead_id: v.lead.id,
          branch_id: v.lead.branch_id,
          assigned_to: v.lead.assigned_to,
          customer_phone: v.phone,
          customer_name: v.lead.full_name,
          resolved_params: v.params,
          status: 'pending',
        })),
        ...previewStats.suppressed.map((l) => ({
          organization_id: account.organization_id,
          campaign_id: camp.id,
          lead_id: l.id,
          branch_id: l.branch_id,
          assigned_to: l.assigned_to,
          customer_phone: normalizeWhatsAppPhone(l.phone, account.default_country_code) || `sup-${l.id}`,
          customer_name: l.full_name,
          resolved_params: [],
          status: 'skipped_suppressed',
          error_message: 'Opted out of marketing messages.',
        })),
      ];

      const { error: recErr } = await supabase.from('whatsapp_campaign_recipients').insert(recipientRows);
      if (recErr) {
        showAlert(`Campaign created, but failed to queue recipients: ${recErr.message}`, 'Partial Error');
      }

      if (sendMode === 'now') {
        const runRes = await invokeCampaignWorker(camp.id, Math.min(20, account.rate_limit_per_minute || 20));
        if (runRes.error) {
          showAlert(
            `Campaign queued, but initial batch returned: ${runRes.error}. Check Gupshup credentials and retry from Campaign Report.`,
            'Worker Warning',
          );
        } else {
          const r = runRes.data?.results?.[0];
          showAlert(
            `Campaign queued! First batch processed — Sent: ${r?.sent ?? 0}, Failed: ${r?.failed ?? 0}, Remaining: ${r?.remaining ?? 0}.`,
            'Campaign Started',
          );
        }
      } else {
        showAlert('Campaign scheduled successfully.', 'Scheduled');
      }

      await loadBaseData();
      setView('list');
    } finally {
      setSubmitting(false);
    }
  };

  const openReport = async (camp: WhatsAppCampaign) => {
    setActiveCampaign(camp);
    setRecPage(1);
    setView('report');
    setLoadingRecipients(true);
    const { data } = await supabase
      .from('whatsapp_campaign_recipients')
      .select('*')
      .eq('campaign_id', camp.id)
      .order('created_at', { ascending: true })
      .limit(1000);
    setRecipients((data as WhatsAppCampaignRecipient[]) || []);
    setLoadingRecipients(false);
  };

  const handleRunBatch = async (campId: string) => {
    setProcessingId(campId);
    const res = await invokeCampaignWorker(campId, Math.min(20, account?.rate_limit_per_minute || 20));
    if (res.error) {
      showAlert(res.error, 'Worker Error');
    } else {
      const r = res.data?.results?.[0];
      showAlert(`Batch complete — Sent: ${r?.sent ?? 0}, Failed: ${r?.failed ?? 0}, Skipped: ${r?.skipped ?? 0}, Remaining: ${r?.remaining ?? 0}.`, 'Batch Processed');
    }
    await loadBaseData();
    if (activeCampaign?.id === campId) {
      const { data: updated } = await supabase.from('whatsapp_campaigns').select('*, whatsapp_templates(element_name,language_code,category,status), profiles!whatsapp_campaigns_created_by_fkey(full_name)').eq('id', campId).single();
      if (updated) openReport(updated as unknown as WhatsAppCampaign);
    }
    setProcessingId(null);
  };

  const handlePause = async (campId: string) => {
    await supabase.from('whatsapp_campaigns').update({ status: 'paused', paused_at: new Date().toISOString() }).eq('id', campId);
    loadBaseData();
    if (activeCampaign?.id === campId) setActiveCampaign({ ...activeCampaign, status: 'paused' });
  };

  const handleResume = async (campId: string) => {
    await supabase.from('whatsapp_campaigns').update({ status: 'queued', paused_at: null }).eq('id', campId);
    loadBaseData();
    if (activeCampaign?.id === campId) setActiveCampaign({ ...activeCampaign, status: 'queued' });
  };

  const handleCancel = async (campId: string) => {
    await supabase.from('whatsapp_campaigns').update({ status: 'cancelled', cancelled_at: new Date().toISOString() }).eq('id', campId);
    loadBaseData();
    if (activeCampaign?.id === campId) setActiveCampaign({ ...activeCampaign, status: 'cancelled' });
  };

  // ---------------- RENDER: REPORT VIEW ----------------
  if (view === 'report' && activeCampaign) {
    const paginated = recipients.slice((recPage - 1) * recPageSize, recPage * recPageSize);
    const pendingCount = recipients.filter((r) => r.status === 'pending' || r.status === 'queued').length;

    return (
      <div>
        <div className="wa-page-header">
          <div>
            <button className="btn btn-secondary" onClick={() => setView('list')} style={{ marginBottom: '0.75rem' }}>
              <ArrowLeft size={14} /> Back to Campaigns
            </button>
            <h2>{activeCampaign.name}</h2>
            <p className="wa-page-subtitle">
              Template: {activeCampaign.whatsapp_templates?.element_name || '—'} · Created by {activeCampaign.profiles?.full_name || 'Unknown'}
            </p>
          </div>
          <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
            <Badge status={activeCampaign.status} />
            {isAdmin && (activeCampaign.status === 'queued' || activeCampaign.status === 'processing') && (
              <>
                <button className="btn btn-primary" onClick={() => handleRunBatch(activeCampaign.id)} disabled={processingId === activeCampaign.id}>
                  <Play size={14} /> {processingId === activeCampaign.id ? 'Processing...' : `Process Next Batch (${pendingCount} left)`}
                </button>
                <button className="btn btn-secondary" onClick={() => handlePause(activeCampaign.id)}>
                  <Pause size={14} /> Pause
                </button>
              </>
            )}
            {isAdmin && activeCampaign.status === 'paused' && (
              <button className="btn btn-primary" onClick={() => handleResume(activeCampaign.id)}>
                <Play size={14} /> Resume
              </button>
            )}
            {isAdmin && ['queued', 'scheduled', 'paused', 'processing'].includes(activeCampaign.status) && (
              <button className="btn btn-secondary" onClick={() => setCancelConfirmId(activeCampaign.id)}>
                <XCircle size={14} /> Cancel
              </button>
            )}
          </div>
        </div>

        {activeCampaign.last_error && (
          <div className="wa-banner wa-banner-error" style={{ marginBottom: '1rem' }}>
            {activeCampaign.last_error}
          </div>
        )}

        <div className="wa-grid-kpi">
          <Card><span className="kpi-label">Selected</span><div className="kpi-value">{activeCampaign.total_selected}</div></Card>
          <Card><span className="kpi-label">Sent</span><div className="kpi-value">{activeCampaign.sent_count}</div></Card>
          <Card><span className="kpi-label">Delivered</span><div className="kpi-value">{activeCampaign.delivered_count}</div></Card>
          <Card><span className="kpi-label">Read</span><div className="kpi-value">{activeCampaign.read_count}</div></Card>
          <Card><span className="kpi-label">Failed</span><div className="kpi-value" style={{ color: activeCampaign.failed_count > 0 ? 'var(--status-lost)' : 'inherit' }}>{activeCampaign.failed_count}</div></Card>
          <Card><span className="kpi-label">Replies</span><div className="kpi-value">{activeCampaign.reply_count}</div></Card>
          <Card><span className="kpi-label">Suppressed / Invalid</span><div className="kpi-value">{activeCampaign.suppressed_count + activeCampaign.invalid_count}</div></Card>
        </div>

        <Card>
          <div className="card-header">
            <span className="card-title">Recipient Delivery Records</span>
          </div>
          <div className="table-container">
            {loadingRecipients ? (
              <TableSkeleton rows={6} columns={6} />
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>Recipient</th>
                    <th>Phone</th>
                    <th>Status</th>
                    <th>Attempts</th>
                    <th>Sent / Read</th>
                    <th>Reply</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {paginated.length === 0 ? (
                    <tr><td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>No recipients recorded.</td></tr>
                  ) : (
                    paginated.map((r) => (
                      <tr key={r.id}>
                        <td style={{ fontWeight: 500 }}>{r.customer_name || '—'}</td>
                        <td>{formatWhatsAppPhone(r.customer_phone)}</td>
                        <td><Badge status={r.status} /></td>
                        <td>{r.attempt_count}</td>
                        <td style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                          {r.read_at ? `Read ${new Date(r.read_at).toLocaleString()}` : r.delivered_at ? `Delivered ${new Date(r.delivered_at).toLocaleString()}` : r.sent_at ? `Sent ${new Date(r.sent_at).toLocaleString()}` : '—'}
                        </td>
                        <td style={{ fontSize: '0.78rem', color: r.replied_at ? '#047857' : 'var(--text-secondary)' }}>
                          {r.replied_at ? new Date(r.replied_at).toLocaleString() : '—'}
                        </td>
                        <td style={{ fontSize: '0.75rem', color: 'var(--status-lost)' }}>{r.error_message || '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
          {recipients.length > 0 && (
            <Pagination currentPage={recPage} totalPages={Math.ceil(recipients.length / recPageSize)} onPageChange={setRecPage} totalItems={recipients.length} itemsPerPage={recPageSize} />
          )}
        </Card>

        <ConfirmModal
          isOpen={!!cancelConfirmId}
          onClose={() => setCancelConfirmId(null)}
          onConfirm={() => { if (cancelConfirmId) handleCancel(cancelConfirmId); }}
          title="Cancel Campaign"
          message="Are you sure you want to cancel this campaign? Queued messages will not be sent."
          confirmText="Cancel Campaign"
          isDestructive
        />
      </div>
    );
  }

  // ---------------- RENDER: WIZARD VIEW ----------------
  if (view === 'wizard') {
    const sampleValid = previewStats.valid.slice(0, 3);
    const hasApprovedTemplates = templates.some((t) => t.status === 'approved');

    return (
      <div>
        <div className="wa-page-header">
          <div>
            <button className="btn btn-secondary" onClick={() => setView('list')} style={{ marginBottom: '0.75rem' }}>
              <ArrowLeft size={14} /> Cancel
            </button>
            <h2>Create Bulk WhatsApp Campaign</h2>
            <p className="wa-page-subtitle">
              Leads across every CRM status are eligible for selection. CRM status filters only help narrow your audience.
            </p>
          </div>
        </div>

        <div className="wa-stepper">
          {['1. Select Leads', '2. Select Template', '3. Personalise', '4. Preview', '5. Execute'].map((label, idx) => {
            const s = idx + 1;
            return (
              <span key={label} className={`wa-step-pill ${step === s ? 'active' : step > s ? 'done' : ''}`}>
                {label}
              </span>
            );
          })}
        </div>

        <Card>
          {/* STEP 1: Select Leads */}
          {step === 1 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '0.75rem' }}>
                <div className="header-search" style={{ width: '100%', backgroundColor: 'var(--bg-app)' }}>
                  <Search size={14} color="var(--text-secondary)" />
                  <input placeholder="Search name/phone..." value={leadSearch} onChange={(e) => setLeadSearch(e.target.value)} />
                </div>
                <Select value={filterBranch} onChange={(v) => setFilterBranch(String(v))} options={[{ value: 'all', label: 'All Branches' }, ...branches.map((b) => ({ value: b.id, label: b.name }))]} />
                <Select value={filterTeam} onChange={(v) => setFilterTeam(String(v))} options={[{ value: 'all', label: 'All Teams' }, ...teams.map((t) => ({ value: t.id, label: t.name }))]} />
                <Select value={filterEmployee} onChange={(v) => setFilterEmployee(String(v))} options={[{ value: 'all', label: 'All Employees' }, ...employees.map((e) => ({ value: e.id, label: e.full_name }))]} />
                <Select value={filterStatus} onChange={(v) => setFilterStatus(String(v))} options={LEAD_STATUS_OPTIONS} />
                <input type="date" className="wa-input" value={filterDateFrom} onChange={(e) => setFilterDateFrom(e.target.value)} />
              </div>

              <div className="flex justify-between items-center" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
                <span style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
                  Showing {filteredLeads.length} leads · <strong>{selectedLeadIds.size}</strong> selected
                </span>
                <div className="flex gap-2">
                  <button className="btn btn-secondary" onClick={() => setSelectedLeadIds(new Set(filteredLeads.map((l) => l.id)))}>
                    Select All Filtered
                  </button>
                  <button className="btn btn-secondary" onClick={() => setSelectedLeadIds(new Set())}>
                    Clear Selection
                  </button>
                </div>
              </div>

              <div className="table-container" style={{ maxHeight: '380px', overflowY: 'auto' }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th style={{ width: '40px' }}></th>
                      <th>Lead</th>
                      <th>Phone</th>
                      <th>CRM Status</th>
                      <th>Branch / Team</th>
                      <th>Assigned To</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLeads.slice(0, 200).map((l) => (
                      <tr key={l.id}>
                        <td>
                          <input
                            type="checkbox"
                            checked={selectedLeadIds.has(l.id)}
                            onChange={(e) => {
                              const next = new Set(selectedLeadIds);
                              if (e.target.checked) next.add(l.id);
                              else next.delete(l.id);
                              setSelectedLeadIds(next);
                            }}
                          />
                        </td>
                        <td style={{ fontWeight: 500 }}>{l.full_name}</td>
                        <td>{l.phone || <span style={{ color: 'var(--status-lost)' }}>Missing</span>}</td>
                        <td><Badge status={l.status} /></td>
                        <td style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                          {l.branch_name || '—'} / {l.team_name || '—'}
                        </td>
                        <td style={{ color: 'var(--text-secondary)' }}>{l.assigned_name || 'Unassigned'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {filteredLeads.length > 200 && (
                <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  Showing first 200 rows; &ldquo;Select All Filtered&rdquo; selects all {filteredLeads.length}.
                </p>
              )}

              <div className="flex justify-end">
                <button className="btn btn-primary" onClick={() => setStep(2)} disabled={selectedLeadIds.size === 0}>
                  Next: Select Template <ArrowRight size={15} />
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: Select Template */}
          {step === 2 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {!hasApprovedTemplates && (
                <div className="wa-banner wa-banner-warn">
                  No Meta-approved templates are currently synced. Pending templates are shown below for visibility, but cannot be used to launch a campaign until Meta approves them.
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: '1rem' }}>
                {templates.map((t) => {
                  const approved = t.status === 'approved';
                  const selected = selectedTemplateId === t.id;
                  return (
                    <div
                      key={t.id}
                      onClick={() => approved && setSelectedTemplateId(t.id)}
                      style={{
                        padding: '1rem',
                        borderRadius: 'var(--radius-md)',
                        border: selected ? '2px solid var(--accent-lime)' : '1px solid var(--border)',
                        backgroundColor: approved ? 'var(--bg-surface)' : 'var(--bg-app)',
                        opacity: approved ? 1 : 0.65,
                        cursor: approved ? 'pointer' : 'not-allowed',
                      }}
                    >
                      <div className="flex justify-between items-center" style={{ marginBottom: '0.5rem' }}>
                        <strong style={{ fontSize: '0.9rem' }}>{t.element_name}</strong>
                        <Badge status={t.status} />
                      </div>
                      <p style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginBottom: '0.5rem', textTransform: 'capitalize' }}>
                        {t.category} · {t.language_code} · Header: {t.header_type || 'NONE'} · {t.variables_count} var(s)
                      </p>
                      <p style={{ fontSize: '0.8rem', whiteSpace: 'pre-wrap', color: 'var(--text-primary)' }}>
                        {t.body_text.slice(0, 180)}
                      </p>
                    </div>
                  );
                })}
                {templates.length === 0 && (
                  <p style={{ color: 'var(--text-secondary)' }}>No templates found. Sync templates from Gupshup first.</p>
                )}
              </div>

              <div className="flex justify-between">
                <button className="btn btn-secondary" onClick={() => setStep(1)}><ArrowLeft size={15} /> Back</button>
                <button className="btn btn-primary" onClick={() => setStep(3)} disabled={!selectedTemplate || selectedTemplate.status !== 'approved'}>
                  Next: Personalise <ArrowRight size={15} />
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: Personalisation */}
          {step === 3 && selectedTemplate && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
                Map template variables for <strong>{selectedTemplate.element_name}</strong>.
              </p>

              {['IMAGE', 'VIDEO', 'DOCUMENT'].includes((selectedTemplate.header_type || '').toUpperCase()) && (
                <div>
                  <label className="wa-label">Header Media URL ({selectedTemplate.header_type})</label>
                  <input className="wa-input" placeholder="https://..." value={mediaUrl} onChange={(e) => setMediaUrl(e.target.value)} />
                </div>
              )}

              {selectedTemplate.variables_count === 0 ? (
                <div className="wa-banner wa-banner-info">This template has no dynamic variables.</div>
              ) : (
                Array.from({ length: selectedTemplate.variables_count }).map((_, i) => {
                  const key = String(i + 1);
                  const current = varMappings[key] || { source: 'full_name', custom: '' };
                  return (
                    <div key={key} style={{ display: 'grid', gridTemplateColumns: '100px 240px 1fr', gap: '0.75rem', alignItems: 'center' }}>
                      <strong style={{ fontSize: '0.875rem' }}>{`{{${key}}}`}</strong>
                      <Select
                        value={current.source}
                        onChange={(v) => setVarMappings({ ...varMappings, [key]: { ...current, source: String(v) } })}
                        options={VARIABLE_SOURCE_OPTIONS}
                      />
                      {current.source === 'custom' && (
                        <input
                          className="wa-input"
                          placeholder="Static fallback text"
                          value={current.custom}
                          onChange={(e) => setVarMappings({ ...varMappings, [key]: { ...current, custom: e.target.value } })}
                        />
                      )}
                    </div>
                  );
                })
              )}

              {sampleValid.length > 0 && (
                <div>
                  <p className="wa-label">Live Message Preview (first {sampleValid.length} recipient(s))</p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    {sampleValid.map((s) => (
                      <div key={s.lead.id} style={{ padding: '0.75rem', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-app)', fontSize: '0.85rem', whiteSpace: 'pre-wrap' }}>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
                          To: {s.lead.full_name} ({formatWhatsAppPhone(s.phone)})
                        </div>
                        {renderTemplateBody(selectedTemplate.body_text, s.params)}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-between">
                <button className="btn btn-secondary" onClick={() => setStep(2)}><ArrowLeft size={15} /> Back</button>
                <button className="btn btn-primary" onClick={() => setStep(4)}>
                  Next: Preview <ArrowRight size={15} />
                </button>
              </div>
            </div>
          )}

          {/* STEP 4: Campaign Preview */}
          {step === 4 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div className="wa-grid-kpi">
                <Card><span className="kpi-label">Total Selected</span><div className="kpi-value">{previewStats.totalSelected}</div></Card>
                <Card><span className="kpi-label">Valid Recipients</span><div className="kpi-value" style={{ color: '#047857' }}>{previewStats.valid.length}</div></Card>
                <Card><span className="kpi-label">Invalid Phone</span><div className="kpi-value" style={{ color: previewStats.invalid.length > 0 ? 'var(--status-lost)' : 'inherit' }}>{previewStats.invalid.length}</div></Card>
                <Card><span className="kpi-label">Suppressed (Opt-out)</span><div className="kpi-value">{previewStats.suppressed.length}</div></Card>
                <Card><span className="kpi-label">Duplicates Skipped</span><div className="kpi-value">{previewStats.duplicates.length}</div></Card>
                <Card><span className="kpi-label">Est. Messages</span><div className="kpi-value">{previewStats.valid.length}</div></Card>
              </div>

              {account?.daily_unique_recipient_limit !== null && previewStats.valid.length > (account?.daily_unique_recipient_limit || 0) && (
                <div className="wa-banner wa-banner-warn">
                  Selected recipients ({previewStats.valid.length}) exceed the configured account daily unique recipient limit ({account?.daily_unique_recipient_limit}). The worker will pause remaining recipients once capacity is hit.
                </div>
              )}

              <div className="flex justify-between">
                <button className="btn btn-secondary" onClick={() => setStep(3)}><ArrowLeft size={15} /> Back</button>
                <button className="btn btn-primary" onClick={() => setStep(5)} disabled={previewStats.valid.length === 0}>
                  Next: Execute <ArrowRight size={15} />
                </button>
              </div>
            </div>
          )}

          {/* STEP 5: Execution */}
          {step === 5 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', maxWidth: '560px' }}>
              <div>
                <label className="wa-label">Campaign Name *</label>
                <input className="wa-input" placeholder="e.g. Festive Product Launch" value={campName} onChange={(e) => setCampName(e.target.value)} />
              </div>
              <div>
                <label className="wa-label">Description (Optional)</label>
                <textarea className="wa-textarea" rows={2} value={campDesc} onChange={(e) => setCampDesc(e.target.value)} />
              </div>
              <div className="flex gap-2">
                <button type="button" className={`wa-chip ${sendMode === 'now' ? 'active' : ''}`} onClick={() => setSendMode('now')}>
                  Send Now (Rate-limited Batches)
                </button>
                <button type="button" className={`wa-chip ${sendMode === 'schedule' ? 'active' : ''}`} onClick={() => setSendMode('schedule')}>
                  Schedule for Later
                </button>
              </div>
              {sendMode === 'schedule' && (
                <div>
                  <label className="wa-label">Scheduled Date & Time *</label>
                  <DatePicker value={scheduledAt} onChange={setScheduledAt} placeholder="Select launch date & time" />
                </div>
              )}
              <div className="wa-banner wa-banner-info">
                Rate limit: up to {account?.rate_limit_per_minute || 30} messages/minute. Messages are sent safely in batches with automatic duplicate prevention and retries.
              </div>
              <div className="flex justify-between">
                <button className="btn btn-secondary" onClick={() => setStep(4)}><ArrowLeft size={15} /> Back</button>
                <button className="btn btn-primary" onClick={handleLaunchCampaign} disabled={submitting}>
                  <Play size={14} /> {submitting ? 'Launching...' : sendMode === 'now' ? 'Queue & Start Campaign' : 'Schedule Campaign'}
                </button>
              </div>
            </div>
          )}
        </Card>
      </div>
    );
  }

  // ---------------- RENDER: LIST VIEW ----------------
  return (
    <div>
      <div className="wa-page-header">
        <div>
          <h2>WhatsApp Campaigns</h2>
          <p className="wa-page-subtitle">
            Bulk template campaigns with rate limiting, opt-out suppression, retries, and recipient tracking.
          </p>
        </div>
        <div className="flex gap-2">
          <button className="btn btn-secondary" onClick={loadBaseData}>
            <RefreshCw size={15} /> Refresh
          </button>
          {isAdmin && (
            <button className="btn btn-primary" onClick={openWizard}>
              <Plus size={15} /> New Campaign
            </button>
          )}
        </div>
      </div>

      <Card>
        <div className="table-container">
          {loading ? (
            <TableSkeleton rows={5} columns={7} />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th>Template</th>
                  <th>Status</th>
                  <th>Selected</th>
                  <th>Sent</th>
                  <th>Delivered / Read</th>
                  <th>Failed</th>
                  <th>Replies</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {campaigns.length === 0 ? (
                  <tr>
                    <td colSpan={9} style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '2rem' }}>
                      No campaigns created yet.
                    </td>
                  </tr>
                ) : (
                  campaigns.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{c.name}</div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                          {new Date(c.created_at).toLocaleString()}
                        </div>
                      </td>
                      <td>{c.whatsapp_templates?.element_name || '—'}</td>
                      <td><Badge status={c.status} /></td>
                      <td>{c.total_selected}</td>
                      <td>{c.sent_count}</td>
                      <td>{c.delivered_count} / {c.read_count}</td>
                      <td style={{ color: c.failed_count > 0 ? 'var(--status-lost)' : 'inherit' }}>{c.failed_count}</td>
                      <td>{c.reply_count}</td>
                      <td>
                        <button
                          className="btn btn-secondary"
                          style={{ padding: '0.3rem 0.7rem', fontSize: '0.78rem' }}
                          onClick={() => openReport(c)}
                        >
                          <Eye size={14} /> Report
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </Card>
    </div>
  );
};
