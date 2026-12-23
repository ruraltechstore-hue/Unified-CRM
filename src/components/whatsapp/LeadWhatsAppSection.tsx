import React, { useEffect, useState, useCallback } from 'react';
import { MessageSquare, Send, Check, CheckCheck, AlertCircle, Clock, ExternalLink } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAlert } from '../../context/AlertContext';
import { Select } from '../ui/Select';
import {
  formatWhatsAppPhone,
  getServiceWindowState,
  invokeSendWhatsAppMessage,
  renderTemplateBody,
  resolveTemplateVariable,
} from '../../lib/whatsapp';
import type { WhatsAppConversation, WhatsAppMessage, WhatsAppTemplate } from '../../types/whatsapp';
import '../../pages/whatsapp/whatsapp.css';

interface LeadWhatsAppSectionProps {
  lead: {
    id: string;
    name: string;
    phone?: string;
    company?: string;
    location?: string;
    assignedTo?: string;
  };
}

export const LeadWhatsAppSection: React.FC<LeadWhatsAppSectionProps> = ({ lead }) => {
  const { organizationName } = useAuth();
  const { showAlert } = useAlert();
  const navigate = useNavigate();

  const [conversation, setConversation] = useState<WhatsAppConversation | null>(null);
  const [messages, setMessages] = useState<WhatsAppMessage[]>([]);
  const [templates, setTemplates] = useState<WhatsAppTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);

  const [mode, setMode] = useState<'text' | 'template'>('template');
  const [replyText, setReplyText] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [templateParams, setTemplateParams] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);

    const [convRes, tplRes] = await Promise.all([
      supabase
        .from('whatsapp_conversations')
        .select('*')
        .eq('lead_id', lead.id)
        .order('last_message_at', { ascending: false, nullsFirst: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from('whatsapp_templates')
        .select('*')
        .eq('status', 'approved')
        .order('element_name', { ascending: true }),
    ]);

    const conv = convRes.data as WhatsAppConversation | null;
    setConversation(conv);
    setTemplates((tplRes.data as WhatsAppTemplate[]) || []);

    if (conv) {
      const windowState = getServiceWindowState(conv.service_window_expires_at);
      setMode(windowState.isOpen ? 'text' : 'template');

      const { data: msgRows } = await supabase
        .from('whatsapp_messages')
        .select('*')
        .eq('conversation_id', conv.id)
        .order('created_at', { ascending: true })
        .limit(25);
      setMessages((msgRows as WhatsAppMessage[]) || []);
    } else {
      setMessages([]);
      setMode('template');
    }
    setLoading(false);
  }, [lead.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Update default template params when template changes
  useEffect(() => {
    const tpl = templates.find((t) => t.id === selectedTemplateId);
    if (!tpl) {
      setTemplateParams([]);
      return;
    }
    const defaults: string[] = [];
    for (let i = 0; i < tpl.variables_count; i++) {
      const mappedKey = tpl.default_mappings?.[String(i + 1)] || (i === 0 ? 'full_name' : 'custom');
      defaults.push(
        resolveTemplateVariable(
          mappedKey,
          {
            full_name: lead.name,
            phone: lead.phone,
            company_name: lead.company !== 'N/A' ? lead.company : '',
            location: lead.location !== 'N/A' ? lead.location : '',
            assigned_name: lead.assignedTo !== 'Unassigned' ? lead.assignedTo : '',
          },
          organizationName,
          '',
        ),
      );
    }
    setTemplateParams(defaults);
  }, [selectedTemplateId, templates, lead, organizationName]);

  const windowState = getServiceWindowState(conversation?.service_window_expires_at);
  const selectedTemplate = templates.find((t) => t.id === selectedTemplateId) || null;
  const lastMsg = messages.length > 0 ? messages[messages.length - 1] : null;

  const renderTick = (status: string) => {
    if (status === 'read') return <CheckCheck size={12} color="#10b981" />;
    if (status === 'delivered') return <CheckCheck size={12} />;
    if (status === 'sent') return <Check size={12} />;
    if (status === 'failed') return <AlertCircle size={12} color="#ef4444" />;
    return <Clock size={12} />;
  };

  const handleSend = async () => {
    if (!lead.phone) {
      showAlert('This lead does not have a phone number for WhatsApp.', 'Validation Error');
      return;
    }
    setSending(true);
    setErrorMsg(null);

    const payload =
      mode === 'text'
        ? {
            lead_id: lead.id,
            conversation_id: conversation?.id || null,
            message_type: 'text' as const,
            text: replyText.trim(),
            idempotency_key: `lead-ui:${lead.id}:${Date.now()}`,
          }
        : {
            lead_id: lead.id,
            conversation_id: conversation?.id || null,
            message_type: 'template' as const,
            template_id: selectedTemplateId,
            template_params: templateParams,
            idempotency_key: `lead-tpl:${lead.id}:${selectedTemplateId}:${Date.now()}`,
          };

    const res = await invokeSendWhatsAppMessage(payload);
    if (res.error) {
      setErrorMsg(res.error);
    } else {
      setReplyText('');
      await loadData();
    }
    setSending(false);
  };

  return (
    <div style={{ borderTop: '1px solid var(--border)', paddingTop: '1.25rem' }}>
      <div className="flex justify-between items-center" style={{ marginBottom: '0.75rem' }}>
        <div className="flex items-center gap-2">
          <MessageSquare size={16} color="var(--text-secondary)" />
          <p style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
            WhatsApp
          </p>
        </div>
        {conversation && (
          <button
            className="btn btn-secondary"
            style={{ padding: '0.25rem 0.65rem', fontSize: '0.75rem' }}
            onClick={() => navigate(`/whatsapp/inbox?conversation=${conversation.id}`)}
          >
            Open Inbox <ExternalLink size={12} />
          </button>
        )}
      </div>

      {!lead.phone ? (
        <div className="wa-banner wa-banner-warn">
          No phone number stored for this lead. Add a phone number to send WhatsApp messages.
        </div>
      ) : loading ? (
        <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Loading WhatsApp history...</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', fontSize: '0.8rem' }}>
            <div>
              <span style={{ color: 'var(--text-secondary)' }}>WhatsApp Number</span>
              <p style={{ fontWeight: 500 }}>{formatWhatsAppPhone(conversation?.customer_phone || lead.phone)}</p>
            </div>
            <div>
              <span style={{ color: 'var(--text-secondary)' }}>Last Contacted</span>
              <p style={{ fontWeight: 500 }}>
                {conversation?.last_message_at ? new Date(conversation.last_message_at).toLocaleString() : 'Never'}
              </p>
            </div>
          </div>

          <div className={`wa-banner ${windowState.isOpen ? 'wa-banner-ok' : 'wa-banner-warn'}`}>
            <Clock size={14} />
            <span>{windowState.label}</span>
          </div>

          {lastMsg && (
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <span>Last status:</span>
              <span className={`badge badge-${lastMsg.status}`}>{lastMsg.status}</span>
              {lastMsg.failure_reason && <span style={{ color: 'var(--status-lost)' }}>({lastMsg.failure_reason})</span>}
            </div>
          )}

          {/* Compact recent conversation history */}
          {messages.length > 0 && (
            <div
              style={{
                maxHeight: '220px',
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.45rem',
                padding: '0.65rem',
                backgroundColor: 'var(--bg-app)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border)',
              }}
            >
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`wa-bubble ${
                    m.direction === 'incoming'
                      ? 'wa-bubble-in'
                      : m.status === 'failed'
                      ? 'wa-bubble-out wa-bubble-failed'
                      : 'wa-bubble-out'
                  }`}
                  style={{ maxWidth: '88%', fontSize: '0.8rem' }}
                >
                  <div>{m.body_text || `[${m.message_type}]`}</div>
                  <div className="wa-bubble-meta">
                    <span>{new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                    {m.direction === 'outgoing' && renderTick(m.status)}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Send mode toggle */}
          <div className="flex gap-2">
            <button
              type="button"
              className={`wa-chip ${mode === 'text' ? 'active' : ''}`}
              onClick={() => setMode('text')}
              disabled={!windowState.isOpen}
              title={!windowState.isOpen ? '24h customer service window is closed' : ''}
              style={{ opacity: windowState.isOpen ? 1 : 0.5, cursor: windowState.isOpen ? 'pointer' : 'not-allowed' }}
            >
              Free-form Reply
            </button>
            <button
              type="button"
              className={`wa-chip ${mode === 'template' ? 'active' : ''}`}
              onClick={() => setMode('template')}
            >
              Approved Template
            </button>
          </div>

          {errorMsg && <div className="wa-banner wa-banner-error">{errorMsg}</div>}

          {mode === 'text' ? (
            <>
              <textarea
                className="wa-textarea"
                rows={3}
                placeholder="Type your WhatsApp reply..."
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                disabled={!windowState.isOpen || sending}
              />
              <button
                className="btn btn-primary"
                onClick={handleSend}
                disabled={!windowState.isOpen || !replyText.trim() || sending}
              >
                <Send size={14} /> {sending ? 'Sending...' : 'Send WhatsApp Message'}
              </button>
            </>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              {templates.length === 0 ? (
                <div className="wa-banner wa-banner-info">
                  No Meta-approved templates are synced yet. Once your submitted template is approved, sync it in WhatsApp → Message Templates.
                </div>
              ) : (
                <>
                  <Select
                    value={selectedTemplateId}
                    onChange={(v) => setSelectedTemplateId(String(v))}
                    placeholder="Select approved template..."
                    options={templates.map((t) => ({
                      value: t.id,
                      label: `${t.element_name} (${t.language_code} · ${t.category})`,
                    }))}
                  />
                  {selectedTemplate && selectedTemplate.variables_count > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                      {Array.from({ length: selectedTemplate.variables_count }).map((_, i) => (
                        <input
                          key={i}
                          className="wa-input"
                          placeholder={`Variable {{${i + 1}}}`}
                          value={templateParams[i] || ''}
                          onChange={(e) => {
                            const next = [...templateParams];
                            next[i] = e.target.value;
                            setTemplateParams(next);
                          }}
                        />
                      ))}
                    </div>
                  )}
                  {selectedTemplate && (
                    <div
                      style={{
                        padding: '0.65rem',
                        borderRadius: 'var(--radius-md)',
                        backgroundColor: 'var(--bg-app)',
                        border: '1px solid var(--border)',
                        fontSize: '0.8rem',
                        whiteSpace: 'pre-wrap',
                      }}
                    >
                      {renderTemplateBody(selectedTemplate.body_text, templateParams)}
                    </div>
                  )}
                  <button
                    className="btn btn-primary"
                    onClick={handleSend}
                    disabled={!selectedTemplateId || sending}
                  >
                    <Send size={14} /> {sending ? 'Sending...' : 'Send Template Message'}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
