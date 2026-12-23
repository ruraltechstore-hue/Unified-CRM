-- ============================================================
-- MIGRATION 036: WhatsApp Business API (Gupshup) Schema & RPCs
-- Unified CRM (crm-etailed)
-- ============================================================
-- Design guarantees:
--   1. Reuses organizations, branches, teams, profiles, leads,
--      lead_assignments, follow_ups, notifications, audit_logs.
--   2. WhatsApp messaging is completely independent of leads.status.
--      Sending or receiving messages NEVER modifies leads.status.
--   3. Unique recipients contacted are tracked separately from total
--      message counts at both employee and organisation levels.
--   4. No API keys or secrets are stored in database tables.
--   5. Opt-out suppression list is maintained for marketing compliance
--      without fabricating opt-in consent records.
-- ============================================================

-- ============================================================
-- 1. EXTEND EXISTING NOTIFICATION TYPE ENUM
-- ============================================================
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'whatsapp_message_received';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'whatsapp_message_failed';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'whatsapp_campaign_completed';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'whatsapp_campaign_failed';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'whatsapp_conversation_assigned';

-- ============================================================
-- 2. WHATSAPP ENUMS
-- ============================================================
DO $$ BEGIN
  CREATE TYPE wa_conversation_status AS ENUM ('open', 'pending', 'resolved', 'closed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE wa_message_direction AS ENUM ('incoming', 'outgoing');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE wa_message_type AS ENUM (
    'text', 'template', 'image', 'video', 'document', 'audio', 'location', 'interactive', 'unknown'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE wa_message_status AS ENUM (
    'queued', 'sent', 'delivered', 'read', 'failed', 'received'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE wa_template_status AS ENUM (
    'pending', 'approved', 'rejected', 'paused', 'disabled', 'deleted'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE wa_template_category AS ENUM (
    'marketing', 'utility', 'authentication'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE wa_campaign_status AS ENUM (
    'draft', 'scheduled', 'queued', 'processing', 'paused', 'completed', 'cancelled', 'failed'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE wa_recipient_status AS ENUM (
    'pending', 'queued', 'sent', 'delivered', 'read', 'failed',
    'skipped_invalid', 'skipped_suppressed', 'skipped_restricted',
    'skipped_quota', 'skipped_duplicate'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE wa_unmatched_status AS ENUM ('pending', 'linked', 'ignored');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ============================================================
-- 3. PHONE NORMALIZATION HELPER
-- ============================================================
-- Returns digits-only E.164 (without '+'). Returns NULL if invalid.
-- 10-digit numbers default to country code '91' (India) when
-- p_default_country_code is supplied.
CREATE OR REPLACE FUNCTION normalize_whatsapp_phone(
  p_raw TEXT,
  p_default_country_code TEXT DEFAULT '91'
)
RETURNS TEXT
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  v_digits TEXT;
BEGIN
  IF p_raw IS NULL OR btrim(p_raw) = '' THEN
    RETURN NULL;
  END IF;

  v_digits := regexp_replace(p_raw, '[^0-9]', '', 'g');

  -- Strip leading 00 international prefix
  IF left(v_digits, 2) = '00' THEN
    v_digits := substr(v_digits, 3);
  END IF;

  -- Strip single leading 0 on 11-digit Indian mobile numbers
  IF length(v_digits) = 11 AND left(v_digits, 1) = '0' THEN
    v_digits := substr(v_digits, 2);
  END IF;

  -- Prepend default country code for 10-digit local numbers
  IF length(v_digits) = 10 AND p_default_country_code IS NOT NULL AND p_default_country_code <> '' THEN
    v_digits := p_default_country_code || v_digits;
  END IF;

  -- Valid E.164 digits length: 11..15 (or 8..15 for international)
  IF length(v_digits) < 8 OR length(v_digits) > 15 THEN
    RETURN NULL;
  END IF;

  RETURN v_digits;
END;
$$;

-- ============================================================
-- 4. WHATSAPP ACCOUNTS
-- Stores non-secret Gupshup application metadata & limits.
-- Secrets (GUPSHUP_API_KEY, GUPSHUP_WEBHOOK_SECRET) live ONLY in
-- Supabase Edge Function secrets.
-- ============================================================
CREATE TABLE IF NOT EXISTS whatsapp_accounts (
  id                           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id              UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  provider                     TEXT NOT NULL DEFAULT 'gupshup' CHECK (provider = 'gupshup'),
  display_name                 TEXT NOT NULL DEFAULT 'E-tailed India WhatsApp',
  app_name                     TEXT,
  app_id                       TEXT,
  source_phone                 TEXT,
  default_country_code         TEXT NOT NULL DEFAULT '91',
  unmatched_contact_mode       TEXT NOT NULL DEFAULT 'queue' CHECK (unmatched_contact_mode IN ('queue', 'ignore')),
  -- Configurable business-level capacity (NULL = no hard cap enforced in CRM)
  daily_unique_recipient_limit INT CHECK (daily_unique_recipient_limit IS NULL OR daily_unique_recipient_limit > 0),
  rate_limit_per_minute        INT NOT NULL DEFAULT 30 CHECK (rate_limit_per_minute BETWEEN 1 AND 1000),
  last_template_sync_at        TIMESTAMPTZ,
  last_webhook_received_at     TIMESTAMPTZ,
  is_active                    BOOLEAN NOT NULL DEFAULT TRUE,
  settings                     JSONB NOT NULL DEFAULT '{}',
  created_at                   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                   TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_wa_account_org_provider UNIQUE (organization_id, provider)
);

CREATE INDEX IF NOT EXISTS idx_wa_accounts_org ON whatsapp_accounts(organization_id);
CREATE INDEX IF NOT EXISTS idx_wa_accounts_app_name ON whatsapp_accounts(app_name);

CREATE TRIGGER trg_wa_accounts_updated_at
  BEFORE UPDATE ON whatsapp_accounts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 5. WHATSAPP TEMPLATES
-- Synced from Gupshup; approval status comes from Meta/Gupshup.
-- ============================================================
CREATE TABLE IF NOT EXISTS whatsapp_templates (
  id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id      UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  account_id           UUID NOT NULL REFERENCES whatsapp_accounts(id) ON DELETE CASCADE,
  gupshup_template_id  TEXT NOT NULL,
  element_name         TEXT NOT NULL,
  display_name         TEXT,
  language_code        TEXT NOT NULL DEFAULT 'en',
  category             wa_template_category NOT NULL DEFAULT 'utility',
  status               wa_template_status NOT NULL DEFAULT 'pending',
  template_type        TEXT NOT NULL DEFAULT 'TEXT',
  header_type          TEXT,
  header_text          TEXT,
  body_text            TEXT NOT NULL DEFAULT '',
  footer_text          TEXT,
  buttons              JSONB NOT NULL DEFAULT '[]',
  variables_count      INT NOT NULL DEFAULT 0 CHECK (variables_count >= 0),
  default_mappings     JSONB NOT NULL DEFAULT '{}',
  quality_score        TEXT,
  rejection_reason     TEXT,
  raw_metadata         JSONB NOT NULL DEFAULT '{}',
  last_synced_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_wa_template_account_gsid UNIQUE (account_id, gupshup_template_id)
);

CREATE INDEX IF NOT EXISTS idx_wa_templates_org ON whatsapp_templates(organization_id);
CREATE INDEX IF NOT EXISTS idx_wa_templates_status ON whatsapp_templates(organization_id, status);
CREATE INDEX IF NOT EXISTS idx_wa_templates_category ON whatsapp_templates(organization_id, category);

CREATE TRIGGER trg_wa_templates_updated_at
  BEFORE UPDATE ON whatsapp_templates
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 6. WHATSAPP CONVERSATIONS
-- Separate conversation status from leads.status.
-- Tracks 24-hour customer service window strictly from inbound
-- customer messages (last_customer_message_at).
-- Includes nullable AI-readiness fields for future suggestions.
-- ============================================================
CREATE TABLE IF NOT EXISTS whatsapp_conversations (
  id                        UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id           UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  account_id                UUID NOT NULL REFERENCES whatsapp_accounts(id) ON DELETE CASCADE,
  branch_id                 UUID REFERENCES branches(id) ON DELETE SET NULL,
  lead_id                   UUID REFERENCES leads(id) ON DELETE SET NULL,
  assigned_to               UUID REFERENCES profiles(id) ON DELETE SET NULL,
  customer_phone            TEXT NOT NULL,
  customer_name             TEXT,
  status                    wa_conversation_status NOT NULL DEFAULT 'open',
  initiation_type           TEXT NOT NULL DEFAULT 'business_template'
                            CHECK (initiation_type IN ('customer', 'business_template')),
  last_message_preview      TEXT,
  last_message_direction    wa_message_direction,
  last_message_at           TIMESTAMPTZ,
  last_customer_message_at  TIMESTAMPTZ,
  service_window_expires_at TIMESTAMPTZ,
  unread_count              INT NOT NULL DEFAULT 0 CHECK (unread_count >= 0),
  is_unmatched              BOOLEAN NOT NULL DEFAULT FALSE,
  -- Future AI assistant readiness (suggestions only; never auto-sends/mutates lead status)
  ai_summary                TEXT,
  ai_intent                 TEXT,
  ai_suggested_reply        TEXT,
  ai_suggested_status       TEXT,
  ai_metadata               JSONB NOT NULL DEFAULT '{}',
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_wa_conversation_account_phone UNIQUE (account_id, customer_phone)
);

CREATE INDEX IF NOT EXISTS idx_wa_conv_org_last_msg ON whatsapp_conversations(organization_id, last_message_at DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_wa_conv_branch ON whatsapp_conversations(branch_id);
CREATE INDEX IF NOT EXISTS idx_wa_conv_lead ON whatsapp_conversations(lead_id);
CREATE INDEX IF NOT EXISTS idx_wa_conv_assigned ON whatsapp_conversations(assigned_to);
CREATE INDEX IF NOT EXISTS idx_wa_conv_status ON whatsapp_conversations(organization_id, status);
CREATE INDEX IF NOT EXISTS idx_wa_conv_unmatched ON whatsapp_conversations(organization_id, is_unmatched) WHERE is_unmatched = TRUE;

CREATE TRIGGER trg_wa_conversations_updated_at
  BEFORE UPDATE ON whatsapp_conversations
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 7. WHATSAPP CAMPAIGNS
-- ============================================================
CREATE TABLE IF NOT EXISTS whatsapp_campaigns (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id     UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  account_id          UUID NOT NULL REFERENCES whatsapp_accounts(id) ON DELETE CASCADE,
  branch_id           UUID REFERENCES branches(id) ON DELETE SET NULL,
  created_by          UUID REFERENCES profiles(id) ON DELETE SET NULL,
  template_id         UUID REFERENCES whatsapp_templates(id) ON DELETE SET NULL,
  name                TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 200),
  description         TEXT,
  status              wa_campaign_status NOT NULL DEFAULT 'draft',
  variable_mappings   JSONB NOT NULL DEFAULT '{}',
  filter_snapshot     JSONB NOT NULL DEFAULT '{}',
  media_url           TEXT,
  scheduled_at        TIMESTAMPTZ,
  started_at          TIMESTAMPTZ,
  completed_at        TIMESTAMPTZ,
  paused_at           TIMESTAMPTZ,
  cancelled_at        TIMESTAMPTZ,
  total_selected      INT NOT NULL DEFAULT 0 CHECK (total_selected >= 0),
  valid_count         INT NOT NULL DEFAULT 0 CHECK (valid_count >= 0),
  invalid_count       INT NOT NULL DEFAULT 0 CHECK (invalid_count >= 0),
  suppressed_count    INT NOT NULL DEFAULT 0 CHECK (suppressed_count >= 0),
  restricted_count    INT NOT NULL DEFAULT 0 CHECK (restricted_count >= 0),
  sent_count          INT NOT NULL DEFAULT 0 CHECK (sent_count >= 0),
  delivered_count     INT NOT NULL DEFAULT 0 CHECK (delivered_count >= 0),
  read_count          INT NOT NULL DEFAULT 0 CHECK (read_count >= 0),
  failed_count        INT NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  reply_count         INT NOT NULL DEFAULT 0 CHECK (reply_count >= 0),
  last_error          TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wa_campaigns_org ON whatsapp_campaigns(organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wa_campaigns_status ON whatsapp_campaigns(organization_id, status);
CREATE INDEX IF NOT EXISTS idx_wa_campaigns_branch ON whatsapp_campaigns(branch_id);
CREATE INDEX IF NOT EXISTS idx_wa_campaigns_scheduled ON whatsapp_campaigns(status, scheduled_at) WHERE status IN ('scheduled', 'queued', 'processing');

CREATE TRIGGER trg_wa_campaigns_updated_at
  BEFORE UPDATE ON whatsapp_campaigns
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 8. WHATSAPP MESSAGES
-- Preserves full incoming/outgoing message history.
-- ============================================================
CREATE TABLE IF NOT EXISTS whatsapp_messages (
  id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id      UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  account_id           UUID NOT NULL REFERENCES whatsapp_accounts(id) ON DELETE CASCADE,
  branch_id            UUID REFERENCES branches(id) ON DELETE SET NULL,
  conversation_id      UUID NOT NULL REFERENCES whatsapp_conversations(id) ON DELETE CASCADE,
  lead_id              UUID REFERENCES leads(id) ON DELETE SET NULL,
  employee_id          UUID REFERENCES profiles(id) ON DELETE SET NULL,
  template_id          UUID REFERENCES whatsapp_templates(id) ON DELETE SET NULL,
  campaign_id          UUID REFERENCES whatsapp_campaigns(id) ON DELETE SET NULL,
  provider_message_id  TEXT, -- Gupshup messageId / gsId
  wamid                TEXT, -- WhatsApp Message ID returned in DLR webhooks
  idempotency_key      TEXT,
  direction            wa_message_direction NOT NULL,
  message_type         wa_message_type NOT NULL DEFAULT 'text',
  status               wa_message_status NOT NULL DEFAULT 'queued',
  customer_phone       TEXT NOT NULL,
  body_text            TEXT,
  media_url            TEXT,
  media_mime_type      TEXT,
  media_filename       TEXT,
  template_params      JSONB,
  raw_payload          JSONB NOT NULL DEFAULT '{}',
  is_window_message    BOOLEAN NOT NULL DEFAULT FALSE,
  failure_code         TEXT,
  failure_reason       TEXT,
  sent_at              TIMESTAMPTZ,
  delivered_at         TIMESTAMPTZ,
  read_at              TIMESTAMPTZ,
  failed_at            TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_wa_msg_provider_id
  ON whatsapp_messages(account_id, provider_message_id)
  WHERE provider_message_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_wa_msg_wamid
  ON whatsapp_messages(account_id, wamid)
  WHERE wamid IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_wa_msg_idempotency
  ON whatsapp_messages(organization_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_wa_msg_conv_created ON whatsapp_messages(conversation_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_wa_msg_org_created ON whatsapp_messages(organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wa_msg_lead_created ON whatsapp_messages(lead_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wa_msg_employee_created ON whatsapp_messages(employee_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wa_msg_campaign ON whatsapp_messages(campaign_id);
CREATE INDEX IF NOT EXISTS idx_wa_msg_org_dir_status ON whatsapp_messages(organization_id, direction, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wa_msg_org_phone_created ON whatsapp_messages(organization_id, customer_phone, created_at DESC);

CREATE TRIGGER trg_wa_messages_updated_at
  BEFORE UPDATE ON whatsapp_messages
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 9. WHATSAPP MESSAGE EVENTS (Immutable Delivery/Status Log)
-- Never overwrites history when status progresses.
-- ============================================================
CREATE TABLE IF NOT EXISTS whatsapp_message_events (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id     UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  message_id          UUID REFERENCES whatsapp_messages(id) ON DELETE CASCADE,
  provider_message_id TEXT,
  wamid               TEXT,
  event_type          TEXT NOT NULL,
  event_timestamp     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  error_code          TEXT,
  error_reason        TEXT,
  raw_payload         JSONB NOT NULL DEFAULT '{}',
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wa_msg_events_msg ON whatsapp_message_events(message_id, event_timestamp ASC);
CREATE INDEX IF NOT EXISTS idx_wa_msg_events_org ON whatsapp_message_events(organization_id, created_at DESC);

-- ============================================================
-- 10. WHATSAPP CAMPAIGN RECIPIENTS
-- Duplicate prevention via UNIQUE (campaign_id, customer_phone).
-- ============================================================
CREATE TABLE IF NOT EXISTS whatsapp_campaign_recipients (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id     UUID NOT NULL REFERENCES whatsapp_campaigns(id) ON DELETE CASCADE,
  lead_id         UUID REFERENCES leads(id) ON DELETE SET NULL,
  branch_id       UUID REFERENCES branches(id) ON DELETE SET NULL,
  assigned_to     UUID REFERENCES profiles(id) ON DELETE SET NULL,
  customer_phone  TEXT NOT NULL,
  customer_name   TEXT,
  resolved_params JSONB NOT NULL DEFAULT '[]',
  status          wa_recipient_status NOT NULL DEFAULT 'pending',
  message_id      UUID REFERENCES whatsapp_messages(id) ON DELETE SET NULL,
  attempt_count   INT NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts    INT NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 10),
  next_retry_at   TIMESTAMPTZ,
  error_message   TEXT,
  queued_at       TIMESTAMPTZ,
  sent_at         TIMESTAMPTZ,
  delivered_at    TIMESTAMPTZ,
  read_at         TIMESTAMPTZ,
  replied_at      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_wa_campaign_recipient_phone UNIQUE (campaign_id, customer_phone)
);

CREATE INDEX IF NOT EXISTS idx_wa_camp_rec_campaign_status ON whatsapp_campaign_recipients(campaign_id, status);
CREATE INDEX IF NOT EXISTS idx_wa_camp_rec_queue ON whatsapp_campaign_recipients(status, next_retry_at)
  WHERE status IN ('pending', 'queued');
CREATE INDEX IF NOT EXISTS idx_wa_camp_rec_phone ON whatsapp_campaign_recipients(organization_id, customer_phone);

CREATE TRIGGER trg_wa_campaign_recipients_updated_at
  BEFORE UPDATE ON whatsapp_campaign_recipients
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 11. WHATSAPP WEBHOOK EVENTS (Idempotency Store)
-- ============================================================
CREATE TABLE IF NOT EXISTS whatsapp_webhook_events (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id  UUID REFERENCES organizations(id) ON DELETE CASCADE,
  account_id       UUID REFERENCES whatsapp_accounts(id) ON DELETE CASCADE,
  event_key        TEXT NOT NULL UNIQUE,
  event_type       TEXT NOT NULL,
  app_name         TEXT,
  processed        BOOLEAN NOT NULL DEFAULT FALSE,
  processing_error TEXT,
  raw_payload      JSONB NOT NULL DEFAULT '{}',
  received_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at     TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_wa_webhook_events_org ON whatsapp_webhook_events(organization_id, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_wa_webhook_events_processed ON whatsapp_webhook_events(processed, received_at DESC);

-- ============================================================
-- 12. WHATSAPP EMPLOYEE QUOTAS (Internal CRM Controls)
-- Completely separate from Meta account-level limits.
-- NULL daily_unique_lead_limit = no internal quota cap configured.
-- ============================================================
CREATE TABLE IF NOT EXISTS whatsapp_employee_quotas (
  id                       UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id          UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  profile_id               UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  daily_unique_lead_limit  INT CHECK (daily_unique_lead_limit IS NULL OR daily_unique_lead_limit >= 0),
  can_send_individual      BOOLEAN NOT NULL DEFAULT TRUE,
  can_send_campaigns       BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by               UUID REFERENCES profiles(id) ON DELETE SET NULL,
  notes                    TEXT,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_wa_quota_org_profile UNIQUE (organization_id, profile_id)
);

CREATE INDEX IF NOT EXISTS idx_wa_quotas_org ON whatsapp_employee_quotas(organization_id);

CREATE TRIGGER trg_wa_employee_quotas_updated_at
  BEFORE UPDATE ON whatsapp_employee_quotas
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 13. WHATSAPP SUPPRESSION LIST (Opt-Out Handling)
-- Records only explicit opt-outs (never fabricates opt-ins).
-- ============================================================
CREATE TABLE IF NOT EXISTS whatsapp_suppression_list (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id   UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  phone             TEXT NOT NULL,
  reason            TEXT,
  source            TEXT NOT NULL DEFAULT 'inbound_keyword'
                    CHECK (source IN ('inbound_keyword', 'manual_admin', 'provider_opt_out')),
  source_message_id UUID REFERENCES whatsapp_messages(id) ON DELETE SET NULL,
  suppressed_by     UUID REFERENCES profiles(id) ON DELETE SET NULL,
  is_active         BOOLEAN NOT NULL DEFAULT TRUE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_wa_suppression_org_phone UNIQUE (organization_id, phone)
);

CREATE INDEX IF NOT EXISTS idx_wa_suppression_active ON whatsapp_suppression_list(organization_id, phone)
  WHERE is_active = TRUE;

CREATE TRIGGER trg_wa_suppression_updated_at
  BEFORE UPDATE ON whatsapp_suppression_list
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 14. WHATSAPP UNMATCHED CONTACTS
-- Handles inbound messages whose phone does not match an existing lead
-- without silently creating duplicate or misassigned leads.
-- ============================================================
CREATE TABLE IF NOT EXISTS whatsapp_unmatched_contacts (
  id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id       UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  account_id            UUID NOT NULL REFERENCES whatsapp_accounts(id) ON DELETE CASCADE,
  conversation_id       UUID REFERENCES whatsapp_conversations(id) ON DELETE CASCADE,
  phone                 TEXT NOT NULL,
  sender_name           TEXT,
  first_message_preview TEXT,
  status                wa_unmatched_status NOT NULL DEFAULT 'pending',
  linked_lead_id        UUID REFERENCES leads(id) ON DELETE SET NULL,
  resolved_by           UUID REFERENCES profiles(id) ON DELETE SET NULL,
  resolved_at           TIMESTAMPTZ,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_wa_unmatched_account_phone UNIQUE (account_id, phone)
);

CREATE INDEX IF NOT EXISTS idx_wa_unmatched_org_status ON whatsapp_unmatched_contacts(organization_id, status);

CREATE TRIGGER trg_wa_unmatched_updated_at
  BEFORE UPDATE ON whatsapp_unmatched_contacts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 15. AUDIT LOG TRIGGERS
-- ============================================================
DROP TRIGGER IF EXISTS trg_audit_wa_accounts ON whatsapp_accounts;
CREATE TRIGGER trg_audit_wa_accounts
  AFTER INSERT OR UPDATE OR DELETE ON whatsapp_accounts
  FOR EACH ROW EXECUTE FUNCTION audit_trigger_fn();

DROP TRIGGER IF EXISTS trg_audit_wa_templates ON whatsapp_templates;
CREATE TRIGGER trg_audit_wa_templates
  AFTER INSERT OR UPDATE OR DELETE ON whatsapp_templates
  FOR EACH ROW EXECUTE FUNCTION audit_trigger_fn();

DROP TRIGGER IF EXISTS trg_audit_wa_campaigns ON whatsapp_campaigns;
CREATE TRIGGER trg_audit_wa_campaigns
  AFTER INSERT OR UPDATE OR DELETE ON whatsapp_campaigns
  FOR EACH ROW EXECUTE FUNCTION audit_trigger_fn();

DROP TRIGGER IF EXISTS trg_audit_wa_quotas ON whatsapp_employee_quotas;
CREATE TRIGGER trg_audit_wa_quotas
  AFTER INSERT OR UPDATE OR DELETE ON whatsapp_employee_quotas
  FOR EACH ROW EXECUTE FUNCTION audit_trigger_fn();

DROP TRIGGER IF EXISTS trg_audit_wa_suppression ON whatsapp_suppression_list;
CREATE TRIGGER trg_audit_wa_suppression
  AFTER INSERT OR UPDATE OR DELETE ON whatsapp_suppression_list
  FOR EACH ROW EXECUTE FUNCTION audit_trigger_fn();

-- ============================================================
-- 16. SUPABASE REALTIME PUBLICATION
-- ============================================================
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE whatsapp_conversations;
    EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE whatsapp_messages;
    EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE whatsapp_campaigns;
    EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END $$;

-- ============================================================
-- 17. CAMPAIGN COUNTER REFRESH HELPER
-- ============================================================
CREATE OR REPLACE FUNCTION refresh_whatsapp_campaign_counts(p_campaign_id UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_counts RECORD;
  v_current_status wa_campaign_status;
BEGIN
  SELECT status INTO v_current_status FROM whatsapp_campaigns WHERE id = p_campaign_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT
    COUNT(*) FILTER (WHERE status IN ('sent', 'delivered', 'read')) AS sent_cnt,
    COUNT(*) FILTER (WHERE status IN ('delivered', 'read'))         AS delivered_cnt,
    COUNT(*) FILTER (WHERE status = 'read')                         AS read_cnt,
    COUNT(*) FILTER (WHERE status = 'failed')                       AS failed_cnt,
    COUNT(*) FILTER (WHERE replied_at IS NOT NULL)                  AS reply_cnt,
    COUNT(*) FILTER (WHERE status IN ('pending', 'queued'))         AS open_cnt,
    COUNT(*) FILTER (WHERE status = 'skipped_invalid')              AS invalid_cnt,
    COUNT(*) FILTER (WHERE status = 'skipped_suppressed')           AS suppressed_cnt,
    COUNT(*) FILTER (WHERE status IN ('skipped_restricted', 'skipped_quota', 'skipped_duplicate')) AS restricted_cnt
  INTO v_counts
  FROM whatsapp_campaign_recipients
  WHERE campaign_id = p_campaign_id;

  UPDATE whatsapp_campaigns
  SET
    sent_count       = COALESCE(v_counts.sent_cnt, 0),
    delivered_count  = COALESCE(v_counts.delivered_cnt, 0),
    read_count       = COALESCE(v_counts.read_cnt, 0),
    failed_count     = COALESCE(v_counts.failed_cnt, 0),
    reply_count      = COALESCE(v_counts.reply_cnt, 0),
    invalid_count    = COALESCE(v_counts.invalid_cnt, 0),
    suppressed_count = COALESCE(v_counts.suppressed_cnt, 0),
    restricted_count = COALESCE(v_counts.restricted_cnt, 0),
    status = CASE
      WHEN v_current_status IN ('processing', 'queued') AND COALESCE(v_counts.open_cnt, 0) = 0 THEN
        CASE WHEN COALESCE(v_counts.sent_cnt, 0) = 0 AND COALESCE(v_counts.failed_cnt, 0) > 0
             THEN 'failed'::wa_campaign_status
             ELSE 'completed'::wa_campaign_status
        END
      ELSE v_current_status
    END,
    completed_at = CASE
      WHEN v_current_status IN ('processing', 'queued') AND COALESCE(v_counts.open_cnt, 0) = 0
        THEN COALESCE(completed_at, NOW())
      ELSE completed_at
    END
  WHERE id = p_campaign_id;
END;
$$;

-- ============================================================
-- 18. WHATSAPP DASHBOARD & ANALYTICS RPCs
-- Strictly enforces role & org/branch isolation.
-- Separates unique leads contacted from total messages sent.
-- ============================================================

CREATE OR REPLACE FUNCTION get_whatsapp_usage_today(
  p_org_id UUID,
  p_profile_id UUID DEFAULT NULL
)
RETURNS JSON
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_today_start TIMESTAMPTZ := date_trunc('day', NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
  v_caller_role user_role := get_my_role();
  v_caller_org  UUID := get_my_org_id();
  v_is_service  BOOLEAN := (current_setting('request.jwt.claim.role', true) = 'service_role');
  v_account_limit INT;
  v_org_unique INT;
  v_emp_unique INT;
  v_emp_messages INT;
  v_emp_limit INT;
  v_can_individual BOOLEAN;
  v_can_campaigns BOOLEAN;
BEGIN
  IF NOT v_is_service THEN
    IF auth.uid() IS NULL OR p_org_id <> v_caller_org THEN
      RAISE EXCEPTION 'UNAUTHORIZED: Invalid organization scope';
    END IF;
    IF v_caller_role = 'lead_executive' AND p_profile_id IS DISTINCT FROM auth.uid() THEN
      p_profile_id := auth.uid();
    END IF;
  END IF;

  SELECT daily_unique_recipient_limit INTO v_account_limit
  FROM whatsapp_accounts
  WHERE organization_id = p_org_id AND is_active = TRUE
  LIMIT 1;

  SELECT COUNT(DISTINCT customer_phone)::INT INTO v_org_unique
  FROM whatsapp_messages
  WHERE organization_id = p_org_id
    AND direction = 'outgoing'
    AND status <> 'failed'
    AND created_at >= v_today_start;

  IF p_profile_id IS NOT NULL THEN
    SELECT
      COUNT(DISTINCT customer_phone)::INT,
      COUNT(*)::INT
    INTO v_emp_unique, v_emp_messages
    FROM whatsapp_messages
    WHERE organization_id = p_org_id
      AND employee_id = p_profile_id
      AND direction = 'outgoing'
      AND created_at >= v_today_start;

    SELECT daily_unique_lead_limit, can_send_individual, can_send_campaigns
    INTO v_emp_limit, v_can_individual, v_can_campaigns
    FROM whatsapp_employee_quotas
    WHERE organization_id = p_org_id AND profile_id = p_profile_id;
  END IF;

  RETURN json_build_object(
    'org_unique_recipients_today', COALESCE(v_org_unique, 0),
    'account_daily_limit', v_account_limit,
    'account_remaining', CASE
      WHEN v_account_limit IS NULL THEN NULL
      ELSE GREATEST(v_account_limit - COALESCE(v_org_unique, 0), 0)
    END,
    'employee_unique_leads_today', COALESCE(v_emp_unique, 0),
    'employee_messages_today', COALESCE(v_emp_messages, 0),
    'employee_daily_limit', v_emp_limit,
    'employee_remaining', CASE
      WHEN v_emp_limit IS NULL THEN NULL
      ELSE GREATEST(v_emp_limit - COALESCE(v_emp_unique, 0), 0)
    END,
    'can_send_individual', COALESCE(v_can_individual, TRUE),
    'can_send_campaigns', COALESCE(v_can_campaigns, FALSE)
  );
END;
$$;

CREATE OR REPLACE FUNCTION analytics_whatsapp_dashboard()
RETURNS JSON
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_org_id UUID := get_my_org_id();
  v_role   user_role := get_my_role();
  v_uid    UUID := auth.uid();
  v_today  TIMESTAMPTZ := date_trunc('day', NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
  v_mgr_branches UUID[];
BEGIN
  IF v_uid IS NULL OR v_org_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Authentication required';
  END IF;

  IF v_role = 'manager' THEN
    SELECT ARRAY_AGG(id) INTO v_mgr_branches FROM branches WHERE manager_id = v_uid AND organization_id = v_org_id;
  END IF;

  RETURN (
    WITH scoped_messages AS (
      SELECT m.*
      FROM whatsapp_messages m
      WHERE m.organization_id = v_org_id
        AND (
          v_role = 'admin'
          OR (v_role = 'manager' AND m.branch_id = ANY(COALESCE(v_mgr_branches, ARRAY[]::UUID[])))
          OR (v_role = 'lead_executive' AND (
            m.employee_id = v_uid
            OR (m.lead_id IS NOT NULL AND is_lead_assigned_to_me(m.lead_id))
            OR EXISTS (
              SELECT 1 FROM whatsapp_conversations c
              WHERE c.id = m.conversation_id AND c.assigned_to = v_uid
            )
          ))
        )
    ),
    scoped_conversations AS (
      SELECT c.*
      FROM whatsapp_conversations c
      WHERE c.organization_id = v_org_id
        AND (
          v_role = 'admin'
          OR (v_role = 'manager' AND c.branch_id = ANY(COALESCE(v_mgr_branches, ARRAY[]::UUID[])))
          OR (v_role = 'lead_executive' AND (
            c.assigned_to = v_uid
            OR (c.lead_id IS NOT NULL AND is_lead_assigned_to_me(c.lead_id))
          ))
        )
    )
    SELECT json_build_object(
      'role', v_role,
      'sent_today', (SELECT COUNT(*) FROM scoped_messages WHERE direction = 'outgoing' AND created_at >= v_today),
      'incoming_today', (SELECT COUNT(*) FROM scoped_messages WHERE direction = 'incoming' AND created_at >= v_today),
      'delivered', (SELECT COUNT(*) FROM scoped_messages WHERE direction = 'outgoing' AND status IN ('delivered', 'read') AND created_at >= v_today),
      'read', (SELECT COUNT(*) FROM scoped_messages WHERE direction = 'outgoing' AND status = 'read' AND created_at >= v_today),
      'failed', (SELECT COUNT(*) FROM scoped_messages WHERE direction = 'outgoing' AND status = 'failed' AND created_at >= v_today),
      'unique_leads_contacted_today', (
        SELECT COUNT(DISTINCT COALESCE(lead_id::text, customer_phone))
        FROM scoped_messages
        WHERE direction = 'outgoing' AND created_at >= v_today
      ),
      'active_conversations', (SELECT COUNT(*) FROM scoped_conversations WHERE status IN ('open', 'pending')),
      'pending_replies', (SELECT COUNT(*) FROM scoped_conversations WHERE status IN ('open', 'pending') AND last_message_direction = 'incoming'),
      'unread_conversations', (SELECT COUNT(*) FROM scoped_conversations WHERE unread_count > 0),
      'unmatched_pending', CASE WHEN v_role = 'admin' THEN (
        SELECT COUNT(*) FROM whatsapp_unmatched_contacts WHERE organization_id = v_org_id AND status = 'pending'
      ) ELSE 0 END,
      'account_usage', get_whatsapp_usage_today(v_org_id, v_uid),
      'employee_activity', (
        SELECT COALESCE(json_agg(row_to_json(ea)), '[]'::json)
        FROM (
          SELECT
            p.id AS profile_id,
            p.full_name,
            p.role,
            COUNT(m.id) FILTER (WHERE m.direction = 'outgoing' AND m.created_at >= v_today) AS messages_today,
            COUNT(DISTINCT COALESCE(m.lead_id::text, m.customer_phone))
              FILTER (WHERE m.direction = 'outgoing' AND m.created_at >= v_today) AS unique_leads_today,
            COUNT(m.id) FILTER (WHERE m.direction = 'outgoing' AND m.status IN ('delivered', 'read') AND m.created_at >= v_today) AS delivered_today,
            COUNT(m.id) FILTER (WHERE m.direction = 'outgoing' AND m.status = 'failed' AND m.created_at >= v_today) AS failed_today,
            q.daily_unique_lead_limit
          FROM profiles p
          LEFT JOIN whatsapp_messages m ON m.employee_id = p.id AND m.organization_id = v_org_id
          LEFT JOIN whatsapp_employee_quotas q ON q.profile_id = p.id AND q.organization_id = v_org_id
          WHERE p.organization_id = v_org_id
            AND p.is_active = TRUE
            AND (
              v_role = 'admin'
              OR (v_role = 'manager' AND p.branch_id = ANY(COALESCE(v_mgr_branches, ARRAY[]::UUID[])))
              OR (v_role = 'lead_executive' AND p.id = v_uid)
            )
          GROUP BY p.id, p.full_name, p.role, q.daily_unique_lead_limit
          ORDER BY unique_leads_today DESC, messages_today DESC
        ) ea
      ),
      'daily_trend', (
        SELECT COALESCE(json_agg(row_to_json(dt) ORDER BY dt.day ASC), '[]'::json)
        FROM (
          SELECT
            gs::date::text AS day,
            COUNT(m.id) FILTER (WHERE m.direction = 'outgoing') AS outgoing,
            COUNT(m.id) FILTER (WHERE m.direction = 'incoming') AS incoming,
            COUNT(DISTINCT COALESCE(m.lead_id::text, m.customer_phone))
              FILTER (WHERE m.direction = 'outgoing') AS unique_leads
          FROM generate_series(
            (NOW() - INTERVAL '6 days')::date,
            NOW()::date,
            INTERVAL '1 day'
          ) gs
          LEFT JOIN scoped_messages m ON m.created_at::date = gs::date
          GROUP BY gs::date
        ) dt
      ),
      'recent_conversations', (
        SELECT COALESCE(json_agg(row_to_json(rc)), '[]'::json)
        FROM (
          SELECT
            c.id,
            c.customer_phone,
            COALESCE(l.full_name, c.customer_name, c.customer_phone) AS display_name,
            c.last_message_preview,
            c.last_message_direction,
            c.last_message_at,
            c.status,
            c.unread_count,
            p.full_name AS assigned_name,
            c.service_window_expires_at
          FROM scoped_conversations c
          LEFT JOIN leads l ON l.id = c.lead_id
          LEFT JOIN profiles p ON p.id = c.assigned_to
          ORDER BY c.last_message_at DESC NULLS LAST
          LIMIT 8
        ) rc
      )
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION analytics_whatsapp_report(
  p_from TIMESTAMPTZ DEFAULT NOW() - INTERVAL '30 days',
  p_to   TIMESTAMPTZ DEFAULT NOW()
)
RETURNS JSON
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_org_id UUID := get_my_org_id();
  v_role   user_role := get_my_role();
  v_uid    UUID := auth.uid();
  v_mgr_branches UUID[];
BEGIN
  IF v_uid IS NULL OR v_org_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Authentication required';
  END IF;

  IF v_role = 'manager' THEN
    SELECT ARRAY_AGG(id) INTO v_mgr_branches FROM branches WHERE manager_id = v_uid AND organization_id = v_org_id;
  END IF;

  RETURN (
    WITH scoped_messages AS (
      SELECT m.*
      FROM whatsapp_messages m
      WHERE m.organization_id = v_org_id
        AND m.created_at BETWEEN p_from AND p_to
        AND (
          v_role = 'admin'
          OR (v_role = 'manager' AND m.branch_id = ANY(COALESCE(v_mgr_branches, ARRAY[]::UUID[])))
          OR (v_role = 'lead_executive' AND (
            m.employee_id = v_uid
            OR (m.lead_id IS NOT NULL AND is_lead_assigned_to_me(m.lead_id))
          ))
        )
    ),
    scoped_conversations AS (
      SELECT c.*
      FROM whatsapp_conversations c
      WHERE c.organization_id = v_org_id
        AND c.created_at BETWEEN p_from AND p_to
        AND (
          v_role = 'admin'
          OR (v_role = 'manager' AND c.branch_id = ANY(COALESCE(v_mgr_branches, ARRAY[]::UUID[])))
          OR (v_role = 'lead_executive' AND (
            c.assigned_to = v_uid
            OR (c.lead_id IS NOT NULL AND is_lead_assigned_to_me(c.lead_id))
          ))
        )
    ),
    totals AS (
      SELECT
        COUNT(*) FILTER (WHERE direction = 'outgoing') AS total_outgoing,
        COUNT(*) FILTER (WHERE direction = 'incoming') AS total_incoming,
        COUNT(DISTINCT COALESCE(lead_id::text, customer_phone)) FILTER (WHERE direction = 'outgoing') AS unique_leads_contacted,
        COUNT(DISTINCT COALESCE(lead_id::text, customer_phone)) FILTER (WHERE direction = 'incoming') AS unique_leads_replied,
        COUNT(*) FILTER (WHERE direction = 'outgoing' AND status IN ('delivered', 'read')) AS delivered,
        COUNT(*) FILTER (WHERE direction = 'outgoing' AND status = 'read') AS read_cnt,
        COUNT(*) FILTER (WHERE direction = 'outgoing' AND status = 'failed') AS failed,
        COUNT(*) FILTER (WHERE direction = 'outgoing' AND status = 'sent') AS sent_only
      FROM scoped_messages
    )
    SELECT json_build_object(
      'period', json_build_object('from', p_from, 'to', p_to),
      'role', v_role,
      'summary', (
        SELECT json_build_object(
          'total_outgoing', total_outgoing,
          'total_incoming', total_incoming,
          'unique_leads_contacted', unique_leads_contacted,
          'unique_leads_replied', unique_leads_replied,
          'delivered', delivered,
          'read', read_cnt,
          'failed', failed,
          'sent_only', sent_only,
          'delivery_rate', CASE WHEN total_outgoing = 0 THEN 0 ELSE ROUND((delivered::NUMERIC / total_outgoing) * 100, 1) END,
          'read_rate', CASE WHEN delivered = 0 THEN 0 ELSE ROUND((read_cnt::NUMERIC / delivered) * 100, 1) END,
          'failure_rate', CASE WHEN total_outgoing = 0 THEN 0 ELSE ROUND((failed::NUMERIC / total_outgoing) * 100, 1) END,
          'reply_rate', CASE WHEN unique_leads_contacted = 0 THEN 0 ELSE ROUND((unique_leads_replied::NUMERIC / unique_leads_contacted) * 100, 1) END,
          'template_initiated', (SELECT COUNT(*) FROM scoped_conversations WHERE initiation_type = 'business_template'),
          'customer_initiated', (SELECT COUNT(*) FROM scoped_conversations WHERE initiation_type = 'customer'),
          'follow_ups_from_conversations', (
            SELECT COUNT(DISTINCT fu.id)
            FROM follow_ups fu
            JOIN whatsapp_conversations c ON c.lead_id = fu.lead_id AND c.organization_id = fu.organization_id
            WHERE fu.organization_id = v_org_id
              AND fu.created_at BETWEEN p_from AND p_to
              AND (
                v_role = 'admin'
                OR (v_role = 'manager' AND c.branch_id = ANY(COALESCE(v_mgr_branches, ARRAY[]::UUID[])))
                OR (v_role = 'lead_executive' AND fu.created_by = v_uid)
              )
          )
        )
        FROM totals
      ),
      'daily_series', (
        SELECT COALESCE(json_agg(row_to_json(ds) ORDER BY ds.day ASC), '[]'::json)
        FROM (
          SELECT
            m.created_at::date::text AS day,
            COUNT(*) FILTER (WHERE m.direction = 'outgoing') AS outgoing,
            COUNT(*) FILTER (WHERE m.direction = 'incoming') AS incoming,
            COUNT(DISTINCT COALESCE(m.lead_id::text, m.customer_phone)) FILTER (WHERE m.direction = 'outgoing') AS unique_leads,
            COUNT(*) FILTER (WHERE m.direction = 'outgoing' AND m.status = 'failed') AS failed
          FROM scoped_messages m
          GROUP BY m.created_at::date
        ) ds
      ),
      'by_employee', (
        SELECT COALESCE(json_agg(row_to_json(be)), '[]'::json)
        FROM (
          SELECT
            p.id AS profile_id,
            p.full_name,
            b.name AS branch_name,
            COUNT(m.id) FILTER (WHERE m.direction = 'outgoing') AS total_outgoing,
            COUNT(DISTINCT COALESCE(m.lead_id::text, m.customer_phone)) FILTER (WHERE m.direction = 'outgoing') AS unique_leads,
            COUNT(m.id) FILTER (WHERE m.direction = 'outgoing' AND m.status IN ('delivered', 'read')) AS delivered,
            COUNT(m.id) FILTER (WHERE m.direction = 'outgoing' AND m.status = 'read') AS read_cnt,
            COUNT(m.id) FILTER (WHERE m.direction = 'outgoing' AND m.status = 'failed') AS failed,
            COUNT(DISTINCT m.conversation_id) FILTER (WHERE m.direction = 'incoming') AS replied_conversations,
            CASE WHEN COUNT(m.id) FILTER (WHERE m.direction = 'outgoing') = 0 THEN 0
                 ELSE ROUND((COUNT(m.id) FILTER (WHERE m.direction = 'outgoing' AND m.status IN ('delivered', 'read'))::NUMERIC /
                             COUNT(m.id) FILTER (WHERE m.direction = 'outgoing')) * 100, 1) END AS delivery_rate
          FROM profiles p
          LEFT JOIN branches b ON b.id = p.branch_id
          LEFT JOIN scoped_messages m ON m.employee_id = p.id
          WHERE p.organization_id = v_org_id
            AND p.is_active = TRUE
            AND (
              v_role = 'admin'
              OR (v_role = 'manager' AND p.branch_id = ANY(COALESCE(v_mgr_branches, ARRAY[]::UUID[])))
              OR (v_role = 'lead_executive' AND p.id = v_uid)
            )
          GROUP BY p.id, p.full_name, b.name
          ORDER BY unique_leads DESC, total_outgoing DESC
        ) be
      ),
      'by_branch', CASE WHEN v_role = 'admin' THEN (
        SELECT COALESCE(json_agg(row_to_json(bb)), '[]'::json)
        FROM (
          SELECT
            br.id AS branch_id,
            br.name AS branch_name,
            COUNT(m.id) FILTER (WHERE m.direction = 'outgoing') AS total_outgoing,
            COUNT(m.id) FILTER (WHERE m.direction = 'incoming') AS total_incoming,
            COUNT(DISTINCT COALESCE(m.lead_id::text, m.customer_phone)) FILTER (WHERE m.direction = 'outgoing') AS unique_leads,
            COUNT(m.id) FILTER (WHERE m.direction = 'outgoing' AND m.status IN ('delivered', 'read')) AS delivered,
            COUNT(m.id) FILTER (WHERE m.direction = 'outgoing' AND m.status = 'failed') AS failed
          FROM branches br
          LEFT JOIN scoped_messages m ON m.branch_id = br.id
          WHERE br.organization_id = v_org_id
          GROUP BY br.id, br.name
          ORDER BY unique_leads DESC, total_outgoing DESC
        ) bb
      ) ELSE '[]'::json END,
      'campaigns', CASE WHEN v_role IN ('admin', 'manager') THEN (
        SELECT COALESCE(json_agg(row_to_json(cp)), '[]'::json)
        FROM (
          SELECT
            c.id,
            c.name,
            c.status,
            c.total_selected,
            c.sent_count,
            c.delivered_count,
            c.read_count,
            c.failed_count,
            c.reply_count,
            c.created_at
          FROM whatsapp_campaigns c
          WHERE c.organization_id = v_org_id
            AND c.created_at BETWEEN p_from AND p_to
            AND (
              v_role = 'admin'
              OR (v_role = 'manager' AND c.branch_id = ANY(COALESCE(v_mgr_branches, ARRAY[]::UUID[])))
            )
          ORDER BY c.created_at DESC
          LIMIT 20
        ) cp
      ) ELSE '[]'::json END,
      'account_usage', get_whatsapp_usage_today(v_org_id, v_uid)
    )
  );
END;
$$;

-- Helper: Mark a conversation read safely (resets unread_count only)
CREATE OR REPLACE FUNCTION mark_whatsapp_conversation_read(p_conversation_id UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_conv whatsapp_conversations%ROWTYPE;
  v_role user_role := get_my_role();
  v_org  UUID := get_my_org_id();
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Authentication required';
  END IF;

  SELECT * INTO v_conv FROM whatsapp_conversations WHERE id = p_conversation_id;
  IF NOT FOUND OR v_conv.organization_id <> v_org THEN
    RAISE EXCEPTION 'Conversation not found';
  END IF;

  IF v_role = 'manager' AND NOT EXISTS (
    SELECT 1 FROM branches b WHERE b.id = v_conv.branch_id AND b.manager_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Conversation outside your branch';
  END IF;

  IF v_role = 'lead_executive'
     AND v_conv.assigned_to IS DISTINCT FROM auth.uid()
     AND NOT (v_conv.lead_id IS NOT NULL AND is_lead_assigned_to_me(v_conv.lead_id))
  THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Conversation not assigned to you';
  END IF;

  UPDATE whatsapp_conversations SET unread_count = 0 WHERE id = p_conversation_id;
END;
$$;

-- Link an unmatched contact conversation to an existing CRM lead (admin only)
CREATE OR REPLACE FUNCTION link_unmatched_whatsapp_contact(
  p_unmatched_id UUID,
  p_lead_id UUID
)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_unmatched whatsapp_unmatched_contacts%ROWTYPE;
  v_lead leads%ROWTYPE;
  v_active_assignee UUID;
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Admin access required';
  END IF;

  SELECT * INTO v_unmatched FROM whatsapp_unmatched_contacts WHERE id = p_unmatched_id;
  IF NOT FOUND OR v_unmatched.organization_id <> get_my_org_id() THEN
    RAISE EXCEPTION 'Unmatched contact not found';
  END IF;

  SELECT * INTO v_lead FROM leads WHERE id = p_lead_id AND organization_id = get_my_org_id();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lead not found';
  END IF;

  SELECT assigned_to INTO v_active_assignee
  FROM lead_assignments
  WHERE lead_id = p_lead_id AND status = 'active'
  LIMIT 1;

  UPDATE whatsapp_conversations
  SET
    lead_id = v_lead.id,
    branch_id = v_lead.branch_id,
    assigned_to = COALESCE(assigned_to, v_active_assignee),
    customer_name = COALESCE(v_lead.full_name, customer_name),
    is_unmatched = FALSE
  WHERE id = v_unmatched.conversation_id;

  UPDATE whatsapp_messages
  SET lead_id = v_lead.id, branch_id = v_lead.branch_id
  WHERE conversation_id = v_unmatched.conversation_id;

  UPDATE whatsapp_unmatched_contacts
  SET status = 'linked', linked_lead_id = v_lead.id, resolved_by = auth.uid(), resolved_at = NOW()
  WHERE id = p_unmatched_id;
END;
$$;

-- ============================================================
-- 19. GRANTS
-- ============================================================
GRANT EXECUTE ON FUNCTION normalize_whatsapp_phone(TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION refresh_whatsapp_campaign_counts(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION get_whatsapp_usage_today(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION analytics_whatsapp_dashboard() TO authenticated;
GRANT EXECUTE ON FUNCTION analytics_whatsapp_report(TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION mark_whatsapp_conversation_read(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION link_unmatched_whatsapp_contact(UUID, UUID) TO authenticated;
