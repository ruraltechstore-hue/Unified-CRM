-- ============================================================
-- MIGRATION 003: Teams and Team Members
-- ============================================================
-- ASSUMPTION:
--   - A team belongs to exactly one organization.
--   - A manager can own multiple teams within their org.
--   - A lead_executive can belong to multiple teams.
--   - team_members preserves history: removing a member sets
--     status='removed' and left_at, rather than hard deleting.
--   - Duplicate ACTIVE memberships are prevented via partial index.
-- ============================================================

-- ============================================================
-- TEAMS
-- ============================================================
CREATE TABLE teams (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  name            TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 200),
  description     TEXT,
  manager_id      UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  is_active       BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Team name must be unique within an organization
  CONSTRAINT uq_team_name_per_org UNIQUE (organization_id, name)
);

COMMENT ON TABLE teams IS
  'A team groups lead_executives under a manager within an organization.';
COMMENT ON COLUMN teams.manager_id IS
  'The manager who owns/created this team. Must be a profile with role=manager in the same org.';

-- ============================================================
-- TEAM MEMBERS
-- ============================================================
CREATE TABLE team_members (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  team_id         UUID NOT NULL REFERENCES teams(id) ON DELETE RESTRICT,
  profile_id      UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  status          team_member_status NOT NULL DEFAULT 'active',
  joined_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  left_at         TIMESTAMPTZ,
  -- Enforce: left_at only set when status=removed
  CONSTRAINT chk_left_at_on_removed
    CHECK (
      (status = 'removed' AND left_at IS NOT NULL) OR
      (status = 'active'  AND left_at IS NULL)
    )
);

COMMENT ON TABLE team_members IS
  'Junction table between teams and profiles. Preserves membership history.';

-- Prevent duplicate ACTIVE membership in the same team (partial unique index)
CREATE UNIQUE INDEX uq_active_team_member
  ON team_members(team_id, profile_id)
  WHERE status = 'active';

-- ============================================================
-- INDEXES
-- ============================================================
CREATE INDEX idx_teams_organization_id    ON teams(organization_id);
CREATE INDEX idx_teams_manager_id         ON teams(manager_id);
CREATE INDEX idx_teams_is_active          ON teams(is_active);
CREATE INDEX idx_team_members_team_id     ON team_members(team_id);
CREATE INDEX idx_team_members_profile_id  ON team_members(profile_id);
CREATE INDEX idx_team_members_status      ON team_members(status);
-- Composite: common query - active members of a team
CREATE INDEX idx_team_members_active      ON team_members(team_id, profile_id) WHERE status = 'active';

-- ============================================================
-- TRIGGERS
-- ============================================================
CREATE TRIGGER trg_teams_updated_at
  BEFORE UPDATE ON teams
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- HELPER: verify team belongs to org
-- ============================================================
-- Used inside RLS policies without recursion risk.
CREATE OR REPLACE FUNCTION team_belongs_to_org(p_team_id UUID, p_org_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM teams WHERE id = p_team_id AND organization_id = p_org_id
  );
$$;
