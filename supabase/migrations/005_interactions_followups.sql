-- ============================================================
-- MIGRATION 005: Lead Interactions and Follow-ups
-- ============================================================
-- ASSUMPTIONS:
--   - lead_interactions is the immutable log of every touchpoint.
--   - follow_ups can be created from interactions or standalone.
--   - Overdue follow-ups are computed (due_at < NOW() and status='pending').
--   - A trigger auto-marks overdue follow_ups on query (via view) 
--     rather than a background job, keeping things serverless-friendly.
-- ============================================================

-- ============================================================
-- LEAD INTERACTIONS
-- ============================================================
CREATE TABLE lead_interactions (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  lead_id         UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  performed_by    UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  interaction_type interaction_type NOT NULL,
  call_outcome    call_outcome NOT NULL DEFAULT 'not_applicable',
  duration_seconds INT CHECK (duration_seconds >= 0),
  notes           TEXT,
  metadata        JSONB NOT NULL DEFAULT '{}',  -- recording_url, transcript, etc.
  interacted_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE lead_interactions IS
  'Immutable log of every touchpoint with a lead. One row per interaction.';
COMMENT ON COLUMN lead_interactions.metadata IS
  'Extensible JSON: e.g. {"recording_url": "...", "transcript": "...", "sentiment": "positive"}';
COMMENT ON COLUMN lead_interactions.call_outcome IS
  'Relevant for calls. Use not_applicable for emails/notes.';

-- ============================================================
-- FOLLOW-UPS
-- ============================================================
CREATE TABLE follow_ups (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  lead_id         UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  assigned_to     UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  created_by      UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  interaction_id  UUID REFERENCES lead_interactions(id) ON DELETE SET NULL,
  title           TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 500),
  notes           TEXT,
  due_at          TIMESTAMPTZ NOT NULL,
  status          follow_up_status NOT NULL DEFAULT 'pending',
  completed_at    TIMESTAMPTZ,
  cancelled_at    TIMESTAMPTZ,

  CONSTRAINT chk_followup_completed
    CHECK (
      (status = 'completed' AND completed_at IS NOT NULL) OR
      (status != 'completed' AND completed_at IS NULL)
    ),
  CONSTRAINT chk_followup_cancelled
    CHECK (
      (status = 'cancelled' AND cancelled_at IS NOT NULL) OR
      (status != 'cancelled' AND cancelled_at IS NULL)
    ),
  CONSTRAINT chk_followup_due_future
    CHECK (due_at > created_at - INTERVAL '1 minute'), -- small buffer for batch jobs

  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE follow_ups IS
  'Scheduled future actions for a lead. Linked optionally to a prior interaction.';
COMMENT ON COLUMN follow_ups.due_at IS
  'When the follow-up is due. Overdue = due_at < NOW() AND status = pending.';

-- ============================================================
-- INDEXES
-- ============================================================

-- Interactions
CREATE INDEX idx_interactions_lead_id       ON lead_interactions(lead_id);
CREATE INDEX idx_interactions_org_id        ON lead_interactions(organization_id);
CREATE INDEX idx_interactions_performed_by  ON lead_interactions(performed_by);
CREATE INDEX idx_interactions_type          ON lead_interactions(interaction_type);
CREATE INDEX idx_interactions_interacted_at ON lead_interactions(interacted_at);
-- Composite: all interactions for a lead, ordered by time
CREATE INDEX idx_interactions_lead_time
  ON lead_interactions(lead_id, interacted_at DESC);

-- Follow-ups
CREATE INDEX idx_followups_lead_id      ON follow_ups(lead_id);
CREATE INDEX idx_followups_org_id       ON follow_ups(organization_id);
CREATE INDEX idx_followups_assigned_to  ON follow_ups(assigned_to);
CREATE INDEX idx_followups_status       ON follow_ups(status);
CREATE INDEX idx_followups_due_at       ON follow_ups(due_at);
-- Composite: pending follow-ups due soon for a user
CREATE INDEX idx_followups_user_pending
  ON follow_ups(assigned_to, due_at)
  WHERE status = 'pending';
-- Composite: all follow-ups for a lead
CREATE INDEX idx_followups_lead_status
  ON follow_ups(lead_id, status);

-- ============================================================
-- TRIGGERS
-- ============================================================
CREATE TRIGGER trg_followups_updated_at
  BEFORE UPDATE ON follow_ups
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- FUNCTION: get_overdue_follow_ups (for a specific user)
-- Returns follow-ups that are past due_at and still pending.
-- Also updates their status to 'overdue' in the same call.
-- ============================================================
CREATE OR REPLACE FUNCTION mark_overdue_follow_ups()
RETURNS INT LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_count INT;
BEGIN
  UPDATE follow_ups
  SET status = 'overdue',
      updated_at = NOW()
  WHERE status = 'pending'
    AND due_at < NOW()
  ;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

COMMENT ON FUNCTION mark_overdue_follow_ups() IS
  'Called by a scheduled Edge Function (cron). Marks past-due pending follow_ups as overdue.';
