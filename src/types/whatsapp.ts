export type WaConversationStatus = 'open' | 'pending' | 'resolved' | 'closed';
export type WaMessageDirection = 'incoming' | 'outgoing';
export type WaMessageType =
  | 'text'
  | 'template'
  | 'image'
  | 'video'
  | 'document'
  | 'audio'
  | 'location'
  | 'interactive'
  | 'unknown';
export type WaMessageStatus = 'queued' | 'sent' | 'delivered' | 'read' | 'failed' | 'received';
export type WaTemplateStatus = 'pending' | 'approved' | 'rejected' | 'paused' | 'disabled' | 'deleted';
export type WaTemplateCategory = 'marketing' | 'utility' | 'authentication';
export type WaCampaignStatus =
  | 'draft'
  | 'scheduled'
  | 'queued'
  | 'processing'
  | 'paused'
  | 'completed'
  | 'cancelled'
  | 'failed';

export type WaRecipientStatus =
  | 'pending'
  | 'queued'
  | 'sent'
  | 'delivered'
  | 'read'
  | 'failed'
  | 'skipped_invalid'
  | 'skipped_suppressed'
  | 'skipped_restricted'
  | 'skipped_quota'
  | 'skipped_duplicate';

export interface WhatsAppAccount {
  id: string;
  organization_id: string;
  provider: string;
  display_name: string;
  app_name: string | null;
  app_id: string | null;
  source_phone: string | null;
  default_country_code: string;
  unmatched_contact_mode: 'queue' | 'ignore';
  daily_unique_recipient_limit: number | null;
  rate_limit_per_minute: number;
  last_template_sync_at: string | null;
  last_webhook_received_at: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface WhatsAppTemplate {
  id: string;
  organization_id: string;
  account_id: string;
  gupshup_template_id: string;
  element_name: string;
  display_name: string | null;
  language_code: string;
  category: WaTemplateCategory;
  status: WaTemplateStatus;
  template_type: string;
  header_type: string | null;
  header_text: string | null;
  body_text: string;
  footer_text: string | null;
  buttons: unknown[];
  variables_count: number;
  default_mappings: Record<string, string>;
  quality_score: string | null;
  rejection_reason: string | null;
  raw_metadata: Record<string, unknown>;
  last_synced_at: string;
}

export interface WhatsAppConversation {
  id: string;
  organization_id: string;
  account_id: string;
  branch_id: string | null;
  lead_id: string | null;
  assigned_to: string | null;
  customer_phone: string;
  customer_name: string | null;
  status: WaConversationStatus;
  initiation_type: 'customer' | 'business_template';
  last_message_preview: string | null;
  last_message_direction: WaMessageDirection | null;
  last_message_at: string | null;
  last_customer_message_at: string | null;
  service_window_expires_at: string | null;
  unread_count: number;
  is_unmatched: boolean;
  ai_summary?: string | null;
  ai_intent?: string | null;
  ai_suggested_reply?: string | null;
  ai_suggested_status?: string | null;
  leads?: { id: string; full_name: string; status: string; company_name: string | null; email: string | null } | null;
  profiles?: { id: string; full_name: string } | null;
  branches?: { id: string; name: string } | null;
}

export interface WhatsAppMessage {
  id: string;
  organization_id: string;
  account_id: string;
  branch_id: string | null;
  conversation_id: string;
  lead_id: string | null;
  employee_id: string | null;
  template_id: string | null;
  campaign_id: string | null;
  provider_message_id: string | null;
  wamid: string | null;
  direction: WaMessageDirection;
  message_type: WaMessageType;
  status: WaMessageStatus;
  customer_phone: string;
  body_text: string | null;
  media_url: string | null;
  media_mime_type: string | null;
  media_filename: string | null;
  template_params: string[] | null;
  is_window_message: boolean;
  failure_code: string | null;
  failure_reason: string | null;
  sent_at: string | null;
  delivered_at: string | null;
  read_at: string | null;
  failed_at: string | null;
  created_at: string;
  profiles?: { full_name: string } | null;
}

export interface WhatsAppCampaign {
  id: string;
  organization_id: string;
  account_id: string;
  branch_id: string | null;
  created_by: string | null;
  template_id: string | null;
  name: string;
  description: string | null;
  status: WaCampaignStatus;
  variable_mappings: Record<string, string>;
  filter_snapshot: Record<string, unknown>;
  media_url: string | null;
  scheduled_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  total_selected: number;
  valid_count: number;
  invalid_count: number;
  suppressed_count: number;
  restricted_count: number;
  sent_count: number;
  delivered_count: number;
  read_count: number;
  failed_count: number;
  reply_count: number;
  last_error: string | null;
  created_at: string;
  whatsapp_templates?: { element_name: string; language_code: string; category: WaTemplateCategory; status: WaTemplateStatus } | null;
  profiles?: { full_name: string } | null;
}

export interface WhatsAppCampaignRecipient {
  id: string;
  campaign_id: string;
  lead_id: string | null;
  customer_phone: string;
  customer_name: string | null;
  resolved_params: string[];
  status: WaRecipientStatus;
  attempt_count: number;
  error_message: string | null;
  sent_at: string | null;
  delivered_at: string | null;
  read_at: string | null;
  replied_at: string | null;
}

export interface WhatsAppUsageToday {
  org_unique_recipients_today: number;
  account_daily_limit: number | null;
  account_remaining: number | null;
  employee_unique_leads_today: number;
  employee_messages_today: number;
  employee_daily_limit: number | null;
  employee_remaining: number | null;
  can_send_individual: boolean;
  can_send_campaigns: boolean;
}

export interface WhatsAppDashboardData {
  role: 'admin' | 'manager' | 'lead_executive';
  sent_today: number;
  incoming_today: number;
  delivered: number;
  read: number;
  failed: number;
  unique_leads_contacted_today: number;
  active_conversations: number;
  pending_replies: number;
  unread_conversations: number;
  unmatched_pending: number;
  account_usage: WhatsAppUsageToday;
  employee_activity: {
    profile_id: string;
    full_name: string;
    role: string;
    messages_today: number;
    unique_leads_today: number;
    delivered_today: number;
    failed_today: number;
    daily_unique_lead_limit: number | null;
  }[];
  daily_trend: {
    day: string;
    outgoing: number;
    incoming: number;
    unique_leads: number;
  }[];
  recent_conversations: {
    id: string;
    customer_phone: string;
    display_name: string;
    last_message_preview: string | null;
    last_message_direction: WaMessageDirection | null;
    last_message_at: string | null;
    status: WaConversationStatus;
    unread_count: number;
    assigned_name: string | null;
    service_window_expires_at: string | null;
  }[];
}

export interface WhatsAppReportData {
  period: { from: string; to: string };
  role: 'admin' | 'manager' | 'lead_executive';
  summary: {
    total_outgoing: number;
    total_incoming: number;
    unique_leads_contacted: number;
    unique_leads_replied: number;
    delivered: number;
    read: number;
    failed: number;
    sent_only: number;
    delivery_rate: number;
    read_rate: number;
    failure_rate: number;
    reply_rate: number;
    template_initiated: number;
    customer_initiated: number;
    follow_ups_from_conversations: number;
  };
  daily_series: {
    day: string;
    outgoing: number;
    incoming: number;
    unique_leads: number;
    failed: number;
  }[];
  by_employee: {
    profile_id: string;
    full_name: string;
    branch_name: string | null;
    total_outgoing: number;
    unique_leads: number;
    delivered: number;
    read_cnt: number;
    failed: number;
    replied_conversations: number;
    delivery_rate: number;
  }[];
  by_branch: {
    branch_id: string;
    branch_name: string;
    total_outgoing: number;
    total_incoming: number;
    unique_leads: number;
    delivered: number;
    failed: number;
  }[];
  campaigns: {
    id: string;
    name: string;
    status: WaCampaignStatus;
    total_selected: number;
    sent_count: number;
    delivered_count: number;
    read_count: number;
    failed_count: number;
    reply_count: number;
    created_at: string;
  }[];
  account_usage: WhatsAppUsageToday;
}

export interface WhatsAppEmployeeQuotaRow {
  id?: string;
  profile_id: string;
  daily_unique_lead_limit: number | null;
  can_send_individual: boolean;
  can_send_campaigns: boolean;
  notes: string | null;
  full_name: string;
  email: string;
  role: string;
  branch_name: string | null;
  unique_leads_today: number;
  messages_today: number;
}

export interface WhatsAppSuppressionEntry {
  id: string;
  organization_id: string;
  phone: string;
  reason: string | null;
  source: 'inbound_keyword' | 'manual_admin' | 'provider_opt_out';
  is_active: boolean;
  created_at: string;
}

export interface WhatsAppUnmatchedContact {
  id: string;
  conversation_id: string | null;
  phone: string;
  sender_name: string | null;
  first_message_preview: string | null;
  status: 'pending' | 'linked' | 'ignored';
  created_at: string;
}
