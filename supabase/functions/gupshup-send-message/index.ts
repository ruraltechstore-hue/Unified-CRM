// Supabase Edge Function: gupshup-send-message
// Sends an individual WhatsApp text (within 24h customer service window)
// or approved template message through Gupshup.
// Completely independent of CRM lead status; never mutates leads.status.

import {
  corsHeaders,
  createServiceClient,
  getAuthenticatedContext,
  getGupshupServerConfig,
  isManagerOfBranch,
  jsonResponse,
  normalizePhone,
  renderTemplatePreview,
  sendGupshupSessionText,
  sendGupshupTemplateMessage,
} from '../_shared/gupshup.ts';

interface SendMessageBody {
  lead_id?: string | null;
  conversation_id?: string | null;
  message_type: 'text' | 'template';
  text?: string;
  template_id?: string;
  template_params?: string[];
  media_url?: string | null;
  idempotency_key?: string | null;
}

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

    const body = (await req.json()) as SendMessageBody;
    if (!body.message_type || !['text', 'template'].includes(body.message_type)) {
      return jsonResponse({ error: 'message_type must be "text" or "template".' }, 400);
    }

    // 1. Check employee individual messaging permission
    const { data: quota } = await service
      .from('whatsapp_employee_quotas')
      .select('daily_unique_lead_limit, can_send_individual')
      .eq('organization_id', ctx.organizationId)
      .eq('profile_id', ctx.userId)
      .maybeSingle();

    if (quota && quota.can_send_individual === false) {
      return jsonResponse({ error: 'Individual WhatsApp messaging is disabled for your account by an administrator.' }, 403);
    }

    // 2. Load active WhatsApp account for org
    const { data: account, error: accErr } = await service
      .from('whatsapp_accounts')
      .select('*')
      .eq('organization_id', ctx.organizationId)
      .eq('is_active', true)
      .maybeSingle();

    if (accErr || !account) {
      return jsonResponse(
        { error: 'WhatsApp Business account is not configured. Ask an admin to complete WhatsApp Settings.' },
        400,
      );
    }

    const { config, missing } = getGupshupServerConfig(account);
    if (!config) {
      return jsonResponse(
        { error: `Gupshup server configuration is incomplete. Missing: ${missing.join(', ')}` },
        503,
      );
    }

    // 3. Idempotency check
    if (body.idempotency_key) {
      const { data: existingMsg } = await service
        .from('whatsapp_messages')
        .select('*')
        .eq('organization_id', ctx.organizationId)
        .eq('idempotency_key', body.idempotency_key)
        .maybeSingle();
      if (existingMsg) {
        return jsonResponse({ message: existingMsg, duplicate: true }, 200);
      }
    }

    // 4. Resolve conversation & lead with strict role/branch/assignment authorization
    let conversation: Record<string, unknown> | null = null;
    let lead: Record<string, unknown> | null = null;

    if (body.conversation_id) {
      const { data: conv } = await service
        .from('whatsapp_conversations')
        .select('*')
        .eq('id', body.conversation_id)
        .eq('organization_id', ctx.organizationId)
        .maybeSingle();
      if (!conv) return jsonResponse({ error: 'Conversation not found.' }, 404);
      conversation = conv;
    }

    const resolvedLeadId = (body.lead_id ?? (conversation?.lead_id as string | null)) || null;
    if (resolvedLeadId) {
      const { data: leadRow } = await service
        .from('leads')
        .select('id, organization_id, branch_id, full_name, phone, email, company_name')
        .eq('id', resolvedLeadId)
        .eq('organization_id', ctx.organizationId)
        .maybeSingle();
      if (!leadRow) return jsonResponse({ error: 'Lead not found.' }, 404);
      lead = leadRow;
    }

    // Authorize caller against resolved lead / conversation
    const targetBranchId = ((conversation?.branch_id ?? lead?.branch_id) as string | null) || null;
    if (ctx.role === 'manager') {
      const allowed = await isManagerOfBranch(service, ctx.userId, targetBranchId, ctx.organizationId);
      if (!allowed) {
        return jsonResponse({ error: 'Unauthorized: You can only message leads/conversations in your branch.' }, 403);
      }
    } else if (ctx.role === 'lead_executive') {
      let allowed = conversation?.assigned_to === ctx.userId;
      if (!allowed && resolvedLeadId) {
        const { count } = await service
          .from('lead_assignments')
          .select('id', { count: 'exact', head: true })
          .eq('lead_id', resolvedLeadId)
          .eq('assigned_to', ctx.userId)
          .eq('status', 'active');
        allowed = (count ?? 0) > 0;
      }
      if (!allowed) {
        return jsonResponse({ error: 'Unauthorized: You can only message leads assigned to you.' }, 403);
      }
    }

    // 5. Normalize destination phone
    const rawPhone = (conversation?.customer_phone as string | null) || (lead?.phone as string | null) || null;
    const customerPhone = normalizePhone(rawPhone, account.default_country_code || '91');
    if (!customerPhone) {
      return jsonResponse({ error: 'This contact does not have a valid WhatsApp phone number.' }, 400);
    }

    // 6. Get or create conversation
    if (!conversation) {
      const { data: existingConv } = await service
        .from('whatsapp_conversations')
        .select('*')
        .eq('account_id', account.id)
        .eq('customer_phone', customerPhone)
        .maybeSingle();

      if (existingConv) {
        conversation = existingConv;
      } else {
        const { data: newConv, error: convErr } = await service
          .from('whatsapp_conversations')
          .insert({
            organization_id: ctx.organizationId,
            account_id: account.id,
            branch_id: targetBranchId,
            lead_id: resolvedLeadId,
            assigned_to: ctx.role === 'lead_executive' ? ctx.userId : null,
            customer_phone: customerPhone,
            customer_name: (lead?.full_name as string | null) || null,
            status: 'open',
            initiation_type: 'business_template',
            is_unmatched: !resolvedLeadId,
          })
          .select('*')
          .single();

        if (convErr || !newConv) {
          return jsonResponse({ error: `Failed to initialize conversation: ${convErr?.message || 'Unknown error'}` }, 500);
        }
        conversation = newConv;
      }
    }

    // 7. Enforce 24-hour customer service window strictly for free-form text
    const now = new Date();
    const expiresAtStr = conversation.service_window_expires_at as string | null;
    const windowOpen = !!expiresAtStr && new Date(expiresAtStr) > now;

    if (body.message_type === 'text' && !windowOpen) {
      return jsonResponse(
        {
          error:
            'The 24-hour customer service window has expired (or no inbound reply has been received yet). Please send an approved WhatsApp template message instead.',
          code: 'WINDOW_EXPIRED',
        },
        422,
      );
    }

    // 8. Validate template if template message
    let templateRow: Record<string, unknown> | null = null;
    const templateParams = Array.isArray(body.template_params) ? body.template_params.map((p) => String(p ?? '')) : [];
    let previewText = '';

    if (body.message_type === 'template') {
      if (!body.template_id) {
        return jsonResponse({ error: 'template_id is required for template messages.' }, 400);
      }
      const { data: tpl } = await service
        .from('whatsapp_templates')
        .select('*')
        .eq('id', body.template_id)
        .eq('organization_id', ctx.organizationId)
        .maybeSingle();

      if (!tpl) return jsonResponse({ error: 'Template not found.' }, 404);
      if (tpl.status !== 'approved') {
        return jsonResponse(
          {
            error: `Template "${tpl.element_name}" is currently "${tpl.status}". Only Meta-approved templates can be sent.`,
            code: 'TEMPLATE_NOT_APPROVED',
          },
          422,
        );
      }

      // Check marketing suppression list (opt-out compliance)
      if (tpl.category === 'marketing') {
        const { data: suppressed } = await service
          .from('whatsapp_suppression_list')
          .select('id, reason')
          .eq('organization_id', ctx.organizationId)
          .eq('phone', customerPhone)
          .eq('is_active', true)
          .maybeSingle();

        if (suppressed) {
          return jsonResponse(
            {
              error: 'This recipient has opted out of marketing messages and is on the suppression list.',
              code: 'RECIPIENT_SUPPRESSED',
            },
            422,
          );
        }
      }

      templateRow = tpl;
      previewText = renderTemplatePreview(String(tpl.body_text || ''), templateParams);
    } else {
      previewText = (body.text || '').trim();
      if (!previewText) {
        return jsonResponse({ error: 'Message text cannot be empty.' }, 400);
      }
    }

    // 9. Check shared account daily unique limit & internal employee quota
    const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();

    const { count: alreadyContactedByOrgToday } = await service
      .from('whatsapp_messages')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', ctx.organizationId)
      .eq('customer_phone', customerPhone)
      .eq('direction', 'outgoing')
      .neq('status', 'failed')
      .gte('created_at', todayStart);

    if ((alreadyContactedByOrgToday ?? 0) === 0 && account.daily_unique_recipient_limit !== null) {
      const { data: orgMsgs } = await service
        .from('whatsapp_messages')
        .select('customer_phone')
        .eq('organization_id', ctx.organizationId)
        .eq('direction', 'outgoing')
        .neq('status', 'failed')
        .gte('created_at', todayStart);

      const distinctOrgPhones = new Set((orgMsgs || []).map((m) => m.customer_phone)).size;
      if (distinctOrgPhones >= account.daily_unique_recipient_limit) {
        return jsonResponse(
          {
            error: `Account daily unique recipient limit (${account.daily_unique_recipient_limit}) has been reached.`,
            code: 'ACCOUNT_LIMIT_REACHED',
          },
          429,
        );
      }
    }

    if (quota?.daily_unique_lead_limit !== null && quota?.daily_unique_lead_limit !== undefined) {
      const { data: empMsgs } = await service
        .from('whatsapp_messages')
        .select('customer_phone')
        .eq('organization_id', ctx.organizationId)
        .eq('employee_id', ctx.userId)
        .eq('direction', 'outgoing')
        .neq('status', 'failed')
        .gte('created_at', todayStart);

      const empDistinct = new Set((empMsgs || []).map((m) => m.customer_phone));
      if (!empDistinct.has(customerPhone) && empDistinct.size >= quota.daily_unique_lead_limit) {
        return jsonResponse(
          {
            error: `Your daily unique-lead WhatsApp quota (${quota.daily_unique_lead_limit}) has been reached.`,
            code: 'EMPLOYEE_QUOTA_REACHED',
          },
          429,
        );
      }
    }

    // 10. Create queued message record first
    const { data: msgRecord, error: msgInsertErr } = await service
      .from('whatsapp_messages')
      .insert({
        organization_id: ctx.organizationId,
        account_id: account.id,
        branch_id: (conversation.branch_id as string | null) ?? targetBranchId,
        conversation_id: conversation.id,
        lead_id: resolvedLeadId,
        employee_id: ctx.userId,
        template_id: templateRow ? templateRow.id : null,
        idempotency_key: body.idempotency_key || null,
        direction: 'outgoing',
        message_type: body.message_type,
        status: 'queued',
        customer_phone: customerPhone,
        body_text: previewText,
        media_url: body.media_url || null,
        template_params: templateRow ? templateParams : null,
        is_window_message: body.message_type === 'text',
      })
      .select('*')
      .single();

    if (msgInsertErr || !msgRecord) {
      return jsonResponse({ error: `Failed to record outgoing message: ${msgInsertErr?.message || 'Unknown error'}` }, 500);
    }

    // 11. Send through Gupshup API
    const sendResult =
      body.message_type === 'template' && templateRow
        ? await sendGupshupTemplateMessage(
            config,
            customerPhone,
            String(templateRow.gupshup_template_id),
            templateParams,
            body.media_url && ['IMAGE', 'VIDEO', 'DOCUMENT'].includes(String(templateRow.header_type || '').toUpperCase())
              ? {
                  type: String(templateRow.header_type).toLowerCase() as 'image' | 'video' | 'document',
                  link: body.media_url,
                }
              : undefined,
          )
        : await sendGupshupSessionText(config, customerPhone, previewText);

    const ts = new Date().toISOString();

    if (sendResult.ok) {
      const { data: updatedMsg } = await service
        .from('whatsapp_messages')
        .update({
          provider_message_id: sendResult.messageId || null,
          status: 'sent',
          sent_at: ts,
          raw_payload: sendResult.raw || {},
        })
        .eq('id', msgRecord.id)
        .select('*')
        .single();

      await service.from('whatsapp_message_events').insert({
        organization_id: ctx.organizationId,
        message_id: msgRecord.id,
        provider_message_id: sendResult.messageId || null,
        event_type: 'submitted',
        event_timestamp: ts,
        raw_payload: sendResult.raw || {},
      });

      // NOTE: Outgoing messages NEVER extend or reset service_window_expires_at!
      await service
        .from('whatsapp_conversations')
        .update({
          last_message_preview: previewText.slice(0, 200),
          last_message_direction: 'outgoing',
          last_message_at: ts,
          status: 'open',
          assigned_to: (conversation.assigned_to as string | null) ?? (ctx.role === 'lead_executive' ? ctx.userId : null),
        })
        .eq('id', conversation.id);

      return jsonResponse({ message: updatedMsg || msgRecord, provider: sendResult }, 200);
    }

    // Failure path
    const { data: failedMsg } = await service
      .from('whatsapp_messages')
      .update({
        status: 'failed',
        failed_at: ts,
        failure_code: sendResult.errorCode || null,
        failure_reason: sendResult.errorMessage || 'Failed to submit to Gupshup',
        raw_payload: sendResult.raw || {},
      })
      .eq('id', msgRecord.id)
      .select('*')
      .single();

    await service.from('whatsapp_message_events').insert({
      organization_id: ctx.organizationId,
      message_id: msgRecord.id,
      event_type: 'failed',
      event_timestamp: ts,
      error_code: sendResult.errorCode || null,
      error_reason: sendResult.errorMessage || 'Failed to submit to Gupshup',
      raw_payload: sendResult.raw || {},
    });

    await service.from('notifications').insert({
      organization_id: ctx.organizationId,
      recipient_id: ctx.userId,
      type: 'whatsapp_message_failed',
      title: 'WhatsApp message failed',
      body: `Failed to send WhatsApp message to ${customerPhone}: ${sendResult.errorMessage || 'Provider error'}`,
      metadata: { message_id: msgRecord.id, conversation_id: conversation.id, lead_id: resolvedLeadId },
    });

    return jsonResponse(
      { error: sendResult.errorMessage || 'Failed to send message via Gupshup.', message: failedMsg },
      502,
    );
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : 'Unexpected server error.' }, 500);
  }
});
