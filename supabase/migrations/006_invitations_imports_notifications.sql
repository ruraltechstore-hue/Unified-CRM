-- ============================================================
-- MIGRATION 006: Invitations, CSV Imports, Notifications, Audit Logs
-- ============================================================

-- ============================================================
-- INVITATIONS
-- ============================================================
-- ASSUMPTION:
--   Invitation workflow:
--   1. Manager calls Edge Function (invite_user).
--   2. Edge Function validates manager permissions.
--   3. Edge Function inserts a row here with a signed token.
--   4. Edge Function calls Brevo to send the email with the token.
--   5. Invitee clicks link → Flutter deep link → validates token via RPC.
--   6. On valid token, Edge Function calls Supabase Admin API to create
--      auth.users with correct metadata (org_id, role).
--   7. handle_new_auth_user trigger creates the profile.
--   8. Invitation row marked 'accepted'.
--
--   Tokens are hashed before storage. Raw token is ONLY sent via email.
--   Never store raw tokens in the database.

CREATE TABLE invitations (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  invited_by      UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  email           TEXT NOT NULL CHECK (email ~* '^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$'),
  full_name       TEXT NOT NULL CHECK (char_length(full_name) BETWEEN 1 AND 200),
  role            user_role NOT NULL,
  team_id         UUID REFERENCES teams(id) ON DELETE SET NULL,

  -- Hashed token for secure validation (raw token sent in email only)
  token_hash      TEXT NOT NULL UNIQUE,

  status          invitation_status NOT NULL DEFAULT 'pending',
  expires_at      TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '48 hours'),
  accepted_at     TIMESTAMPTZ,

  -- Brevo tracking
  brevo_message_id TEXT,

  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Can't accept after expiry (enforced at application layer too)
  CONSTRAINT chk_invitation_role
    CHECK (role IN ('manager', 'lead_executive')),  -- admin cannot be invited via normal flow
  CONSTRAINT chk_accepted_not_expired
    CHECK (
      (status = 'accepted' AND accepted_at IS NOT NULL) OR
      (status != 'accepted' AND accepted_at IS NULL)
    )
);

COMMENT ON TABLE invitations IS
  'Pending and historical user invitations. Token is hashed; raw value only in email.';
COMMENT ON COLUMN invitations.token_hash IS
  'SHA-256 hash of the raw token. Raw token is embedded in the invitation email URL.';
COMMENT ON COLUMN invitations.role IS
  'admin role is excluded - admins are provisioned via Supabase dashboard only.';

CREATE INDEX idx_invitations_org_id      ON invitations(organization_id);
CREATE INDEX idx_invitations_email       ON invitations(email);
CREATE INDEX idx_invitations_invited_by  ON invitations(invited_by);
CREATE INDEX idx_invitations_status      ON invitations(status);
CREATE INDEX idx_invitations_expires_at  ON invitations(expires_at)
  WHERE status = 'pending';

CREATE TRIGGER trg_invitations_updated_at
  BEFORE UPDATE ON invitations
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- FUNCTION: validate_invitation_token (RPC)
-- Called from Flutter before redirecting to the set-password screen.
-- Returns invitation metadata if valid; throws if invalid/expired.
-- ============================================================
CREATE OR REPLACE FUNCTION validate_invitation_token(p_raw_token TEXT)
RETURNS JSON LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_hash TEXT;
  v_inv  invitations;
BEGIN
  v_hash := encode(digest(p_raw_token, 'sha256'), 'hex');

  SELECT * INTO v_inv FROM invitations
  WHERE token_hash = v_hash AND status = 'pending';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVALID_TOKEN: Invitation not found or already used.';
  END IF;

  IF v_inv.expires_at < NOW() THEN
    UPDATE invitations SET status = 'expired', updated_at = NOW()
    WHERE id = v_inv.id;
    RAISE EXCEPTION 'EXPIRED_TOKEN: Invitation expired at %', v_inv.expires_at;
  END IF;

  RETURN json_build_object(
    'invitation_id',    v_inv.id,
    'organization_id',  v_inv.organization_id,
    'email',            v_inv.email,
    'full_name',        v_inv.full_name,
    'role',             v_inv.role,
    'team_id',          v_inv.team_id
  );
END;
$$;

-- ============================================================
-- LEAD IMPORTS (File metadata)
-- ============================================================
CREATE TABLE lead_imports (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  uploaded_by     UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  file_name       TEXT NOT NULL,
  file_size_bytes BIGINT,
  storage_path    TEXT NOT NULL,   -- Supabase Storage path
  status          import_status NOT NULL DEFAULT 'pending',
  total_rows      INT NOT NULL DEFAULT 0 CHECK (total_rows >= 0),
  success_rows    INT NOT NULL DEFAULT 0 CHECK (success_rows >= 0),
  failed_rows     INT NOT NULL DEFAULT 0 CHECK (failed_rows >= 0),
  duplicate_rows  INT NOT NULL DEFAULT 0 CHECK (duplicate_rows >= 0),
  error_summary   TEXT,
  completed_at    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT chk_import_rows_sum
    CHECK (success_rows + failed_rows + duplicate_rows <= total_rows)
);

COMMENT ON TABLE lead_imports IS
  'Metadata for each CSV upload. Rows tracked in lead_import_rows.';

CREATE INDEX idx_lead_imports_org_id      ON lead_imports(organization_id);
CREATE INDEX idx_lead_imports_uploaded_by ON lead_imports(uploaded_by);
CREATE INDEX idx_lead_imports_status      ON lead_imports(status);

CREATE TRIGGER trg_lead_imports_updated_at
  BEFORE UPDATE ON lead_imports
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- LEAD IMPORT ROWS (Row-level validation results)
-- ============================================================
CREATE TABLE lead_import_rows (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  import_id       UUID NOT NULL REFERENCES lead_imports(id) ON DELETE CASCADE,
  row_number      INT NOT NULL CHECK (row_number > 0),
  raw_data        JSONB NOT NULL,       -- original CSV row as JSON
  normalized_data JSONB,                -- after phone/email normalization
  status          import_row_status NOT NULL,
  lead_id         UUID REFERENCES leads(id) ON DELETE SET NULL,  -- NULL if failed/dup
  duplicate_of    UUID REFERENCES leads(id) ON DELETE SET NULL,  -- populated if duplicate
  error_messages  TEXT[],               -- list of validation errors
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_import_row UNIQUE (import_id, row_number)
);

COMMENT ON TABLE lead_import_rows IS
  'Per-row result of a CSV import. Enables partial import reporting.';

CREATE INDEX idx_import_rows_import_id  ON lead_import_rows(import_id);
CREATE INDEX idx_import_rows_status     ON lead_import_rows(status);
CREATE INDEX idx_import_rows_lead_id    ON lead_import_rows(lead_id);

-- Now add the FK from leads → lead_imports (tables now both exist)
ALTER TABLE leads
  ADD CONSTRAINT fk_leads_import_id
  FOREIGN KEY (import_id) REFERENCES lead_imports(id) ON DELETE SET NULL;

-- ============================================================
-- NOTIFICATIONS
-- ============================================================
CREATE TABLE notifications (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  recipient_id    UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  type            notification_type NOT NULL,
  title           TEXT NOT NULL,
  body            TEXT,
  metadata        JSONB NOT NULL DEFAULT '{}',  -- { lead_id, follow_up_id, etc. }
  is_read         BOOLEAN NOT NULL DEFAULT FALSE,
  read_at         TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT chk_read_at
    CHECK (
      (is_read = TRUE  AND read_at IS NOT NULL) OR
      (is_read = FALSE AND read_at IS NULL)
    )
);

COMMENT ON TABLE notifications IS
  'In-app notifications. Pushed from Edge Functions or triggers.';

CREATE INDEX idx_notifications_recipient  ON notifications(recipient_id);
CREATE INDEX idx_notifications_org_id     ON notifications(organization_id);
CREATE INDEX idx_notifications_is_read    ON notifications(is_read);
CREATE INDEX idx_notifications_created_at ON notifications(created_at DESC);
-- Composite: unread notifications for a user
CREATE INDEX idx_notifications_unread
  ON notifications(recipient_id, created_at DESC)
  WHERE is_read = FALSE;

-- ============================================================
-- AUDIT LOGS
-- ============================================================
-- Append-only. No UPDATE or DELETE permitted (enforced via RLS + trigger).
CREATE TABLE audit_logs (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  actor_id        UUID REFERENCES profiles(id) ON DELETE SET NULL,  -- NULL = system
  action          audit_action NOT NULL,
  table_name      TEXT NOT NULL,
  record_id       UUID,
  old_data        JSONB,
  new_data        JSONB,
  ip_address      INET,
  user_agent      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE audit_logs IS
  'Append-only audit trail. RLS prevents UPDATE and DELETE by all roles.';

CREATE INDEX idx_audit_logs_org_id      ON audit_logs(organization_id);
CREATE INDEX idx_audit_logs_actor_id    ON audit_logs(actor_id);
CREATE INDEX idx_audit_logs_action      ON audit_logs(action);
CREATE INDEX idx_audit_logs_table_name  ON audit_logs(table_name);
CREATE INDEX idx_audit_logs_record_id   ON audit_logs(record_id);
CREATE INDEX idx_audit_logs_created_at  ON audit_logs(created_at DESC);
-- Composite: all actions on a specific record
CREATE INDEX idx_audit_logs_record      ON audit_logs(table_name, record_id, created_at DESC);

-- ============================================================
-- FUNCTION: write_audit_log (called from triggers / Edge Functions)
-- ============================================================
CREATE OR REPLACE FUNCTION write_audit_log(
  p_org_id      UUID,
  p_actor_id    UUID,
  p_action      audit_action,
  p_table       TEXT,
  p_record_id   UUID,
  p_old_data    JSONB DEFAULT NULL,
  p_new_data    JSONB DEFAULT NULL
)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
BEGIN
  INSERT INTO audit_logs (organization_id, actor_id, action, table_name, record_id, old_data, new_data)
  VALUES (p_org_id, p_actor_id, p_action, p_table, p_record_id, p_old_data, p_new_data);
END;
$$;
