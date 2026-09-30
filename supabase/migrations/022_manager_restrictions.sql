-- Drop the policy that allows managers to delete teams
DROP POLICY IF EXISTS teams_manager_delete ON teams;

-- Redefine profiles_manager_select so managers only see themselves and their team members
DROP POLICY IF EXISTS profiles_manager_select ON profiles;
CREATE POLICY profiles_manager_select ON profiles
  FOR SELECT TO authenticated
  USING (
    organization_id = get_my_org_id()
    AND is_manager()
    AND (
      id = auth.uid()
      OR id IN (
        SELECT tm.profile_id 
        FROM team_members tm
        JOIN teams t ON t.id = tm.team_id
        WHERE t.manager_id = auth.uid()
      )
    )
  );
