-- ============================================================
-- MIGRATION 002: Core Tables
-- organizations, profiles
-- ============================================================
-- ASSUMPTION: Supabase Auth is the source of truth for auth.users.
-- profiles mirrors auth.users and adds CRM-specific fields.
-- Every user belongs to exactly one organization.
-- ============================================================

-- ============================================================
-- ORGANIZATIONS
-- ============================================================
CREATE TABLE organizations (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name            TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 200),
  slug            TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9\-]+$'),
  logo_url        TEXT,
  settings        JSONB NOT NULL DEFAULT '{}',
  is_active       BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE organizations IS
  'Top-level tenant. All data is scoped to an organization.';
COMMENT ON COLUMN organizations.slug IS
  'URL-safe identifier, e.g. "acme-corp". Must be globally unique.';
COMMENT ON COLUMN organizations.settings IS
  'Flexible JSON bag for org-level config (timezone, branding, feature flags).';

-- ============================================================
-- PROFILES
-- ============================================================
-- Mirrors auth.users. Created automatically via trigger on auth.users insert.
-- NEVER store passwords here.
CREATE TABLE profiles (
  id              UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  role            user_role NOT NULL,
  full_name       TEXT NOT NULL CHECK (char_length(full_name) BETWEEN 1 AND 200),
  phone           TEXT CHECK (phone ~ '^\+?[0-9\s\-\(\)]{7,20}$'),
  avatar_url      TEXT,
  is_active       BOOLEAN NOT NULL DEFAULT TRUE,
  last_seen_at    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE profiles IS
  'CRM user profile linked 1:1 to auth.users. Role and org membership live here.';
COMMENT ON COLUMN profiles.id IS
  'Matches auth.users.id exactly. No separate sequence.';
COMMENT ON COLUMN profiles.role IS
  'Assigned at invite time. Only Edge Functions (service role) may update this.';

-- ============================================================
-- INDEXES
-- ============================================================
CREATE INDEX idx_profiles_organization_id ON profiles(organization_id);
CREATE INDEX idx_profiles_role ON profiles(role);
CREATE INDEX idx_profiles_is_active ON profiles(is_active);
-- Composite: common query pattern - list active users in an org
CREATE INDEX idx_profiles_org_active ON profiles(organization_id, is_active);

-- ============================================================
-- UPDATED_AT TRIGGER (reused across tables via function)
-- ============================================================
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_organizations_updated_at
  BEFORE UPDATE ON organizations
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- AUTO-CREATE PROFILE ON AUTH USER INSERT
-- ============================================================
-- NOTE: This trigger fires when Supabase Auth creates a new user.
-- The Edge Function responsible for inviting users must pass
-- organization_id and role inside raw_user_meta_data.
-- Format: { "organization_id": "<uuid>", "role": "lead_executive" }

CREATE OR REPLACE FUNCTION handle_new_auth_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_org_id  UUID;
  v_role    user_role;
  v_name    TEXT;
BEGIN
  -- Extract metadata set by the invitation Edge Function
  v_org_id := (NEW.raw_user_meta_data->>'organization_id')::UUID;
  v_role   := (NEW.raw_user_meta_data->>'role')::user_role;
  v_name   := COALESCE(NEW.raw_user_meta_data->>'full_name', 'Unknown');

  -- Fail silently if no metadata (e.g., direct Supabase dashboard user)
  IF v_org_id IS NULL OR v_role IS NULL THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.profiles (id, organization_id, role, full_name)
  VALUES (NEW.id, v_org_id, v_role, v_name)
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION handle_new_auth_user();
