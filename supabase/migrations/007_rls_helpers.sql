-- ============================================================
-- MIGRATION 007: RLS Helper Functions
-- ============================================================
-- CRITICAL: These functions are SECURITY DEFINER and use a fixed
-- search_path to prevent search_path injection attacks.
--
-- These helpers are called inside RLS policies. They are designed
-- to be:
--   1. Non-recursive (no table references that have RLS enabled
--      on the same table being queried - uses direct profiles lookup).
--   2. Stable (cacheable within a transaction).
--   3. Side-effect free.
--
-- ANTI-RECURSION STRATEGY:
--   RLS policies on `profiles` must NOT call get_my_role() because
--   get_my_role() queries `profiles`, causing infinite recursion.
--   Instead, profiles RLS uses auth.uid() directly with a
--   subquery that bypasses RLS (SECURITY DEFINER function).
-- ============================================================

-- ============================================================
-- get_my_org_id()
-- Returns the organization_id of the currently authenticated user.
-- ============================================================
CREATE OR REPLACE FUNCTION get_my_org_id()
RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT organization_id FROM profiles WHERE id = auth.uid();
$$;

-- ============================================================
-- get_my_role()
-- Returns the role of the currently authenticated user.
-- ============================================================
CREATE OR REPLACE FUNCTION get_my_role()
RETURNS user_role LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT role FROM profiles WHERE id = auth.uid();
$$;

-- ============================================================
-- is_admin()
-- ============================================================
CREATE OR REPLACE FUNCTION is_admin()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid() AND role = 'admin' AND is_active = TRUE
  );
$$;

-- ============================================================
-- is_manager()
-- ============================================================
CREATE OR REPLACE FUNCTION is_manager()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid() AND role = 'manager' AND is_active = TRUE
  );
$$;

-- ============================================================
-- is_lead_executive()
-- ============================================================
CREATE OR REPLACE FUNCTION is_lead_executive()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid() AND role = 'lead_executive' AND is_active = TRUE
  );
$$;

-- ============================================================
-- is_admin_or_manager()
-- ============================================================
CREATE OR REPLACE FUNCTION is_admin_or_manager()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid() AND role IN ('admin', 'manager') AND is_active = TRUE
  );
$$;

-- ============================================================
-- same_org(p_org_id UUID)
-- Returns TRUE if the caller belongs to the given org.
-- ============================================================
CREATE OR REPLACE FUNCTION same_org(p_org_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid() AND organization_id = p_org_id
  );
$$;

-- ============================================================
-- is_my_team_member(p_profile_id UUID)
-- Returns TRUE if p_profile_id is an active member of any team
-- managed by the current user (manager).
-- ============================================================
CREATE OR REPLACE FUNCTION is_my_team_member(p_profile_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
    FROM team_members tm
    JOIN teams t ON t.id = tm.team_id
    WHERE t.manager_id = auth.uid()
      AND tm.profile_id = p_profile_id
      AND tm.status = 'active'
  );
$$;

-- ============================================================
-- is_lead_assigned_to_me(p_lead_id UUID)
-- Returns TRUE if the current user has an active assignment for
-- the given lead.
-- ============================================================
CREATE OR REPLACE FUNCTION is_lead_assigned_to_me(p_lead_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM lead_assignments
    WHERE lead_id = p_lead_id
      AND assigned_to = auth.uid()
      AND status = 'active'
  );
$$;

-- ============================================================
-- is_lead_in_my_teams(p_lead_id UUID)
-- Returns TRUE if the lead is assigned to someone in one of
-- the calling manager's teams.
-- ============================================================
CREATE OR REPLACE FUNCTION is_lead_in_my_teams(p_lead_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
    FROM lead_assignments la
    JOIN team_members tm ON tm.profile_id = la.assigned_to AND tm.status = 'active'
    JOIN teams t ON t.id = tm.team_id
    WHERE la.lead_id = p_lead_id
      AND la.status = 'active'
      AND t.manager_id = auth.uid()
  );
$$;

-- ============================================================
-- GRANT execute to authenticated role
-- (anon should never call these)
-- ============================================================
GRANT EXECUTE ON FUNCTION get_my_org_id()              TO authenticated;
GRANT EXECUTE ON FUNCTION get_my_role()                TO authenticated;
GRANT EXECUTE ON FUNCTION is_admin()                   TO authenticated;
GRANT EXECUTE ON FUNCTION is_manager()                 TO authenticated;
GRANT EXECUTE ON FUNCTION is_lead_executive()          TO authenticated;
GRANT EXECUTE ON FUNCTION is_admin_or_manager()        TO authenticated;
GRANT EXECUTE ON FUNCTION same_org(UUID)               TO authenticated;
GRANT EXECUTE ON FUNCTION is_my_team_member(UUID)      TO authenticated;
GRANT EXECUTE ON FUNCTION is_lead_assigned_to_me(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION is_lead_in_my_teams(UUID)    TO authenticated;
