import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Search,
  Send,
  Check,
  CheckCheck,
  AlertCircle,
  Clock,
  CalendarPlus,
  Link2,
  MessageSquare,
} from 'lucide-react';
import { Badge, Select, DatePicker } from '../../components/ui';
import { Modal } from '../../components/ui/Modal';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAlert } from '../../context/AlertContext';
import {
  formatWhatsAppPhone,
  getServiceWindowState,
  invokeSendWhatsAppMessage,
  renderTemplateBody,
  resolveTemplateVariable,
} from '../../lib/whatsapp';
import type {
  WaConversationStatus,
  WhatsAppConversation,
  WhatsAppMessage,
  WhatsAppTemplate,
  WhatsAppUnmatchedContact,
} from '../../types/whatsapp';
import './whatsapp.css';

export const WhatsAppInboxPage: React.FC = () => {
  const { role, user, organizationName } = useAuth();
  const { showAlert } = useAlert();
  const [searchParams] = useSearchParams();
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const selectedConvIdRef = useRef<string | null>(searchParams.get('conversation'));

  const [conversations, setConversations] = useState<WhatsAppConversation[]>([]);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(searchParams.get('conversation'));
  const [messages, setMessages] = useState<WhatsAppMessage[]>([]);
  const [templates, setTemplates] = useState<WhatsAppTemplate[]>([]);
  const [employees, setEmployees] = useState<{ id: string; full_name: string }[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingMsgs, setLoadingMsgs] = useState(false);

  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<string>(searchParams.get('filter') || 'all');

  // Composer state
  const [composerMode, setComposerMode] = useState<'text' | 'template'>('text');
  const [replyText, setReplyText] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [templateParams, setTemplateParams] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  // Follow-up modal (reuses existing follow_ups table)
  const [isFollowUpOpen, setIsFollowUpOpen] = useState(false);
  const [fuTitle, setFuTitle] = useState('');
  const [fuDate, setFuDate] = useState('');
  const [fuNotes, setFuNotes] = useState('');

  // Unmatched contact linking modal (admin only)
  const [isLinkOpen, setIsLinkOpen] = useState(false);
  const [linkLeadId, setLinkLeadId] = useState('');
  const [availableLeads, setAvailableLeads] = useState<{ id: string; full_name: string; phone: string | null }[]>([]);

  const selectedConv = conversations.find((c) => c.id === selectedConvId) || null;
  const windowState = getServiceWindowState(selectedConv?.service_window_expires_at);
  const selectedTemplate = templates.find((t) => t.id === selectedTemplateId) || null;

  const fetchConversations = useCallback(async () => {
    setLoadingList(true);
    const { data, error } = await supabase
      .from('whatsapp_conversations')
      .select(`
        *,
        leads ( id, full_name, status, company_name, email ),
        profiles!whatsapp_conversations_assigned_to_fkey ( id, full_name ),
        branches ( id, name )
      `)
      .order('last_message_at', { ascending: false, nullsFirst: false })
      .limit(150);

    if (error) {
      console.error('Error loading conversations:', error);
    } else {
      setConversations((data as unknown as WhatsAppConversation[]) || []);
    }
    setLoadingList(false);
  }, []);

  const fetchMessages = useCallback(async (convId: string) => {
    setLoadingMsgs(true);
    const { data, error } = await supabase
      .from('whatsapp_messages')
      .select('*, profiles!whatsapp_messages_employee_id_fkey ( full_name )')
      .eq('conversation_id', convId)
      .order('created_at', { ascending: true })
      .limit(200);
    if (!error) {
      setMessages((data as unknown as WhatsAppMessage[]) || []);
    }
    setLoadingMsgs(false);
  }, []);

  useEffect(() => {
    fetchConversations();

    const loadSupportData = async () => {
      const [tplRes, empRes] = await Promise.all([
        supabase.from('whatsapp_templates').select('*').eq('status', 'approved').order('element_name'),
        role === 'admin' || role === 'manager'
          ? supabase.from('profiles').select('id, full_name').eq('is_active', true).order('full_name')
          : Promise.resolve({ data: [] }),
      ]);
      setTemplates((tplRes.data as WhatsAppTemplate[]) || []);
      setEmployees((empRes.data as { id: string; full_name: string }[]) || []);
    };
    loadSupportData();

    // Realtime subscriptions for conversations and messages
    const channel = supabase
      .channel('wa_inbox_realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'whatsapp_conversations' },
        () => {
          fetchConversations();
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'whatsapp_messages' },
        (payload) => {
          const newRow = payload.new as WhatsAppMessage | undefined;
          if (!newRow) return;
          if (newRow.conversation_id === selectedConvIdRef.current) {
            fetchMessages(newRow.conversation_id);
          }
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchConversations, fetchMessages, role]);

  useEffect(() => {
    selectedConvIdRef.current = selectedConvId;
    if (!selectedConvId) {
      setMessages([]);
      return;
    }
    fetchMessages(selectedConvId);
    setSendError(null);
    supabase.rpc('mark_whatsapp_conversation_read', { p_conversation_id: selectedConvId }).then(() => {
      setConversations((prev) =>
        prev.map((c) => (c.id === selectedConvId ? { ...c, unread_count: 0 } : c)),
      );
    });
  }, [selectedConvId, fetchMessages]);

  const selectedConvWindowExpiry = selectedConv?.service_window_expires_at;
  useEffect(() => {
    if (selectedConvId) {
      const win = getServiceWindowState(selectedConvWindowExpiry);
      setComposerMode(win.isOpen ? 'text' : 'template');
    }
  }, [selectedConvId, selectedConvWindowExpiry]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    const tpl = templates.find((t) => t.id === selectedTemplateId);
    if (!tpl || !selectedConv) {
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
            full_name: selectedConv.leads?.full_name || selectedConv.customer_name || '',
            phone: selectedConv.customer_phone,
            company_name: selectedConv.leads?.company_name || '',
            assigned_name: selectedConv.profiles?.full_name || '',
          },
          organizationName,
          '',
        ),
      );
    }
    setTemplateParams(defaults);
  }, [selectedTemplateId, templates, selectedConv, organizationName]);

  const handleSend = async () => {
    if (!selectedConv) return;
    setSending(true);
    setSendError(null);

    const res = await invokeSendWhatsAppMessage(
      composerMode === 'text'
        ? {
            conversation_id: selectedConv.id,
            lead_id: selectedConv.lead_id,
            message_type: 'text',
            text: replyText.trim(),
            idempotency_key: `inbox-txt:${selectedConv.id}:${Date.now()}`,
          }
        : {
            conversation_id: selectedConv.id,
            lead_id: selectedConv.lead_id,
            message_type: 'template',
            template_id: selectedTemplateId,
            template_params: templateParams,
            idempotency_key: `inbox-tpl:${selectedConv.id}:${selectedTemplateId}:${Date.now()}`,
          },
    );

    if (res.error) {
      setSendError(res.error);
    } else {
      setReplyText('');
      await Promise.all([fetchMessages(selectedConv.id), fetchConversations()]);
    }
    setSending(false);
  };

  const handleStatusChange = async (newStatus: WaConversationStatus) => {
    if (!selectedConv) return;
    const { error } = await supabase
      .from('whatsapp_conversations')
      .update({ status: newStatus })
      .eq('id', selectedConv.id);
    if (error) showAlert(error.message, 'Error');
    else setConversations((prev) => prev.map((c) => (c.id === selectedConv.id ? { ...c, status: newStatus } : c)));
  };

  const handleAssigneeChange = async (profileId: string) => {
    if (!selectedConv) return;
    const { error } = await supabase
      .from('whatsapp_conversations')
      .update({ assigned_to: profileId || null })
      .eq('id', selectedConv.id);
    if (error) {
      showAlert(error.message, 'Error');
      return;
    }
    if (profileId) {
      const { data: prof } = await supabase.from('profiles').select('organization_id').eq('id', profileId).single();
      if (prof?.organization_id) {
        await supabase.from('notifications').insert({
          organization_id: prof.organization_id,
          recipient_id: profileId,
          type: 'whatsapp_conversation_assigned',
          title: 'WhatsApp conversation assigned',
          body: `Conversation with ${selectedConv.leads?.full_name || selectedConv.customer_phone} was assigned to you.`,
          metadata: { conversation_id: selectedConv.id, lead_id: selectedConv.lead_id },
        });
      }
    }
    fetchConversations();
  };

  const handleCreateFollowUp = async () => {
    if (!selectedConv?.lead_id || !user || !fuTitle || !fuDate) {
      showAlert('Title, date, and a linked CRM lead are required to schedule a follow-up.', 'Validation Error');
      return;
    }
    const { error } = await supabase.from('follow_ups').insert({
      organization_id: selectedConv.organization_id,
      lead_id: selectedConv.lead_id,
      assigned_to: selectedConv.assigned_to || user.id,
      created_by: user.id,
      title: fuTitle,
      notes: fuNotes || 'Created from WhatsApp Inbox',
      due_at: new Date(fuDate).toISOString(),
    });
    if (error) showAlert(error.message, 'Error');
    else {
      showAlert('Follow-up scheduled in CRM.', 'Success');
      setIsFollowUpOpen(false);
      setFuTitle('');
      setFuDate('');
      setFuNotes('');
    }
  };

  const openLinkLeadModal = async () => {
    const { data } = await supabase
      .from('leads')
      .select('id, full_name, phone')
      .is('archived_at', null)
      .order('full_name')
      .limit(200);
    setAvailableLeads((data as { id: string; full_name: string; phone: string | null }[]) || []);
    setLinkLeadId('');
    setIsLinkOpen(true);
  };

  const handleLinkLead = async () => {
    if (!selectedConv || !linkLeadId) return;
    const { data: unmatched } = await supabase
      .from('whatsapp_unmatched_contacts')
      .select('id')
      .eq('conversation_id', selectedConv.id)
      .maybeSingle();

    if (unmatched) {
      const { error } = await supabase.rpc('link_unmatched_whatsapp_contact', {
        p_unmatched_id: (unmatched as WhatsAppUnmatchedContact).id,
        p_lead_id: linkLeadId,
      });
      if (error) {
        showAlert(error.message, 'Error');
        return;
      }
    } else {
      const { error } = await supabase
        .from('whatsapp_conversations')
        .update({ lead_id: linkLeadId, is_unmatched: false })
        .eq('id', selectedConv.id);
      if (error) {
        showAlert(error.message, 'Error');
        return;
      }
    }
    showAlert('Conversation linked to CRM lead.', 'Success');
    setIsLinkOpen(false);
    fetchConversations();
  };

  const filteredConversations = conversations.filter((c) => {
    const label = (c.leads?.full_name || c.customer_name || '').toLowerCase();
    const q = search.toLowerCase();
    const matchesSearch = !q || label.includes(q) || c.customer_phone.includes(q);
    if (!matchesSearch) return false;
    if (filterMode === 'unread') return c.unread_count > 0;
    if (filterMode === 'unmatched') return c.is_unmatched;
    if (filterMode === 'open' || filterMode === 'pending' || filterMode === 'resolved') return c.status === filterMode;
    return true;
  });

  const renderStatusTick = (status: string) => {
    if (status === 'read') return <CheckCheck size={13} color="#10b981" />;
    if (status === 'delivered') return <CheckCheck size={13} />;
    if (status === 'sent') return <Check size={13} />;
    if (status === 'failed') return <AlertCircle size={13} color="#ef4444" />;
    return <Clock size={12} />;
  };

  return (
    <div>
      <div className="wa-page-header" style={{ marginBottom: '1rem' }}>
        <div>
          <h2>WhatsApp Inbox</h2>
          <p className="wa-page-subtitle">
            Real-time conversations powered by Gupshup webhooks and Supabase Realtime.
          </p>
        </div>
      </div>

      <div className="wa-inbox-shell">
        {/* Left Panel: Conversation List */}
        <div className="wa-inbox-list-panel">
          <div className="wa-inbox-search-box">
            <div className="header-search" style={{ width: '100%', backgroundColor: 'var(--bg-app)' }}>
              <Search size={15} color="var(--text-secondary)" />
              <input
                type="text"
                placeholder="Search name or phone..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="wa-filter-chips">
              {['all', 'open', 'unread', 'pending', 'resolved', ...(role === 'admin' ? ['unmatched'] : [])].map((f) => (
                <button
                  key={f}
                  type="button"
                  className={`wa-chip ${filterMode === f ? 'active' : ''}`}
                  onClick={() => setFilterMode(f)}
                  style={{ textTransform: 'capitalize' }}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          <div className="wa-conv-list">
            {loadingList ? (
              <p style={{ padding: '1rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Loading conversations...</p>
            ) : filteredConversations.length === 0 ? (
              <p style={{ padding: '1.5rem 1rem', textAlign: 'center', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                No conversations match your filter.
              </p>
            ) : (
              filteredConversations.map((c) => (
                <div
                  key={c.id}
                  className={`wa-conv-item ${selectedConvId === c.id ? 'active' : ''}`}
                  onClick={() => setSelectedConvId(c.id)}
                >
                  <div className="flex justify-between items-center gap-2">
                    <span className="wa-conv-name">{c.leads?.full_name || c.customer_name || formatWhatsAppPhone(c.customer_phone)}</span>
                    <span style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', flexShrink: 0 }}>
                      {c.last_message_at ? new Date(c.last_message_at).toLocaleDateString([], { month: 'short', day: 'numeric' }) : ''}
                    </span>
                  </div>
                  <div className="flex justify-between items-center gap-2">
                    <span className="wa-conv-preview">{c.last_message_preview || formatWhatsAppPhone(c.customer_phone)}</span>
                    {c.unread_count > 0 && <span className="wa-unread-pill">{c.unread_count}</span>}
                  </div>
                  <div className="flex justify-between items-center" style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                    <span>{c.profiles?.full_name || 'Unassigned'}</span>
                    <div className="flex items-center gap-1">
                      {c.is_unmatched && <span className="badge badge-pending" style={{ fontSize: '0.62rem' }}>Unmatched</span>}
                      <Badge status={c.status} />
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right Panel: Conversation Detail & Composer */}
        <div className="wa-chat-panel">
          {!selectedConv ? (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '0.75rem', color: 'var(--text-secondary)' }}>
              <MessageSquare size={42} opacity={0.35} />
              <p>Select a conversation to view messages and reply.</p>
            </div>
          ) : (
            <>
              <div className="wa-chat-header">
                <div>
                  <div className="flex items-center gap-2">
                    <h4 style={{ fontSize: '1.05rem', margin: 0 }}>
                      {selectedConv.leads?.full_name || selectedConv.customer_name || 'WhatsApp Contact'}
                    </h4>
                    {selectedConv.leads?.status && (
                      <Badge status={selectedConv.leads.status} />
                    )}
                  </div>
                  <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                    {formatWhatsAppPhone(selectedConv.customer_phone)}
                    {selectedConv.branches?.name ? ` • ${selectedConv.branches.name}` : ''}
                    {` • Window: ${windowState.label}`}
                  </p>
                </div>

                <div className="flex items-center gap-2" style={{ flexWrap: 'wrap' }}>
                  <div style={{ width: '130px' }}>
                    <Select
                      value={selectedConv.status}
                      onChange={(v) => handleStatusChange(v as WaConversationStatus)}
                      options={[
                        { value: 'open', label: 'Open' },
                        { value: 'pending', label: 'Pending' },
                        { value: 'resolved', label: 'Resolved' },
                        { value: 'closed', label: 'Closed' },
                      ]}
                    />
                  </div>
                  {(role === 'admin' || role === 'manager') && (
                    <div style={{ width: '170px' }}>
                      <Select
                        value={selectedConv.assigned_to || ''}
                        onChange={(v) => handleAssigneeChange(String(v))}
                        placeholder="Assign employee..."
                        options={[
                          { value: '', label: 'Unassigned' },
                          ...employees.map((e) => ({ value: e.id, label: e.full_name })),
                        ]}
                      />
                    </div>
                  )}
                  {selectedConv.lead_id && (
                    <button
                      className="btn btn-secondary"
                      style={{ padding: '0.4rem 0.75rem', fontSize: '0.78rem' }}
                      onClick={() => {
                        setFuTitle(`Follow up with ${selectedConv.leads?.full_name || selectedConv.customer_phone}`);
                        setIsFollowUpOpen(true);
                      }}
                    >
                      <CalendarPlus size={14} /> Follow-up
                    </button>
                  )}
                  {role === 'admin' && selectedConv.is_unmatched && (
                    <button
                      className="btn btn-primary"
                      style={{ padding: '0.4rem 0.75rem', fontSize: '0.78rem' }}
                      onClick={openLinkLeadModal}
                    >
                      <Link2 size={14} /> Link Lead
                    </button>
                  )}
                </div>
              </div>

              <div className="wa-chat-messages">
                {loadingMsgs ? (
                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Loading messages...</p>
                ) : messages.length === 0 ? (
                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', textAlign: 'center', marginTop: '2rem' }}>
                    No messages in this conversation yet.
                  </p>
                ) : (
                  messages.map((m) => (
                    <div
                      key={m.id}
                      className={`wa-bubble ${
                        m.direction === 'incoming'
                          ? 'wa-bubble-in'
                          : m.status === 'failed'
                          ? 'wa-bubble-out wa-bubble-failed'
                          : 'wa-bubble-out'
                      }`}
                    >
                      {m.message_type === 'template' && (
                        <div style={{ fontSize: '0.68rem', opacity: 0.7, marginBottom: '0.2rem', fontWeight: 600 }}>
                          TEMPLATE
                        </div>
                      )}
                      <div>{m.body_text || `[${m.message_type}]`}</div>
                      {m.media_url && (
                        <a
                          href={m.media_url}
                          target="_blank"
                          rel="noreferrer"
                          style={{ fontSize: '0.75rem', textDecoration: 'underline', display: 'inline-block', marginTop: '0.25rem' }}
                        >
                          View Attachment
                        </a>
                      )}
                      {m.failure_reason && (
                        <div style={{ fontSize: '0.72rem', marginTop: '0.25rem', color: '#dc2626' }}>
                          Failed: {m.failure_reason}
                        </div>
                      )}
                      <div className="wa-bubble-meta">
                        {m.direction === 'outgoing' && m.profiles?.full_name && <span>{m.profiles.full_name} ·</span>}
                        <span>{new Date(m.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                        {m.direction === 'outgoing' && renderStatusTick(m.status)}
                      </div>
                    </div>
                  ))
                )}
                <div ref={messagesEndRef} />
              </div>

              <div className="wa-composer">
                <div className="flex justify-between items-center" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className={`wa-chip ${composerMode === 'text' ? 'active' : ''}`}
                      onClick={() => setComposerMode('text')}
                      disabled={!windowState.isOpen}
                      style={{ opacity: windowState.isOpen ? 1 : 0.5, cursor: windowState.isOpen ? 'pointer' : 'not-allowed' }}
                    >
                      Free-form Reply
                    </button>
                    <button
                      type="button"
                      className={`wa-chip ${composerMode === 'template' ? 'active' : ''}`}
                      onClick={() => setComposerMode('template')}
                    >
                      Template Message
                    </button>
                  </div>
                  <span style={{ fontSize: '0.75rem', color: windowState.isOpen ? '#047857' : '#b45309', fontWeight: 500 }}>
                    {windowState.label}
                  </span>
                </div>

                {sendError && <div className="wa-banner wa-banner-error">{sendError}</div>}

                {composerMode === 'text' ? (
                  <div className="flex gap-2">
                    <input
                      className="wa-input"
                      type="text"
                      placeholder={windowState.isOpen ? 'Type a reply...' : '24h window closed — switch to Template Message'}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey && windowState.isOpen && replyText.trim()) {
                          e.preventDefault();
                          handleSend();
                        }
                      }}
                      disabled={!windowState.isOpen || sending}
                    />
                    <button
                      className="btn btn-primary"
                      onClick={handleSend}
                      disabled={!windowState.isOpen || !replyText.trim() || sending}
                    >
                      <Send size={15} /> {sending ? 'Sending...' : 'Send'}
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    {templates.length === 0 ? (
                      <div className="wa-banner wa-banner-info">
                        No approved WhatsApp templates available yet. Sync approved templates from Message Templates.
                      </div>
                    ) : (
                      <>
                        <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                          <div style={{ flex: 1, minWidth: '220px' }}>
                            <Select
                              value={selectedTemplateId}
                              onChange={(v) => setSelectedTemplateId(String(v))}
                              placeholder="Choose approved template..."
                              options={templates.map((t) => ({
                                value: t.id,
                                label: `${t.element_name} (${t.language_code} · ${t.category})`,
                              }))}
                            />
                          </div>
                          <button
                            className="btn btn-primary"
                            onClick={handleSend}
                            disabled={!selectedTemplateId || sending}
                          >
                            <Send size={15} /> {sending ? 'Sending...' : 'Send Template'}
                          </button>
                        </div>
                        {selectedTemplate && selectedTemplate.variables_count > 0 && (
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.4rem' }}>
                            {Array.from({ length: selectedTemplate.variables_count }).map((_, i) => (
                              <input
                                key={i}
                                className="wa-input"
                                placeholder={`{{${i + 1}}}`}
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
                          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>
                            Preview: {renderTemplateBody(selectedTemplate.body_text, templateParams)}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Create CRM Follow-up Modal */}
      <Modal isOpen={isFollowUpOpen} onClose={() => setIsFollowUpOpen(false)} title="Schedule CRM Follow-up">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <label className="wa-label">Title *</label>
            <input className="wa-input" value={fuTitle} onChange={(e) => setFuTitle(e.target.value)} />
          </div>
          <div>
            <label className="wa-label">Due Date *</label>
            <DatePicker value={fuDate} onChange={setFuDate} placeholder="Select date & time" />
          </div>
          <div>
            <label className="wa-label">Notes</label>
            <textarea className="wa-textarea" rows={3} value={fuNotes} onChange={(e) => setFuNotes(e.target.value)} />
          </div>
          <div className="flex justify-between">
            <button className="btn btn-secondary" onClick={() => setIsFollowUpOpen(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={handleCreateFollowUp}>Schedule</button>
          </div>
        </div>
      </Modal>

      {/* Link Unmatched Contact Modal */}
      <Modal isOpen={isLinkOpen} onClose={() => setIsLinkOpen(false)} title="Link Conversation to Existing Lead">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
            Associate {formatWhatsAppPhone(selectedConv?.customer_phone)} with an existing CRM lead without creating duplicates.
          </p>
          <Select
            value={linkLeadId}
            onChange={(v) => setLinkLeadId(String(v))}
            placeholder="Select CRM lead..."
            options={availableLeads.map((l) => ({
              value: l.id,
              label: `${l.full_name}${l.phone ? ` (${l.phone})` : ''}`,
            }))}
          />
          <div className="flex justify-between">
            <button className="btn btn-secondary" onClick={() => setIsLinkOpen(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={handleLinkLead} disabled={!linkLeadId}>
              Link Lead
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
