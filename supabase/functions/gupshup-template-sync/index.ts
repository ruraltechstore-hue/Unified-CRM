// Supabase Edge Function: gupshup-template-sync
// Syncs WhatsApp message templates from Gupshup into whatsapp_templates.
// Endpoint: GET https://api.gupshup.io/wa/app/{app_id}/template
// Admin-only; never exposes GUPSHUP_API_KEY to the frontend.

import {
  corsHeaders,
  createServiceClient,
  extractTemplateVariablesCount,
  fetchGupshupTemplates,
  getAuthenticatedContext,
  jsonResponse,
  mapTemplateCategory,
  mapTemplateStatus,
} from '../_shared/gupshup.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  try {
    const service = createServiceClient();
    const { ctx, error: authErr } = await getAuthenticatedContext(req, service);
    if (authErr || !ctx) return authErr!;

    if (ctx.role !== 'admin') {
      return jsonResponse({ error: 'Only administrators can sync WhatsApp templates.' }, 403);
    }

    const { data: account } = await service
      .from('whatsapp_accounts')
      .select('*')
      .eq('organization_id', ctx.organizationId)
      .eq('is_active', true)
      .maybeSingle();

    if (!account) {
      return jsonResponse({ error: 'Configure your WhatsApp Business account first in WhatsApp Settings.' }, 400);
    }

    const apiKey = Deno.env.get('GUPSHUP_API_KEY')?.trim();
    const appId = (account.app_id || Deno.env.get('GUPSHUP_APP_ID') || '').trim();

    if (!apiKey || !appId) {
      const missing: string[] = [];
      if (!apiKey) missing.push('GUPSHUP_API_KEY');
      if (!appId) missing.push('GUPSHUP_APP_ID (or App ID in WhatsApp Settings)');
      return jsonResponse({ error: `Missing Gupshup configuration: ${missing.join(', ')}` }, 503);
    }

    const allTemplates = [];
    let pageNo = 0;
    const pageSize = 100;

    while (pageNo < 10) {
      const res = await fetchGupshupTemplates(apiKey, appId, pageNo, pageSize);
      if (!res.ok) {
        return jsonResponse(
          { error: res.errorMessage || `Failed to fetch templates from Gupshup (HTTP ${res.statusCode}).` },
          502,
        );
      }
      allTemplates.push(...res.templates);
      if (res.templates.length < pageSize) break;
      pageNo += 1;
    }

    const now = new Date().toISOString();
    let syncedCount = 0;

    for (const tpl of allTemplates) {
      if (!tpl.id || !tpl.elementName) continue;

      const rawData = String(tpl.data || '');
      let containerMeta: Record<string, unknown> = {};
      if (typeof tpl.containerMeta === 'string') {
        try {
          containerMeta = JSON.parse(tpl.containerMeta);
        } catch {
          containerMeta = {};
        }
      }

      const bodyText = String(containerMeta.data || rawData || '');
      const headerText = containerMeta.header ? String(containerMeta.header) : null;
      const footerText = containerMeta.footer ? String(containerMeta.footer) : null;
      const buttons = Array.isArray(containerMeta.buttons) ? containerMeta.buttons : [];
      const templateType = String(tpl.templateType || 'TEXT').toUpperCase();
      const headerType = ['IMAGE', 'VIDEO', 'DOCUMENT', 'LOCATION'].includes(templateType) ? templateType : headerText ? 'TEXT' : null;
      const variablesCount = extractTemplateVariablesCount(bodyText);

      const { error: upsertErr } = await service.from('whatsapp_templates').upsert(
        {
          organization_id: ctx.organizationId,
          account_id: account.id,
          gupshup_template_id: String(tpl.id),
          element_name: String(tpl.elementName),
          display_name: String(tpl.elementName).replace(/_/g, ' '),
          language_code: String(tpl.languageCode || 'en'),
          category: mapTemplateCategory(tpl.category),
          status: mapTemplateStatus(tpl.status),
          template_type: templateType,
          header_type: headerType,
          header_text: headerText,
          body_text: bodyText,
          footer_text: footerText,
          buttons,
          variables_count: variablesCount,
          quality_score: tpl.quality ? String(tpl.quality) : null,
          rejection_reason: tpl.reason ? String(tpl.reason) : null,
          raw_metadata: tpl,
          last_synced_at: now,
        },
        { onConflict: 'account_id,gupshup_template_id' },
      );

      if (!upsertErr) syncedCount += 1;
    }

    await service
      .from('whatsapp_accounts')
      .update({ last_template_sync_at: now })
      .eq('id', account.id);

    return jsonResponse({ synced: syncedCount, total_received: allTemplates.length, synced_at: now }, 200);
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : 'Unexpected server error.' }, 500);
  }
});
