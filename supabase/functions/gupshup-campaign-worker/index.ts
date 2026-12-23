// Supabase Edge Function: gupshup-campaign-worker
// Safely processes queued WhatsApp campaign batches with:
//   - Role & permission validation (admin or explicitly enabled can_send_campaigns)
//   - Approved template enforcement
//   - Opt-out suppression enforcement for marketing templates
//   - Account-level daily unique recipient limit enforcement
//   - Configurable rate limiting per batch
//   - Duplicate prevention (unique campaign_id + customer_phone)
//   - Retry handling with backoff
//   - Completion/failure CRM notifications
//
// Actions:
//   - { action: "process_campaign", campaign_id: "..." }
//   - { action: "process_due" } (for pg_cron / scheduled worker with x-worker-secret)

import {
  corsHeaders,
  createServiceClient,
  getAuthenticatedContext,
  getGupshupServerConfig,
  jsonResponse,
  normalizePhone,
  renderTemplatePreview,
  sendGupshupTemplateMessage,
} from '../_shared/gupshup.ts';

interface WorkerBody {
  action?: unknown;
  campaign_id?: string;
  batch_size?: number;
}

const DEFAULT_BATCH_SIZE = 20;

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  try {
    const service = createServiceClient();
    const workerSecret = Deno.env.get('CAMPAIGN_WORKER_SECRET')?.trim();
    const providedWorkerSecret = req.headers.get('x-worker-secret')?.trim();
    const isCronAuthorized = !!workerSecret && !!providedWorkerSecret && providedWorkerSecret === workerSecret;

    let body: WorkerBody;
    try {
      body = (await req.json()) as WorkerBody;
    } catch {
      return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return jsonResponse(
        { error: 'Request body must be a JSON object.' },
        400
      );
    }

    const action = typeof body?.action === 'string' ? body.action.trim() : '';
    if (action !== 'process_campaign' && action !== 'process_due') {
      return jsonResponse({ error: 'Invalid or missing action. Expected "process_campaign" or "process_due".' }, 400);
    }

    let callerOrgId: string | null = null;
    let callerUserId: string | null = null;
    const now = new Date();
    const nowIso = now.toISOString();

    // Determine campaigns to process with action-specific authentication
    let campaignsQuery = service
      .from('whatsapp_campaigns')
      .select('*, whatsapp_templates(*), whatsapp_accounts(*)');

    if (action === 'process_campaign') {
      // Always require CRM authentication and organisation isolation (worker secret never bypasses this)
      const { ctx, error: authErr } = await getAuthenticatedContext(req, service);
      if (authErr || !ctx) return authErr!;
      callerOrgId = ctx.organizationId;
      callerUserId = ctx.userId;

      if (ctx.role !== 'admin') {
        const { data: q } = await service
          .from('whatsapp_employee_quotas')
          .select('can_send_campaigns')
          .eq('organization_id', ctx.organizationId)
          .eq('profile_id', ctx.userId)
          .maybeSingle();
        if (!q?.can_send_campaigns) {
          return jsonResponse({ error: 'Only admins (or authorized campaign senders) can trigger campaign execution.' }, 403);
        }
      }

      if (typeof body.campaign_id !== 'string' || !body.campaign_id.trim()) {
        return jsonResponse({ error: 'campaign_id is required.' }, 400);
      }
      if (!callerOrgId) {
        return jsonResponse({ error: 'Organization context is required.' }, 403);
      }

      campaignsQuery = campaignsQuery
        .eq('id', body.campaign_id.trim())
        .eq('organization_id', callerOrgId);
    } else if (action === 'process_due') {
      // Cron-only: require valid CAMPAIGN_WORKER_SECRET; no CRM auth required
      if (!isCronAuthorized) {
        return jsonResponse({ error: 'Forbidden: "process_due" requires a valid x-worker-secret header.' }, 403);
      }

      campaignsQuery = campaignsQuery.or(
        `status.in.(queued,processing),and(status.eq.scheduled,scheduled_at.lte.${nowIso})`
      );
    } else {
      return jsonResponse({ error: 'Invalid action.' }, 400);
    }

    const { data: campaigns, error: campErr } = await campaignsQuery.limit(5);
    if (campErr) return jsonResponse({ error: campErr.message }, 500);
    if (!campaigns || campaigns.length === 0) {
      return jsonResponse({ processed: 0, message: 'No eligible campaigns to process.' }, 200);
    }

    const results = [];

    for (const campaign of campaigns) {
      if (campaign.status === 'paused' || campaign.status === 'cancelled' || campaign.status === 'completed') {
        results.push({ campaign_id: campaign.id, skipped: true, reason: `Campaign is ${campaign.status}` });
        continue;
      }

      const template = campaign.whatsapp_templates as Record<string, unknown> | null;
      const account = campaign.whatsapp_accounts as Record<string, unknown> | null;

      if (!template || template.status !== 'approved') {
        await service
          .from('whatsapp_campaigns')
          .update({ status: 'failed', last_error: 'Campaign template is not approved by Meta/Gupshup.' })
          .eq('id', campaign.id);
        results.push({ campaign_id: campaign.id, error: 'Template is not approved.' });
        continue;
      }

      if (!account || !account.is_active) {
        await service
          .from('whatsapp_campaigns')
          .update({ status: 'failed', last_error: 'Active WhatsApp account not found.' })
          .eq('id', campaign.id);
        results.push({ campaign_id: campaign.id, error: 'Active WhatsApp account not found.' });
        continue;
      }

      const { config, missing } = getGupshupServerConfig({
        source_phone: account.source_phone as string | null,
        app_name: account.app_name as string | null,
        app_id: account.app_id as string | null,
      });

      if (!config) {
        await service
          .from('whatsapp_campaigns')
          .update({ status: 'failed', last_error: `Missing Gupshup config: ${missing.join(', ')}` })
          .eq('id', campaign.id);
        results.push({ campaign_id: campaign.id, error: `Missing Gupshup config: ${missing.join(', ')}` });
        continue;
      }

      const orgId = String(campaign.organization_id);
      const accountId = String(account.id);
      const defaultCC = String(account.default_country_code || '91');
      const rateLimit = Number(account.rate_limit_per_minute || 30);
      const batchSize = Math.min(Math.max(Number(body.batch_size || DEFAULT_BATCH_SIZE), 1), rateLimit);

      // Mark processing
      await service
        .from('whatsapp_campaigns')
        .update({ status: 'processing', started_at: campaign.started_at || nowIso, last_error: null })
        .eq('id', campaign.id);

      // Check account-level daily unique recipient limit
      const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
      const accountDailyLimit = account.daily_unique_recipient_limit as number | null;
      const usedTodaySet = new Set<string>();

      if (accountDailyLimit !== null && accountDailyLimit !== undefined) {
        const { data: todayMsgs } = await service
          .from('whatsapp_messages')
          .select('customer_phone')
          .eq('organization_id', orgId)
          .eq('direction', 'outgoing')
          .neq('status', 'failed')
          .gte('created_at', todayStart);
        for (const m of todayMsgs || []) usedTodaySet.add(m.customer_phone);
      }

      // Fetch pending/queued recipients eligible for processing
      const { data: recipients } = await service
        .from('whatsapp_campaign_recipients')
        .select('*')
        .eq('campaign_id', campaign.id)
        .in('status', ['pending', 'queued'])
        .or(`next_retry_at.is.null,next_retry_at.lte.${nowIso}`)
        .order('created_at', { ascending: true })
        .limit(batchSize);

      let sentInBatch = 0;
      let failedInBatch = 0;
      let skippedInBatch = 0;

      // Pre-load active suppression set for marketing templates
      const suppressedPhones = new Set<string>();
      if (template.category === 'marketing') {
        const { data: supRows } = await service
          .from('whatsapp_suppression_list')
          .select('phone')
          .eq('organization_id', orgId)
          .eq('is_active', true);
        for (const s of supRows || []) suppressedPhones.add(s.phone);
      }

      for (const rec of recipients || []) {
        const phone = normalizePhone(rec.customer_phone, defaultCC);
        if (!phone) {
          await service
            .from('whatsapp_campaign_recipients')
            .update({ status: 'skipped_invalid', error_message: 'Invalid phone number.' })
            .eq('id', rec.id);
          skippedInBatch += 1;
          continue;
        }

        if (template.category === 'marketing' && suppressedPhones.has(phone)) {
          await service
            .from('whatsapp_campaign_recipients')
            .update({ status: 'skipped_suppressed', error_message: 'Recipient opted out of marketing messages.' })
            .eq('id', rec.id);
          skippedInBatch += 1;
          continue;
        }

        if (accountDailyLimit !== null && accountDailyLimit !== undefined && !usedTodaySet.has(phone) && usedTodaySet.size >= accountDailyLimit) {
          await service
            .from('whatsapp_campaign_recipients')
            .update({ status: 'skipped_quota', error_message: `Account daily unique recipient limit (${accountDailyLimit}) reached.` })
            .eq('id', rec.id);
          skippedInBatch += 1;
          continue;
        }

        // Duplicate protection using idempotency key per campaign+phone
        const idempotencyKey = `camp:${campaign.id}:${phone}`;
        const { data: existingMsg } = await service
          .from('whatsapp_messages')
          .select('id')
          .eq('organization_id', orgId)
          .eq('idempotency_key', idempotencyKey)
          .maybeSingle();

        if (existingMsg) {
          await service
            .from('whatsapp_campaign_recipients')
            .update({ status: 'skipped_duplicate', message_id: existingMsg.id })
            .eq('id', rec.id);
          skippedInBatch += 1;
          continue;
        }

        // Find or create conversation (do NOT alter leads.status!)
        const { data: existingConv } = await service
          .from('whatsapp_conversations')
          .select('*')
          .eq('account_id', accountId)
          .eq('customer_phone', phone)
          .maybeSingle();

        let conversationId: string;
        if (existingConv) {
          conversationId = existingConv.id;
        } else {
          const { data: createdConv, error: convErr } = await service
            .from('whatsapp_conversations')
            .insert({
              organization_id: orgId,
              account_id: accountId,
              branch_id: rec.branch_id || null,
              lead_id: rec.lead_id || null,
              assigned_to: rec.assigned_to || null,
              customer_phone: phone,
              customer_name: rec.customer_name || null,
              status: 'open',
              initiation_type: 'business_template',
              is_unmatched: !rec.lead_id,
            })
            .select('id')
            .single();
          if (convErr || !createdConv) {
            await service
              .from('whatsapp_campaign_recipients')
              .update({ status: 'failed', error_message: convErr?.message || 'Could not create conversation.' })
              .eq('id', rec.id);
            failedInBatch += 1;
            continue;
          }
          conversationId = createdConv.id;
        }

        const templateParams = Array.isArray(rec.resolved_params) ? rec.resolved_params.map((v: unknown) => String(v ?? '')) : [];
        const renderedBody = renderTemplatePreview(String(template.body_text || ''), templateParams);

        const { data: msgRow } = await service
          .from('whatsapp_messages')
          .insert({
            organization_id: orgId,
            account_id: accountId,
            branch_id: rec.branch_id || null,
            conversation_id: conversationId,
            lead_id: rec.lead_id || null,
            employee_id: campaign.created_by || callerUserId || null,
            template_id: template.id,
            campaign_id: campaign.id,
            idempotency_key: idempotencyKey,
            direction: 'outgoing',
            message_type: 'template',
            status: 'queued',
            customer_phone: phone,
            body_text: renderedBody,
            media_url: campaign.media_url || null,
            template_params: templateParams,
            is_window_message: false,
          })
          .select('id')
          .single();

        const sendRes = await sendGupshupTemplateMessage(
          config,
          phone,
          String(template.gupshup_template_id),
          templateParams,
          campaign.media_url && ['IMAGE', 'VIDEO', 'DOCUMENT'].includes(String(template.header_type || '').toUpperCase())
            ? {
                type: String(template.header_type).toLowerCase() as 'image' | 'video' | 'document',
                link: String(campaign.media_url),
              }
            : undefined,
        );

        const msgTs = new Date().toISOString();
        const attemptCount = (rec.attempt_count || 0) + 1;

        if (sendRes.ok) {
          usedTodaySet.add(phone);
          if (msgRow?.id) {
            await service
              .from('whatsapp_messages')
              .update({
                provider_message_id: sendRes.messageId || null,
                status: 'sent',
                sent_at: msgTs,
                raw_payload: sendRes.raw || {},
              })
              .eq('id', msgRow.id);

            await service.from('whatsapp_message_events').insert({
              organization_id: orgId,
              message_id: msgRow.id,
              provider_message_id: sendRes.messageId || null,
              event_type: 'submitted',
              event_timestamp: msgTs,
              raw_payload: sendRes.raw || {},
            });
          }

          await service
            .from('whatsapp_campaign_recipients')
            .update({
              status: 'sent',
              message_id: msgRow?.id || null,
              attempt_count: attemptCount,
              sent_at: msgTs,
              error_message: null,
            })
            .eq('id', rec.id);

          // Update conversation preview WITHOUT modifying service_window_expires_at
          await service
            .from('whatsapp_conversations')
            .update({
              last_message_preview: renderedBody.slice(0, 200),
              last_message_direction: 'outgoing',
              last_message_at: msgTs,
            })
            .eq('id', conversationId);

          sentInBatch += 1;
        } else {
          const canRetry = attemptCount < (rec.max_attempts || 3) && (sendRes.statusCode === 0 || sendRes.statusCode >= 500 || sendRes.statusCode === 429);
          if (msgRow?.id) {
            await service
              .from('whatsapp_messages')
              .update({
                status: 'failed',
                failed_at: msgTs,
                failure_code: sendRes.errorCode || null,
                failure_reason: sendRes.errorMessage || 'Provider rejected campaign message',
                raw_payload: sendRes.raw || {},
              })
              .eq('id', msgRow.id);
          }

          if (canRetry) {
            const backoffMs = Math.pow(2, attemptCount) * 60 * 1000;
            await service
              .from('whatsapp_campaign_recipients')
              .update({
                status: 'queued',
                message_id: msgRow?.id || null,
                attempt_count: attemptCount,
                next_retry_at: new Date(Date.now() + backoffMs).toISOString(),
                error_message: sendRes.errorMessage || 'Retry scheduled',
              })
              .eq('id', rec.id);
          } else {
            await service
              .from('whatsapp_campaign_recipients')
              .update({
                status: 'failed',
                message_id: msgRow?.id || null,
                attempt_count: attemptCount,
                error_message: sendRes.errorMessage || 'Failed permanently',
              })
              .eq('id', rec.id);
            failedInBatch += 1;
          }
        }
      }

      // Refresh campaign counters & check completion
      await service.rpc('refresh_whatsapp_campaign_counts', { p_campaign_id: campaign.id });

      const { data: refreshed } = await service
        .from('whatsapp_campaigns')
        .select('status, sent_count, failed_count, created_by, name')
        .eq('id', campaign.id)
        .single();

      if (refreshed && (refreshed.status === 'completed' || refreshed.status === 'failed') && refreshed.created_by) {
        await service.from('notifications').insert({
          organization_id: orgId,
          recipient_id: refreshed.created_by,
          type: refreshed.status === 'completed' ? 'whatsapp_campaign_completed' : 'whatsapp_campaign_failed',
          title: `Campaign ${refreshed.status}: ${refreshed.name}`,
          body: `Sent: ${refreshed.sent_count}, Failed: ${refreshed.failed_count}`,
          metadata: { campaign_id: campaign.id },
        });
      }

      const { count: remaining } = await service
        .from('whatsapp_campaign_recipients')
        .select('id', { count: 'exact', head: true })
        .eq('campaign_id', campaign.id)
        .in('status', ['pending', 'queued']);

      results.push({
        campaign_id: campaign.id,
        sent: sentInBatch,
        failed: failedInBatch,
        skipped: skippedInBatch,
        remaining: remaining || 0,
        status: refreshed?.status || campaign.status,
      });
    }

    return jsonResponse({ processed: results.length, results }, 200);
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : 'Unexpected server error.' }, 500);
  }
});
