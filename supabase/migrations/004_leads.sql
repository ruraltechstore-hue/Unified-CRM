-- ============================================================
-- MIGRATION 004: Leads, Assignments, Status History
-- ============================================================
-- ASSUMPTIONS:
--   - One lead has ONE active assignment at a time (enforced by
--     partial unique index on lead_assignments).
--   - Historical assignments are preserved (status transitions
--     to 'reassigned' or 'unassigned', not deleted).
--   - Status changes are fully audited in lead_status_history.
--   - Duplicate detection is based on (phone OR email) within
--     the same organization.
--   - Archiving sets archived_at; does NOT delete the row.
-- ============================================================

-- ============================================================
-- LEADS
-- ============================================================
CREATE TABLE leads (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,

  -- Core contact info
  full_name       TEXT NOT NULL CHECK (char_length(full_name) BETWEEN 1 AND 200),
  phone           TEXT CHECK (phone ~ '^\+?[0-9\s\-\(\)]{7,20}$'),
  email           TEXT CHECK (email ~* '^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$'),
  company_name    TEXT,
  location        TEXT,

  -- Classification
  source          lead_source NOT NULL DEFAULT 'manual',
  category        TEXT,  -- flexible label e.g. "B2B", "Enterprise", "SMB"
  status          lead_status NOT NULL DEFAULT 'new',
  priority        lead_priority NOT NULL DEFAULT 'medium',

  -- Notes (general; detailed interactions go in lead_interactions)
  notes           TEXT,

  -- Tracking
  created_by      UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  import_id       UUID,  -- FK set in migration 006 after lead_imports table exists

  -- Lifecycle
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  archived_at     TIMESTAMPTZ,

  -- At least one contact method required
  CONSTRAINT chk_lead_contact_method CHECK (
    phone IS NOT NULL OR email IS NOT NULL
  )
);

COMMENT ON TABLE leads IS
  'Central lead entity. One active assignment at a time (see lead_assignments).';
COMMENT ON COLUMN leads.source IS
  'How the lead entered the system. csv_import populated automatically.';
COMMENT ON COLUMN leads.archived_at IS
  'Soft delete. NULL = active. Set to NOW() to archive.';
COMMENT ON COLUMN leads.category IS
  'Freeform label for business-specific categorization.';

-- ============================================================
-- LEAD ASSIGNMENTS
-- ============================================================
-- Tracks which lead_executive is currently responsible for a lead.
-- Only ONE active assignment per lead at any time.
CREATE TABLE lead_assignments (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  lead_id         UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  assigned_to     UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  assigned_by     UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  team_id         UUID REFERENCES teams(id) ON DELETE SET NULL,
  status          assignment_status NOT NULL DEFAULT 'active',
  notes           TEXT,
  assigned_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at        TIMESTAMPTZ,

  CONSTRAINT chk_assignment_ended
    CHECK (
      (status = 'active'     AND ended_at IS NULL) OR
      (status != 'active'    AND ended_at IS NOT NULL)
    )
);

COMMENT ON TABLE lead_assignments IS
  'One active row per lead. History preserved by status transitions.';

-- Enforce only ONE active assignment per lead
CREATE UNIQUE INDEX uq_active_lead_assignment
  ON lead_assignments(lead_id)
  WHERE status = 'active';

-- ============================================================
-- LEAD STATUS HISTORY
-- ============================================================
CREATE TABLE lead_status_history (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  lead_id         UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  changed_by      UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  old_status      lead_status,  -- NULL on first record (creation)
  new_status      lead_status NOT NULL,
  notes           TEXT,
  changed_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE lead_status_history IS
  'Immutable audit trail of every status change on a lead.';

-- ============================================================
-- INDEXES
-- ============================================================

-- Leads
CREATE INDEX idx_leads_organization_id  ON leads(organization_id);
CREATE INDEX idx_leads_status           ON leads(status);
CREATE INDEX idx_leads_priority         ON leads(priority);
CREATE INDEX idx_leads_created_by       ON leads(created_by);
CREATE INDEX idx_leads_archived_at      ON leads(archived_at);
CREATE INDEX idx_leads_import_id        ON leads(import_id);

-- Composite: org + status (most common filter combination)
CREATE INDEX idx_leads_org_status       ON leads(organization_id, status)
  WHERE archived_at IS NULL;

-- Composite: org + priority
CREATE INDEX idx_leads_org_priority     ON leads(organization_id, priority)
  WHERE archived_at IS NULL;

-- Duplicate detection: phone within org
CREATE INDEX idx_leads_org_phone        ON leads(organization_id, phone)
  WHERE phone IS NOT NULL;

-- Duplicate detection: email within org
CREATE INDEX idx_leads_org_email        ON leads(organization_id, email)
  WHERE email IS NOT NULL;

-- Trigram indexes for fuzzy name search
CREATE INDEX idx_leads_full_name_trgm   ON leads USING GIN (full_name gin_trgm_ops);
CREATE INDEX idx_leads_company_trgm     ON leads USING GIN (company_name gin_trgm_ops)
  WHERE company_name IS NOT NULL;

-- Assignments
CREATE INDEX idx_lead_assignments_lead_id     ON lead_assignments(lead_id);
CREATE INDEX idx_lead_assignments_assigned_to ON lead_assignments(assigned_to);
CREATE INDEX idx_lead_assignments_assigned_by ON lead_assignments(assigned_by);
CREATE INDEX idx_lead_assignments_team_id     ON lead_assignments(team_id);
CREATE INDEX idx_lead_assignments_status      ON lead_assignments(status);

-- Composite: all active leads for a specific executive
CREATE INDEX idx_lead_assignments_active_exec
  ON lead_assignments(assigned_to, lead_id)
  WHERE status = 'active';

-- Status history
CREATE INDEX idx_lead_status_history_lead_id    ON lead_status_history(lead_id);
CREATE INDEX idx_lead_status_history_changed_by ON lead_status_history(changed_by);
CREATE INDEX idx_lead_status_history_changed_at ON lead_status_history(changed_at);

-- ============================================================
-- TRIGGERS
-- ============================================================
CREATE TRIGGER trg_leads_updated_at
  BEFORE UPDATE ON leads
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- DUPLICATE DETECTION FUNCTION
-- Returns existing lead_id if duplicate found in the same org
-- ============================================================
CREATE OR REPLACE FUNCTION detect_lead_duplicate(
  p_org_id  UUID,
  p_phone   TEXT,
  p_email   TEXT
)
RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT id FROM leads
  WHERE organization_id = p_org_id
    AND archived_at IS NULL
    AND (
      (p_phone IS NOT NULL AND phone = p_phone) OR
      (p_email IS NOT NULL AND email = lower(p_email))
    )
  LIMIT 1;
$$;

-- ============================================================
-- FUNCTION: assign_lead (single)
-- Safely assigns a lead to a lead_executive, deactivating any
-- existing active assignment first. Transaction-safe.
-- Called from Edge Functions (SECURITY DEFINER).
-- ============================================================
CREATE OR REPLACE FUNCTION assign_lead(
  p_lead_id       UUID,
  p_assigned_to   UUID,
  p_assigned_by   UUID,
  p_team_id       UUID DEFAULT NULL,
  p_notes         TEXT DEFAULT NULL
)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_assignment_id UUID;
BEGIN
  -- Deactivate any existing active assignment
  UPDATE lead_assignments
  SET status   = 'reassigned',
      ended_at = NOW()
  WHERE lead_id = p_lead_id
    AND status  = 'active';

  -- Create new active assignment
  INSERT INTO lead_assignments (lead_id, assigned_to, assigned_by, team_id, status, notes)
  VALUES (p_lead_id, p_assigned_to, p_assigned_by, p_team_id, 'active', p_notes)
  RETURNING id INTO v_assignment_id;

  RETURN v_assignment_id;
END;
$$;

-- ============================================================
-- FUNCTION: bulk_assign_leads
-- Assigns multiple leads to a single lead_executive.
-- ============================================================
CREATE OR REPLACE FUNCTION bulk_assign_leads(
  p_lead_ids      UUID[],
  p_assigned_to   UUID,
  p_assigned_by   UUID,
  p_team_id       UUID DEFAULT NULL,
  p_notes         TEXT DEFAULT NULL
)
RETURNS INT LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_lead_id UUID;
  v_count   INT := 0;
BEGIN
  FOREACH v_lead_id IN ARRAY p_lead_ids LOOP
    PERFORM assign_lead(v_lead_id, p_assigned_to, p_assigned_by, p_team_id, p_notes);
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END;
$$;

-- ============================================================
-- FUNCTION: update_lead_status
-- Updates status and writes to lead_status_history atomically.
-- ============================================================
CREATE OR REPLACE FUNCTION update_lead_status(
  p_lead_id   UUID,
  p_new_status lead_status,
  p_changed_by UUID,
  p_notes      TEXT DEFAULT NULL
)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_old_status lead_status;
BEGIN
  SELECT status INTO v_old_status FROM leads WHERE id = p_lead_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lead % not found', p_lead_id;
  END IF;

  IF v_old_status = p_new_status THEN
    RETURN; -- No-op, same status
  END IF;

  UPDATE leads SET status = p_new_status WHERE id = p_lead_id;

  INSERT INTO lead_status_history (lead_id, changed_by, old_status, new_status, notes)
  VALUES (p_lead_id, p_changed_by, v_old_status, p_new_status, p_notes);
END;
$$;
