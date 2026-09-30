-- ============================================================
-- MIGRATION 029: Fix Team Members RLS for Managers
-- ============================================================

DROP POLICY IF EXISTS team_members_manager_select ON team_members;
CREATE POLICY team_members_manager_select ON team_members
  FOR SELECT TO authenticated
  USING (
    is_manager()
    AND (
      EXISTS (SELECT 1 FROM teams t WHERE t.id = team_id AND t.manager_id = auth.uid())
      OR 
      EXISTS (
        SELECT 1 FROM teams t 
        JOIN branches b ON t.branch_id = b.id
        WHERE t.id = team_id AND b.manager_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS team_members_manager_insert ON team_members;
CREATE POLICY team_members_manager_insert ON team_members
  FOR INSERT TO authenticated
  WITH CHECK (
    is_manager()
    AND (
      EXISTS (SELECT 1 FROM teams t WHERE t.id = team_id AND t.manager_id = auth.uid())
      OR 
      EXISTS (
        SELECT 1 FROM teams t 
        JOIN branches b ON t.branch_id = b.id
        WHERE t.id = team_id AND b.manager_id = auth.uid()
      )
    )
    AND EXISTS (
      SELECT 1 FROM profiles p 
      WHERE p.id = profile_id 
        AND p.branch_id IN (SELECT id FROM branches WHERE manager_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS team_members_manager_update ON team_members;
CREATE POLICY team_members_manager_update ON team_members
  FOR UPDATE TO authenticated
  USING (
    is_manager()
    AND (
      EXISTS (SELECT 1 FROM teams t WHERE t.id = team_id AND t.manager_id = auth.uid())
      OR 
      EXISTS (
        SELECT 1 FROM teams t 
        JOIN branches b ON t.branch_id = b.id
        WHERE t.id = team_id AND b.manager_id = auth.uid()
      )
    )
  )
  WITH CHECK (
    is_manager()
    AND (
      EXISTS (SELECT 1 FROM teams t WHERE t.id = team_id AND t.manager_id = auth.uid())
      OR 
      EXISTS (
        SELECT 1 FROM teams t 
        JOIN branches b ON t.branch_id = b.id
        WHERE t.id = team_id AND b.manager_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS team_members_manager_delete ON team_members;
CREATE POLICY team_members_manager_delete ON team_members
  FOR DELETE TO authenticated
  USING (
    is_manager()
    AND (
      EXISTS (SELECT 1 FROM teams t WHERE t.id = team_id AND t.manager_id = auth.uid())
      OR 
      EXISTS (
        SELECT 1 FROM teams t 
        JOIN branches b ON t.branch_id = b.id
        WHERE t.id = team_id AND b.manager_id = auth.uid()
      )
    )
  );

