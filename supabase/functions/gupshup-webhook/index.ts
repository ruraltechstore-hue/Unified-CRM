// Supabase Edge Function: gupshup-webhook
// Receives Gupshup V2 WhatsApp webhooks:
//   - type: "message"       (inbound customer messages)
//   - type: "message-event" (enqueued, sent, delivered, read, failed DLRs)
//
// Security note: Gupshup does not send HMAC signature headers.
// Configure GUPSHUP_WEBHOOK_SECRET (appended as ?secret=... in callback URL)
// and optionally GUPSHUP_WEBHOOK_ALLOWED_IPS (comma-separated IPs).

import {
  createServiceClient,
  isOptOutMessage,
  normalizePhone,
} from '../_shared/gupshup.ts';

function extractInboundContent(payload: Record<string, unknown>): {
  messageType: string;
  bodyText: string;
  mediaUrl: string | null;
  mediaMimeType: string | null;
  mediaFilename: string | null;
} {
  const rawType = String(payload.type || 'unknown').toLowerCase();
  const inner = (payload.payload || {}) as Record<string, unknown>;

  if (rawType === 'text') {
    return {
      messageType: 'text',
      bodyText: String(inner.text || ''),
      mediaUrl: null,
      mediaMimeType: null,
      mediaFilename: null,
    };
  }
  if (rawType === 'image' || rawType === 'video' || rawType === 'document' || rawType === 'audio') {
    return {
      messageType: rawType,
      bodyText: String(inner.caption || inner.filename || `[${rawType}]`),
      mediaUrl: inner.url ? String(inner.url) : null,
      mediaMimeType: inner.contentType ? String(inner.contentType) : null,
      mediaFilename: inner.filename ? String(inner.filename) : null,
    };
  }
  if (rawType === 'location') {
    return {
      messageType: 'location',
      bodyText: `Location: ${inner.latitude ?? ''}, ${inner.longitude ?? ''}`,
      mediaUrl: null,
      mediaMimeType: null,
      mediaFilename: null,
    };
  }
  if (rawType === 'button_reply' || rawType === 'list_reply' || rawType === 'quick_reply') {
    return {
      messageType: 'interactive',
      bodyText: String(inner.title || inner.text || inner.postbackText || ''),
      mediaUrl: null,
      mediaMimeType: null,
      mediaFilename: null,
    };
  }

  return {
    messageType: 'unknown',
    bodyText: `[${rawType} message]`,
    mediaUrl: null,
    mediaMimeType: null,
    mediaFilename: null,
  };
}

const STATUS_RANK: Record<string, number> = {
  queued: 1,
  sent: 2,
  delivered: 3,
  read: 4,
  failed: 5,
  received: 1,
};

Deno.serve(async (req: Request) => {
  if (req.method === 'GET') {
    // Allow simple health-check probes
    return new Response('OK', { status: 200 });
  }
  if (req.method !== 'POST') {
    return new Response('', { status: 405 });
  }

  // 1. Mandatory shared secret verification
  const expectedSecret = Deno.env.get('GUPSHUP_WEBHOOK_SECRET')?.trim();
  if (!expectedSecret) {
    return new Response('Webhook authentication is not configured', { status: 503 });
  }

  const url = new URL(req.url);
  const providedSecret = url.searchParams.get('secret') || req.headers.get('x-webhook-secret') || '';
  if (!providedSecret || providedSecret !== expectedSecret) {
    return new Response('', { status: 401 });
  }

  // 2. Optional IP allowlist check (Gupshup official recommended control)
  const allowedIpsRaw = Deno.env.get('GUPSHUP_WEBHOOK_ALLOWED_IPS')?.trim();
  if (allowedIpsRaw) {
    const allowedIps = new Set(allowedIpsRaw.split(',').map((ip) => ip.trim()).filter(Boolean));
    const clientIp = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim();
    if (allowedIps.size > 0 && clientIp && !allowedIps.has(clientIp)) {
      return new Response('', { status: 403 });
    }
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return new Response('', { status: 400 });
  }

  const service = createServiceClient();

  try {
    const eventType = String(body.type || 'unknown');
    const appName = body.app ? String(body.app) : null;
    const timestampMs = typeof body.timestamp === 'number' ? body.timestamp : Date.now();
    const eventTimestamp = new Date(timestampMs).toISOString();
    const payload = (body.payload || {}) as Record<string, unknown>;

    // Build deterministic idempotency key
    const eventId = String(payload.id || payload.gsId || '');
    const dlrType = eventType === 'message-event' ? String(payload.type || 'unknown') : 'inbound';
    const eventKey = `${appName || 'default'}:${eventType}:${dlrType}:${eventId || timestampMs}`;

    // Match account by app_name first, fallback to single active account
    let account: Record<string, unknown> | null = null;
    if (appName) {
      const { data } = await service
        .from('whatsapp_accounts')
        .select('*')
        .eq('app_name', appName)
        .eq('is_active', true)
        .maybeSingle();
      account = data;
    }
    if (!account) {
      const { data } = await service
        .from('whatsapp_accounts')
        .select('*')
        .eq('is_active', true)
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();
      account = data;
    }

    // Store raw webhook event idempotently
    const { data: insertedEvent, error: eventInsertErr } = await service
      .from('whatsapp_webhook_events')
      .insert({
        organization_id: account ? account.organization_id : null,
        account_id: account ? account.id : null,
        event_key: eventKey,
        event_type: `${eventType}:${dlrType}`,
        app_name: appName,
        raw_payload: body,
        received_at: new Date().toISOString(),
      })
      .select('id')
      .single();

    if (eventInsertErr) {
      // Duplicate event_key -> acknowledge immediately (idempotent)
      if (eventInsertErr.code === '23505') {
        return new Response('', { status: 200 });
      }
    }

    if (!account) {
      if (insertedEvent?.id) {
        await service
          .from('whatsapp_webhook_events')
          .update({ processing_error: 'No active WhatsApp account matched app_name.' })
          .eq('id', insertedEvent.id);
      }
      return new Response('', { status: 200 });
    }

    const orgId = String(account.organization_id);
    const accountId = String(account.id);
    const defaultCC = String(account.default_country_code || '91');

    await service
      .from('whatsapp_accounts')
      .update({ last_webhook_received_at: new Date().toISOString() })
      .eq('id', accountId);

    // ---------------------------------------------------------
    // HANDLE INBOUND USER MESSAGE (type: "message")
    // ---------------------------------------------------------
    if (eventType === 'message') {
      const sender = (payload.sender || {}) as Record<string, unknown>;
      const customerPhone = normalizePhone(String(payload.source || sender.phone || ''), defaultCC);
      if (!customerPhone) {
        return new Response('', { status: 200 });
      }
      const senderName = sender.name ? String(sender.name) : null;
      const content = extractInboundContent(payload);
      const inboundProviderId = payload.id ? String(payload.id) : null;

      // Match existing lead by normalized phone (never create duplicate leads!)
      let matchedLead: { id: string; branch_id: string | null; full_name: string } | null = null;
      let assignedEmployeeId: string | null = null;

      const phoneTail = customerPhone.slice(-10);
      const { data: candidateLeads } = await service
        .from('leads')
        .select('id, branch_id, full_name, phone')
        .eq('organization_id', orgId)
        .is('archived_at', null)
        .ilike('phone', `%${phoneTail}%`)
        .limit(10);

      for (const cand of candidateLeads || []) {
        if (normalizePhone(cand.phone, defaultCC) === customerPhone) {
          matchedLead = { id: cand.id, branch_id: cand.branch_id, full_name: cand.full_name };
          break;
        }
      }

      if (matchedLead) {
        const { data: assignment } = await service
          .from('lead_assignments')
          .select('assigned_to')
          .eq('lead_id', matchedLead.id)
          .eq('status', 'active')
          .maybeSingle();
        assignedEmployeeId = assignment?.assigned_to || null;
      }

      // Compute 24-hour customer service window strictly from customer's inbound message time
      const windowExpiresAt = new Date(new Date(eventTimestamp).getTime() + 24 * 60 * 60 * 1000).toISOString();

      // Lookup or create conversation
      const { data: existingConv } = await service
        .from('whatsapp_conversations')
        .select('*')
        .eq('account_id', accountId)
        .eq('customer_phone', customerPhone)
        .maybeSingle();

      let conversationId: string;
      let convBranchId: string | null = matchedLead?.branch_id ?? null;
      let convAssignedTo: string | null = assignedEmployeeId;
      let convLeadId: string | null = matchedLead?.id ?? null;

      if (existingConv) {
        conversationId = existingConv.id;
        convLeadId = existingConv.lead_id || matchedLead?.id || null;
        convBranchId = existingConv.branch_id || matchedLead?.branch_id || null;
        convAssignedTo = existingConv.assigned_to || assignedEmployeeId || null;

        await service
          .from('whatsapp_conversations')
          .update({
            lead_id: convLeadId,
            branch_id: convBranchId,
            assigned_to: convAssignedTo,
            customer_name: matchedLead?.full_name || existingConv.customer_name || senderName,
            status: 'open',
            last_message_preview: content.bodyText.slice(0, 200),
            last_message_direction: 'incoming',
            last_message_at: eventTimestamp,
            last_customer_message_at: eventTimestamp,
            service_window_expires_at: windowExpiresAt,
            unread_count: (existingConv.unread_count || 0) + 1,
            is_unmatched: !convLeadId,
          })
          .eq('id', conversationId);
      } else {
        // Respect unmatched contact mode if no CRM lead matched
        if (!matchedLead && account.unmatched_contact_mode === 'ignore') {
          if (insertedEvent?.id) {
            await service
              .from('whatsapp_webhook_events')
              .update({ processed: true, processed_at: new Date().toISOString() })
              .eq('id', insertedEvent.id);
          }
          return new Response('', { status: 200 });
        }

        const { data: newConv, error: convErr } = await service
          .from('whatsapp_conversations')
          .insert({
            organization_id: orgId,
            account_id: accountId,
            branch_id: matchedLead?.branch_id || null,
            lead_id: matchedLead?.id || null,
            assigned_to: assignedEmployeeId,
            customer_phone: customerPhone,
            customer_name: matchedLead?.full_name || senderName,
            status: 'open',
            initiation_type: 'customer',
            last_message_preview: content.bodyText.slice(0, 200),
            last_message_direction: 'incoming',
            last_message_at: eventTimestamp,
            last_customer_message_at: eventTimestamp,
            service_window_expires_at: windowExpiresAt,
            unread_count: 1,
            is_unmatched: !matchedLead,
          })
          .select('id')
          .single();

        if (convErr || !newConv) {
          throw new Error(`Failed creating conversation: ${convErr?.message || 'unknown'}`);
        }
        conversationId = newConv.id;
      }

      // Insert inbound message (idempotent on provider_message_id / wamid)
      const { data: savedInbound } = await service
        .from('whatsapp_messages')
        .insert({
          organization_id: orgId,
          account_id: accountId,
          branch_id: convBranchId,
          conversation_id: conversationId,
          lead_id: convLeadId,
          provider_message_id: inboundProviderId,
          wamid: inboundProviderId,
          direction: 'incoming',
          message_type: content.messageType,
          status: 'received',
          customer_phone: customerPhone,
          body_text: content.bodyText,
          media_url: content.mediaUrl,
          media_mime_type: content.mediaMimeType,
          media_filename: content.mediaFilename,
          raw_payload: body,
          created_at: eventTimestamp,
        })
        .select('id')
        .maybeSingle();

      if (savedInbound?.id) {
        await service.from('whatsapp_message_events').insert({
          organization_id: orgId,
          message_id: savedInbound.id,
          provider_message_id: inboundProviderId,
          wamid: inboundProviderId,
          event_type: 'received',
          event_timestamp: eventTimestamp,
          raw_payload: body,
        });
      }

      // Record unmatched contact queue item if no CRM lead matched
      if (!convLeadId && account.unmatched_contact_mode === 'queue') {
        await service
          .from('whatsapp_unmatched_contacts')
          .upsert(
            {
              organization_id: orgId,
              account_id: accountId,
              conversation_id: conversationId,
              phone: customerPhone,
              sender_name: senderName,
              first_message_preview: content.bodyText.slice(0, 200),
              status: 'pending',
            },
            { onConflict: 'account_id,phone', ignoreDuplicates: true },
          );
      }

      // Opt-out keyword suppression handling (marketing compliance)
      if (content.messageType === 'text' && isOptOutMessage(content.bodyText)) {
        await service.from('whatsapp_suppression_list').upsert(
          {
            organization_id: orgId,
            phone: customerPhone,
            reason: `Customer sent opt-out keyword: "${content.bodyText.slice(0, 80)}"`,
            source: 'inbound_keyword',
            source_message_id: savedInbound?.id || null,
            is_active: true,
          },
          { onConflict: 'organization_id,phone' },
        );

        // Suppress any queued/pending marketing campaign entries for this phone
        const { data: openRecs } = await service
          .from('whatsapp_campaign_recipients')
          .select('id, campaign_id, whatsapp_campaigns!inner(template_id, whatsapp_templates(category))')
          .eq('organization_id', orgId)
          .eq('customer_phone', customerPhone)
          .in('status', ['pending', 'queued']);

        for (const rec of openRecs || []) {
          const camp = rec.whatsapp_campaigns as { whatsapp_templates?: { category?: string } } | null;
          if (camp?.whatsapp_templates?.category === 'marketing') {
            await service
              .from('whatsapp_campaign_recipients')
              .update({ status: 'skipped_suppressed', error_message: 'Customer opted out.' })
              .eq('id', rec.id);
          }
        }
      }

      // Mark most recent campaign recipient as replied
      const { data: recentCampRec } = await service
        .from('whatsapp_campaign_recipients')
        .select('id, campaign_id, replied_at')
        .eq('organization_id', orgId)
        .eq('customer_phone', customerPhone)
        .in('status', ['sent', 'delivered', 'read'])
        .order('sent_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (recentCampRec && !recentCampRec.replied_at) {
        await service
          .from('whatsapp_campaign_recipients')
          .update({ replied_at: eventTimestamp })
          .eq('id', recentCampRec.id);
        await service.rpc('refresh_whatsapp_campaign_counts', { p_campaign_id: recentCampRec.campaign_id });
      }

      // Notify assigned employee (or branch manager / org admins if unassigned)
      const recipientIds = new Set<string>();
      if (convAssignedTo) {
        recipientIds.add(convAssignedTo);
      } else if (convBranchId) {
        const { data: br } = await service.from('branches').select('manager_id').eq('id', convBranchId).maybeSingle();
        if (br?.manager_id) recipientIds.add(br.manager_id);
      }
      if (recipientIds.size === 0) {
        const { data: admins } = await service
          .from('profiles')
          .select('id')
          .eq('organization_id', orgId)
          .eq('role', 'admin')
          .eq('is_active', true)
          .limit(5);
        for (const a of admins || []) recipientIds.add(a.id);
      }

      if (recipientIds.size > 0) {
        const displaySender = matchedLead?.full_name || senderName || customerPhone;
        await service.from('notifications').insert(
          Array.from(recipientIds).map((recipientId) => ({
            organization_id: orgId,
            recipient_id: recipientId,
            type: 'whatsapp_message_received',
            title: `WhatsApp from ${displaySender}`,
            body: content.bodyText.slice(0, 140),
            metadata: {
              conversation_id: conversationId,
              lead_id: convLeadId,
              message_id: savedInbound?.id || null,
            },
          })),
        );
      }
    }

    // ---------------------------------------------------------
    // HANDLE DELIVERY RECEIPTS / MESSAGE EVENTS (type: "message-event")
    // ---------------------------------------------------------
    if (eventType === 'message-event') {
      const statusType = String(payload.type || '').toLowerCase(); // enqueued | failed | sent | delivered | read
      const payloadId = payload.id ? String(payload.id) : null;
      const gsId = payload.gsId ? String(payload.gsId) : (statusType === 'enqueued' || statusType === 'failed' ? payloadId : null);
      const wamid = statusType === 'sent' || statusType === 'delivered' || statusType === 'read' ? payloadId : null;
      const inner = (payload.payload || {}) as Record<string, unknown>;
      const errorCode = inner.code ? String(inner.code) : null;
      const errorReason = inner.reason ? String(inner.reason) : null;

      // Locate original outgoing message by gsId or wamid
      let msg: Record<string, unknown> | null = null;
      if (gsId) {
        const { data } = await service
          .from('whatsapp_messages')
          .select('*')
          .eq('account_id', accountId)
          .eq('provider_message_id', gsId)
          .maybeSingle();
        msg = data;
      }
      if (!msg && wamid) {
        const { data } = await service
          .from('whatsapp_messages')
          .select('*')
          .eq('account_id', accountId)
          .eq('wamid', wamid)
          .maybeSingle();
        msg = data;
      }

      // Always append immutable event record
      await service.from('whatsapp_message_events').insert({
        organization_id: orgId,
        message_id: msg ? msg.id : null,
        provider_message_id: gsId,
        wamid,
        event_type: statusType,
        event_timestamp: eventTimestamp,
        error_code: errorCode,
        error_reason: errorReason,
        raw_payload: body,
      });

      if (msg) {
        const currentRank = STATUS_RANK[String(msg.status)] || 0;
        const updates: Record<string, unknown> = {};
        if (wamid && !msg.wamid) updates.wamid = wamid;

        if (statusType === 'sent' && currentRank < STATUS_RANK.sent) {
          updates.status = 'sent';
          updates.sent_at = msg.sent_at || eventTimestamp;
        } else if (statusType === 'delivered' && currentRank < STATUS_RANK.delivered) {
          updates.status = 'delivered';
          updates.delivered_at = eventTimestamp;
          if (!msg.sent_at) updates.sent_at = eventTimestamp;
        } else if (statusType === 'read' && currentRank < STATUS_RANK.read) {
          updates.status = 'read';
          updates.read_at = eventTimestamp;
          if (!msg.delivered_at) updates.delivered_at = eventTimestamp;
          if (!msg.sent_at) updates.sent_at = eventTimestamp;
        } else if (statusType === 'failed') {
          updates.status = 'failed';
          updates.failed_at = eventTimestamp;
          updates.failure_code = errorCode;
          updates.failure_reason = errorReason || 'Message failed asynchronously';
        }

        if (Object.keys(updates).length > 0) {
          await service.from('whatsapp_messages').update(updates).eq('id', msg.id);
        }

        // Propagate delivery status to campaign recipient if linked
        if (msg.campaign_id) {
          const recUpdates: Record<string, unknown> = {};
          if (statusType === 'sent') {
            recUpdates.status = 'sent';
            recUpdates.sent_at = eventTimestamp;
          } else if (statusType === 'delivered') {
            recUpdates.status = 'delivered';
            recUpdates.delivered_at = eventTimestamp;
          } else if (statusType === 'read') {
            recUpdates.status = 'read';
            recUpdates.read_at = eventTimestamp;
          } else if (statusType === 'failed') {
            recUpdates.status = 'failed';
            recUpdates.error_message = errorReason || (errorCode ? `Error ${errorCode}` : 'Delivery failed');
          }

          if (Object.keys(recUpdates).length > 0) {
            await service
              .from('whatsapp_campaign_recipients')
              .update(recUpdates)
              .eq('campaign_id', msg.campaign_id)
              .eq('message_id', msg.id);
            await service.rpc('refresh_whatsapp_campaign_counts', { p_campaign_id: msg.campaign_id });
          }
        }

        // Handle Meta/Gupshup opt-out failure code (131050 = marketing opt-out)
        if (statusType === 'failed' && errorCode === '131050' && msg.customer_phone) {
          await service.from('whatsapp_suppression_list').upsert(
            {
              organization_id: orgId,
              phone: String(msg.customer_phone),
              reason: errorReason || 'Provider reported recipient opted out of marketing messages (131050).',
              source: 'provider_opt_out',
              source_message_id: String(msg.id),
              is_active: true,
            },
            { onConflict: 'organization_id,phone' },
          );
        }

        // Notify sender on delivery failure
        if (statusType === 'failed' && msg.employee_id) {
          await service.from('notifications').insert({
            organization_id: orgId,
            recipient_id: msg.employee_id,
            type: 'whatsapp_message_failed',
            title: 'WhatsApp delivery failed',
            body: `Message to ${msg.customer_phone} failed: ${errorReason || errorCode || 'Unknown provider error'}`,
            metadata: { message_id: msg.id, conversation_id: msg.conversation_id, lead_id: msg.lead_id },
          });
        }
      }
    }

    if (insertedEvent?.id) {
      await service
        .from('whatsapp_webhook_events')
        .update({ processed: true, processed_at: new Date().toISOString() })
        .eq('id', insertedEvent.id);
    }

    // Respond 200 immediately as required by Gupshup webhook specification
    return new Response('', { status: 200 });
  } catch (err) {
    console.error('gupshup-webhook processing error:', err instanceof Error ? err.message : 'unknown');
    // Return 200 only after recording failed attempt? Return 500 so Gupshup retries transient failures
    return new Response('', { status: 500 });
  }
});
