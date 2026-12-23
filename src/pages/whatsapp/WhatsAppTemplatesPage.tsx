import React, { useEffect, useState, useCallback } from 'react';
import { RefreshCw, Search, Eye, FileText } from 'lucide-react';
import { Card, Badge, Select, TableSkeleton } from '../../components/ui';
import { Modal } from '../../components/ui/Modal';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAlert } from '../../context/AlertContext';
import { invokeSyncGupshupTemplates } from '../../lib/whatsapp';
import type { WhatsAppTemplate } from '../../types/whatsapp';
import './whatsapp.css';

export const WhatsAppTemplatesPage: React.FC = () => {
  const { role } = useAuth();
  const { showAlert } = useAlert();
  const [templates, setTemplates] = useState<WhatsAppTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [previewTemplate, setPreviewTemplate] = useState<WhatsAppTemplate | null>(null);

  const fetchTemplates = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('whatsapp_templates')
      .select('*')
      .order('last_synced_at', { ascending: false });
    if (!error) {
      setTemplates((data as WhatsAppTemplate[]) || []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchTemplates();
  }, [fetchTemplates]);

  const handleSync = async () => {
    setSyncing(true);
    const res = await invokeSyncGupshupTemplates();
    if (res.error) {
      showAlert(res.error, 'Sync Failed');
    } else {
      showAlert(`Synced ${res.synced ?? 0} of ${res.total_received ?? 0} templates from Gupshup.`, 'Templates Synced');
      fetchTemplates();
    }
    setSyncing(false);
  };

  const filtered = templates.filter((t) => {
    const q = search.toLowerCase();
    const matchesSearch = !q || t.element_name.toLowerCase().includes(q) || t.body_text.toLowerCase().includes(q);
    const matchesStatus = statusFilter === 'all' || t.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const approvedCount = templates.filter((t) => t.status === 'approved').length;
  const pendingCount = templates.filter((t) => t.status === 'pending').length;

  return (
    <div>
      <div className="wa-page-header">
        <div>
          <h2>Message Templates</h2>
          <p className="wa-page-subtitle">
            {approvedCount} approved · {pendingCount} pending Meta review
          </p>
        </div>
        <div className="flex gap-2">
          {role === 'admin' && (
            <button className="btn btn-primary" onClick={handleSync} disabled={syncing}>
              <RefreshCw size={15} /> {syncing ? 'Syncing...' : 'Sync from Gupshup'}
            </button>
          )}
        </div>
      </div>

      {pendingCount > 0 && (
        <div className="wa-banner wa-banner-warn" style={{ marginBottom: '1.25rem' }}>
          <FileText size={16} />
          <span>
            {pendingCount} template(s) are currently pending Meta review and cannot be used for business-initiated messages or campaigns until approved.
          </span>
        </div>
      )}

      <Card>
        <div className="flex justify-between items-center gap-4" style={{ marginBottom: '1.25rem', flexWrap: 'wrap' }}>
          <div className="header-search" style={{ backgroundColor: 'var(--bg-app)', width: '280px' }}>
            <Search size={15} color="var(--text-secondary)" />
            <input
              type="text"
              placeholder="Search templates..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div style={{ width: '180px' }}>
            <Select
              value={statusFilter}
              onChange={(v) => setStatusFilter(String(v))}
              options={[
                { value: 'all', label: 'All Statuses' },
                { value: 'approved', label: 'Approved' },
                { value: 'pending', label: 'Pending Review' },
                { value: 'rejected', label: 'Rejected' },
                { value: 'paused', label: 'Paused' },
                { value: 'disabled', label: 'Disabled' },
              ]}
            />
          </div>
        </div>

        <div className="table-container">
          {loading ? (
            <TableSkeleton rows={5} columns={6} />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Template Name</th>
                  <th>Category</th>
                  <th>Language</th>
                  <th>Header</th>
                  <th>Variables</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '2rem' }}>
                      No templates synced yet. Configure Gupshup credentials and click &ldquo;Sync from Gupshup&rdquo;.
                    </td>
                  </tr>
                ) : (
                  filtered.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{t.element_name}</div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontFamily: 'monospace' }}>
                          {t.gupshup_template_id.slice(0, 12)}...
                        </div>
                      </td>
                      <td style={{ textTransform: 'capitalize' }}>{t.category}</td>
                      <td>{t.language_code}</td>
                      <td>{t.header_type || 'NONE'}</td>
                      <td>{t.variables_count}</td>
                      <td>
                        <Badge status={t.status} />
                      </td>
                      <td>
                        <button
                          className="btn btn-secondary"
                          style={{ padding: '0.3rem 0.7rem', fontSize: '0.78rem' }}
                          onClick={() => setPreviewTemplate(t)}
                        >
                          <Eye size={14} /> Preview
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

      <Modal
        isOpen={!!previewTemplate}
        onClose={() => setPreviewTemplate(null)}
        title={previewTemplate ? `Template: ${previewTemplate.element_name}` : 'Template'}
        width="560px"
      >
        {previewTemplate && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div className="flex items-center gap-2">
              <Badge status={previewTemplate.status} />
              <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', textTransform: 'capitalize' }}>
                {previewTemplate.category} · {previewTemplate.language_code} · {previewTemplate.template_type}
              </span>
            </div>
            {previewTemplate.rejection_reason && (
              <div className="wa-banner wa-banner-error">
                Rejection reason: {previewTemplate.rejection_reason}
              </div>
            )}
            <div
              style={{
                padding: '1rem',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border)',
                backgroundColor: 'var(--bg-app)',
                whiteSpace: 'pre-wrap',
                fontSize: '0.9rem',
              }}
            >
              {previewTemplate.header_text && (
                <div style={{ fontWeight: 700, marginBottom: '0.5rem' }}>{previewTemplate.header_text}</div>
              )}
              <div>{previewTemplate.body_text}</div>
              {previewTemplate.footer_text && (
                <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.6rem' }}>
                  {previewTemplate.footer_text}
                </div>
              )}
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              Last synced: {new Date(previewTemplate.last_synced_at).toLocaleString()} · Gupshup ID:{' '}
              <span style={{ fontFamily: 'monospace' }}>{previewTemplate.gupshup_template_id}</span>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
