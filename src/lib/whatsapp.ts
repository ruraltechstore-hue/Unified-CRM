import { supabase } from './supabase';

export function normalizeWhatsAppPhone(raw: string | null | undefined, defaultCountryCode = '91'): string | null {
  if (!raw) return null;
  let digits = raw.replace(/[^0-9]/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10 && defaultCountryCode) digits = `${defaultCountryCode}${digits}`;
  if (digits.length < 8 || digits.length > 15) return null;
  return digits;
}

export function formatWhatsAppPhone(phone: string | null | undefined): string {
  if (!phone) return '—';
  const digits = phone.replace(/[^0-9]/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return `+${digits}`;
}

export function getServiceWindowState(expiresAt: string | null | undefined): {
  isOpen: boolean;
  label: string;
  remainingMs: number;
} {
  if (!expiresAt) {
    return { isOpen: false, label: 'No inbound reply yet — template required', remainingMs: 0 };
  }
  const diff = new Date(expiresAt).getTime() - Date.now();
  if (diff <= 0) {
    return { isOpen: false, label: '24h window expired — template required', remainingMs: 0 };
  }
  const hours = Math.floor(diff / (1000 * 60 * 60));
  const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  return {
    isOpen: true,
    label: `Window open (${hours}h ${mins}m left)`,
    remainingMs: diff,
  };
}

export function renderTemplateBody(bodyText: string, params: string[]): string {
  return bodyText.replace(/\{\{\s*(\d+)\s*\}\}/g, (_match, idxStr) => {
    const idx = parseInt(idxStr, 10) - 1;
    return idx >= 0 && idx < params.length && params[idx] !== '' ? params[idx] : `{{${idxStr}}}`;
  });
}

export const VARIABLE_SOURCE_OPTIONS = [
  { value: 'full_name', label: 'Lead Full Name' },
  { value: 'phone', label: 'Lead Phone Number' },
  { value: 'company_name', label: 'Company Name' },
  { value: 'location', label: 'Location' },
  { value: 'assigned_name', label: 'Assigned Employee Name' },
  { value: 'organization_name', label: 'Business / Organization Name' },
  { value: 'custom', label: 'Custom Static Value' },
];

export interface TemplateVariableSourceLead {
  full_name?: string | null;
  phone?: string | null;
  company_name?: string | null;
  location?: string | null;
  assigned_name?: string | null;
}

export function resolveTemplateVariable(
  sourceKey: string,
  lead: TemplateVariableSourceLead,
  organizationName: string | null,
  customValue = '',
): string {
  switch (sourceKey) {
    case 'full_name':
      return lead.full_name || 'Customer';
    case 'phone':
      return lead.phone || '';
    case 'company_name':
      return lead.company_name || 'your business';
    case 'location':
      return lead.location || '';
    case 'assigned_name':
      return lead.assigned_name || 'our team';
    case 'organization_name':
      return organizationName || 'E-tailed India';
    case 'custom':
      return customValue;
    default:
      return customValue;
  }
}

export async function invokeSendWhatsAppMessage(payload: {
  lead_id?: string | null;
  conversation_id?: string | null;
  message_type: 'text' | 'template';
  text?: string;
  template_id?: string;
  template_params?: string[];
  media_url?: string | null;
  idempotency_key?: string;
}): Promise<{ data?: unknown; error?: string; code?: string }> {
  const { data, error } = await supabase.functions.invoke('gupshup-send-message', {
    body: payload,
  });

  if (error) {
    // Extract detailed error message from Edge Function JSON response when available
    let msg = error.message;
    let code: string | undefined;
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === 'function') {
        const parsed = await ctx.json();
        if (parsed?.error) msg = parsed.error;
        if (parsed?.code) code = parsed.code;
      }
    } catch {
      // Keep original message
    }
    return { error: msg, code };
  }

  if (data?.error) {
    return { error: String(data.error), code: data.code ? String(data.code) : undefined };
  }

  return { data };
}

export async function invokeSyncGupshupTemplates(): Promise<{
  synced?: number;
  total_received?: number;
  error?: string;
}> {
  const { data, error } = await supabase.functions.invoke('gupshup-template-sync', {
    body: {},
  });
  if (error) {
    let msg = error.message;
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === 'function') {
        const parsed = await ctx.json();
        if (parsed?.error) msg = parsed.error;
      }
    } catch {
      // Ignore parse failure
    }
    return { error: msg };
  }
  if (data?.error) return { error: String(data.error) };
  return data || {};
}

export async function invokeCampaignWorker(campaignId: string, batchSize = 20): Promise<{
  data?: { processed: number; results: Array<{ campaign_id: string; sent?: number; failed?: number; skipped?: number; remaining?: number; status?: string; error?: string }> };
  error?: string;
}> {
  const { data, error } = await supabase.functions.invoke('gupshup-campaign-worker', {
    body: { action: 'process_campaign', campaign_id: campaignId, batch_size: batchSize },
  });
  if (error) {
    let msg = error.message;
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === 'function') {
        const parsed = await ctx.json();
        if (parsed?.error) msg = parsed.error;
      }
    } catch {
      // Ignore
    }
    return { error: msg };
  }
  if (data?.error) return { error: String(data.error) };
  return { data };
}

export function getWebhookCallbackUrl(): string {
  const baseUrl = import.meta.env.VITE_SUPABASE_URL || '';
  if (!baseUrl) return '';
  return `${baseUrl.replace(/\/$/, '')}/functions/v1/gupshup-webhook`;
}
