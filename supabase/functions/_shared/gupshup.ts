// Shared Gupshup WhatsApp Business API utilities for Supabase Edge Functions.
// Uses ONLY documented Gupshup API endpoints and server-side secrets.
// Docs:
//   - Session message:  POST https://api.gupshup.io/wa/api/v1/msg
//   - Template message: POST https://api.gupshup.io/wa/api/v1/template/msg
//   - List templates:   GET  https://api.gupshup.io/wa/app/{app_id}/template

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-webhook-secret, x-worker-secret',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

export function createServiceClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) {
    throw new Error('Missing server Supabase configuration (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).');
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export interface AuthUserContext {
  userId: string;
  organizationId: string;
  role: 'admin' | 'manager' | 'lead_executive';
  branchId: string | null;
  fullName: string;
  isActive: boolean;
}

export async function getAuthenticatedContext(
  req: Request,
  serviceClient: SupabaseClient,
): Promise<{ ctx?: AuthUserContext; error?: Response }> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return { error: jsonResponse({ error: 'Missing Authorization header.' }, 401) };
  }

  const token = authHeader.replace('Bearer ', '').trim();
  const { data: userData, error: userErr } = await serviceClient.auth.getUser(token);
  if (userErr || !userData?.user) {
    return { error: jsonResponse({ error: 'Invalid or expired authentication token.' }, 401) };
  }

  const { data: profile, error: profErr } = await serviceClient
    .from('profiles')
    .select('id, organization_id, role, branch_id, full_name, is_active')
    .eq('id', userData.user.id)
    .single();

  if (profErr || !profile || !profile.is_active) {
    return { error: jsonResponse({ error: 'Active CRM profile not found.' }, 403) };
  }

  return {
    ctx: {
      userId: profile.id,
      organizationId: profile.organization_id,
      role: profile.role,
      branchId: profile.branch_id,
      fullName: profile.full_name,
      isActive: profile.is_active,
    },
  };
}

export function normalizePhone(raw: string | null | undefined, defaultCountryCode = '91'): string | null {
  if (!raw) return null;
  let digits = raw.replace(/[^0-9]/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10 && defaultCountryCode) digits = `${defaultCountryCode}${digits}`;
  if (digits.length < 8 || digits.length > 15) return null;
  return digits;
}

export function extractTemplateVariablesCount(bodyText: string): number {
  const matches = bodyText.match(/\{\{\s*(\d+)\s*\}\}/g);
  if (!matches) return 0;
  const nums = matches.map((m) => parseInt(m.replace(/[^\d]/g, ''), 10)).filter((n) => !Number.isNaN(n));
  return nums.length > 0 ? Math.max(...nums) : 0;
}

export function renderTemplatePreview(bodyText: string, params: string[]): string {
  return bodyText.replace(/\{\{\s*(\d+)\s*\}\}/g, (_match, idxStr) => {
    const idx = parseInt(idxStr, 10) - 1;
    return idx >= 0 && idx < params.length ? params[idx] : `{{${idxStr}}}`;
  });
}

const OPT_OUT_EXACT_KEYWORDS = new Set([
  'stop',
  'unsubscribe',
  'optout',
  'opt out',
  'opt-out',
  'cancel',
  'remove',
  'stop all',
  'stop promotions',
  'stop marketing',
  'do not message',
  'dnd',
]);

export function isOptOutMessage(text: string | null | undefined): boolean {
  if (!text) return false;
  const normalized = text.trim().toLowerCase().replace(/[.!,?]+$/g, '').replace(/\s+/g, ' ');
  return OPT_OUT_EXACT_KEYWORDS.has(normalized);
}

export interface GupshupConfig {
  apiKey: string;
  sourcePhone: string;
  appName?: string;
  appId?: string;
}

export function getGupshupServerConfig(account?: {
  source_phone?: string | null;
  app_name?: string | null;
  app_id?: string | null;
}): { config?: GupshupConfig; missing: string[] } {
  const apiKey = Deno.env.get('GUPSHUP_API_KEY')?.trim() || '';
  const sourcePhone = normalizePhone(account?.source_phone || Deno.env.get('GUPSHUP_SOURCE_PHONE')?.trim() || '', '') || '';
  const appName = account?.app_name || Deno.env.get('GUPSHUP_APP_NAME')?.trim() || undefined;
  const appId = account?.app_id || Deno.env.get('GUPSHUP_APP_ID')?.trim() || undefined;

  const missing: string[] = [];
  if (!apiKey) missing.push('GUPSHUP_API_KEY');
  if (!sourcePhone) missing.push('GUPSHUP_SOURCE_PHONE (or source_phone in WhatsApp Settings)');

  if (missing.length > 0) {
    return { missing };
  }

  return {
    config: { apiKey, sourcePhone, appName, appId },
    missing: [],
  };
}

export interface GupshupSendResult {
  ok: boolean;
  statusCode: number;
  messageId?: string;
  errorCode?: string;
  errorMessage?: string;
  raw?: unknown;
}

export async function sendGupshupSessionText(
  config: GupshupConfig,
  destinationPhone: string,
  text: string,
): Promise<GupshupSendResult> {
  const params = new URLSearchParams();
  params.set('channel', 'whatsapp');
  params.set('source', config.sourcePhone);
  params.set('destination', destinationPhone);
  if (config.appName) params.set('src.name', config.appName);
  params.set('message', JSON.stringify({ type: 'text', text }));

  try {
    const res = await fetch('https://api.gupshup.io/wa/api/v1/msg', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        apikey: config.apiKey,
      },
      body: params.toString(),
    });

    const rawText = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = { raw: rawText };
    }

    if (res.ok && (parsed.status === 'submitted' || typeof parsed.messageId === 'string')) {
      return {
        ok: true,
        statusCode: res.status,
        messageId: String(parsed.messageId || ''),
        raw: parsed,
      };
    }

    return {
      ok: false,
      statusCode: res.status,
      errorCode: parsed.code ? String(parsed.code) : String(res.status),
      errorMessage: String(parsed.message || parsed.reason || parsed.error || rawText || 'Gupshup rejected session message'),
      raw: parsed,
    };
  } catch (err) {
    return {
      ok: false,
      statusCode: 0,
      errorMessage: err instanceof Error ? err.message : 'Network error calling Gupshup API',
    };
  }
}

export async function sendGupshupTemplateMessage(
  config: GupshupConfig,
  destinationPhone: string,
  templateId: string,
  templateParams: string[],
  media?: { type: 'image' | 'video' | 'document'; link: string },
): Promise<GupshupSendResult> {
  const params = new URLSearchParams();
  params.set('source', config.sourcePhone);
  params.set('destination', destinationPhone);
  if (config.appName) params.set('src.name', config.appName);
  params.set('template', JSON.stringify({ id: templateId, params: templateParams }));

  if (media && media.link) {
    const mediaPayload =
      media.type === 'image'
        ? { type: 'image', image: { link: media.link } }
        : media.type === 'video'
        ? { type: 'video', video: { link: media.link } }
        : { type: 'document', document: { link: media.link } };
    params.set('message', JSON.stringify(mediaPayload));
  }

  try {
    const res = await fetch('https://api.gupshup.io/wa/api/v1/template/msg', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        apikey: config.apiKey,
      },
      body: params.toString(),
    });

    const rawText = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = { raw: rawText };
    }

    if (res.ok && (parsed.status === 'submitted' || typeof parsed.messageId === 'string')) {
      return {
        ok: true,
        statusCode: res.status,
        messageId: String(parsed.messageId || ''),
        raw: parsed,
      };
    }

    return {
      ok: false,
      statusCode: res.status,
      errorCode: parsed.code ? String(parsed.code) : String(res.status),
      errorMessage: String(parsed.message || parsed.reason || parsed.error || rawText || 'Gupshup rejected template message'),
      raw: parsed,
    };
  } catch (err) {
    return {
      ok: false,
      statusCode: 0,
      errorMessage: err instanceof Error ? err.message : 'Network error calling Gupshup API',
    };
  }
}

export interface GupshupTemplateRecord {
  id: string;
  elementName: string;
  category?: string;
  status?: string;
  languageCode?: string;
  data?: string;
  templateType?: string;
  containerMeta?: string;
  meta?: string;
  quality?: string;
  reason?: string;
  [key: string]: unknown;
}

export async function fetchGupshupTemplates(
  apiKey: string,
  appId: string,
  pageNo = 0,
  pageSize = 100,
): Promise<{ ok: boolean; templates: GupshupTemplateRecord[]; statusCode: number; errorMessage?: string }> {
  const url = `https://api.gupshup.io/wa/app/${encodeURIComponent(appId)}/template?pageNo=${pageNo}&pageSize=${pageSize}`;
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        accept: 'application/json',
        apikey: apiKey,
      },
    });
    const rawText = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = {};
    }

    if (!res.ok) {
      return {
        ok: false,
        templates: [],
        statusCode: res.status,
        errorMessage: String(parsed.message || parsed.error || rawText || `Gupshup returned HTTP ${res.status}`),
      };
    }

    const templates = Array.isArray(parsed.templates) ? (parsed.templates as GupshupTemplateRecord[]) : [];
    return { ok: true, templates, statusCode: res.status };
  } catch (err) {
    return {
      ok: false,
      templates: [],
      statusCode: 0,
      errorMessage: err instanceof Error ? err.message : 'Network error fetching templates from Gupshup',
    };
  }
}

export function mapTemplateStatus(rawStatus: string | undefined): string {
  const s = (rawStatus || '').toUpperCase();
  switch (s) {
    case 'APPROVED':
      return 'approved';
    case 'REJECTED':
      return 'rejected';
    case 'PAUSED':
      return 'paused';
    case 'DISABLED':
      return 'disabled';
    case 'DELETED':
      return 'deleted';
    default:
      return 'pending';
  }
}

export function mapTemplateCategory(rawCategory: string | undefined): string {
  const c = (rawCategory || '').toUpperCase();
  if (c === 'MARKETING') return 'marketing';
  if (c === 'AUTHENTICATION') return 'authentication';
  return 'utility';
}

export function isManagerOfBranch(
  serviceClient: SupabaseClient,
  managerId: string,
  branchId: string | null,
  orgId: string,
): Promise<boolean> {
  if (!branchId) return Promise.resolve(false);
  return serviceClient
    .from('branches')
    .select('id', { count: 'exact', head: true })
    .eq('id', branchId)
    .eq('organization_id', orgId)
    .eq('manager_id', managerId)
    .then(({ count }) => (count ?? 0) > 0);
}
