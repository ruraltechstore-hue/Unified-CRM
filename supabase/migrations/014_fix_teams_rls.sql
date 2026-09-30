-- ============================================================
-- MIGRATION 014: Fix Teams and Team Members RLS Recursion
-- ============================================================
-- The previous policies on the `teams` and `team_members` tables 
-- caused infinite recursion because they queried each other in 
-- their RLS policies. This uses SECURITY DEFINER functions.
-- ============================================================

-- Create non-recursive helper for team membership
CREATE OR REPLACE FUNCTION is_member_of_team(p_team_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM team_members
    WHERE team_id = p_team_id
      AND profile_id = auth.uid()
      AND status = 'active'
  );
$$;

-- Create non-recursive helper for team management
CREATE OR REPLACE FUNCTION is_manager_of_team(p_team_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM teams
    WHERE id = p_team_id
      AND manager_id = auth.uid()
  );
$$;

GRANT EXECUTE ON FUNCTION is_member_of_team(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION is_manager_of_team(UUID) TO authenticated;

-- Drop recursive policies
DROP POLICY IF EXISTS teams_le_select ON teams;
DROP POLICY IF EXISTS team_members_manager_select ON team_members;
DROP POLICY IF EXISTS team_members_manager_insert ON team_members;
DROP POLICY IF EXISTS team_members_manager_update ON team_members;
DROP POLICY IF EXISTS team_members_manager_delete ON team_members;

-- Recreate teams_le_select without recursion
CREATE POLICY teams_le_select ON teams
  FOR SELECT TO authenticated
  USING (
    is_lead_executive()
    AND is_member_of_team(id)
  );

-- Recreate team_members_manager policies without recursion
CREATE POLICY team_members_manager_select ON team_members
  FOR SELECT TO authenticated
  USING (
    is_manager()
    AND is_manager_of_team(team_id)
  );

CREATE POLICY team_members_manager_insert ON team_members
  FOR INSERT TO authenticated
  WITH CHECK (
    is_manager()
    AND is_manager_of_team(team_id)
  );

CREATE POLICY team_members_manager_update ON team_members
  FOR UPDATE TO authenticated
  USING (
    is_manager()
    AND is_manager_of_team(team_id)
  )
  WITH CHECK (
    is_manager()
    AND is_manager_of_team(team_id)
  );

CREATE POLICY team_members_manager_delete ON team_members
  FOR DELETE TO authenticated
  USING (
    is_manager()
    AND is_manager_of_team(team_id)
  );
