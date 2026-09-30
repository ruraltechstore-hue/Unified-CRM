-- ============================================================
-- MIGRATION 023: Branches Architecture
-- ============================================================

-- 1. Create branches table
CREATE TABLE branches (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  name            TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 200),
  slug            TEXT NOT NULL CHECK (slug ~ '^[a-z0-9\-]+$'),
  manager_id      UUID REFERENCES profiles(id) ON DELETE SET NULL,
  is_active       BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  
  CONSTRAINT uq_branch_name_per_org UNIQUE (organization_id, name),
  CONSTRAINT uq_branch_slug_per_org UNIQUE (organization_id, slug)
);

CREATE INDEX idx_branches_org_id ON branches(organization_id);
CREATE INDEX idx_branches_manager_id ON branches(manager_id);

CREATE TRIGGER trg_branches_updated_at
  BEFORE UPDATE ON branches
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 2. Add branch_id to profiles
ALTER TABLE profiles ADD COLUMN branch_id UUID REFERENCES branches(id) ON DELETE SET NULL;
CREATE INDEX idx_profiles_branch_id ON profiles(branch_id);

-- 3. Add branch_id to teams
ALTER TABLE teams ADD COLUMN branch_id UUID REFERENCES branches(id) ON DELETE CASCADE;
CREATE INDEX idx_teams_branch_id ON teams(branch_id);

-- Alter manager_id to be nullable in teams since managers are at the branch level now
ALTER TABLE teams ALTER COLUMN manager_id DROP NOT NULL;

-- Drop old org-level uniqueness, add branch-level uniqueness
ALTER TABLE teams DROP CONSTRAINT IF EXISTS uq_team_name_per_org;
ALTER TABLE teams ADD CONSTRAINT uq_team_name_per_branch UNIQUE (branch_id, name);

-- 4. Add branch_id and team_id to leads
ALTER TABLE leads ADD COLUMN branch_id UUID REFERENCES branches(id) ON DELETE CASCADE;
ALTER TABLE leads ADD COLUMN team_id UUID REFERENCES teams(id) ON DELETE SET NULL;
CREATE INDEX idx_leads_branch_id ON leads(branch_id);
CREATE INDEX idx_leads_team_id ON leads(team_id);
