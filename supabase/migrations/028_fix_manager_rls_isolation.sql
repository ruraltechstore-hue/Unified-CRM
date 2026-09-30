-- ============================================================
-- MIGRATION 028: Fix Manager Branch Isolation
-- ============================================================

-- 1. Profiles Table: Managers should only see users in their branch (or admins)
DROP POLICY IF EXISTS profiles_manager_select ON profiles;
CREATE POLICY profiles_manager_select ON profiles
  FOR SELECT TO authenticated
  USING (
    organization_id = get_my_org_id()
    AND is_manager()
    AND (
      branch_id IN (SELECT id FROM branches WHERE manager_id = auth.uid())
      OR role = 'admin'
    )
  );

-- 2. Team Members Table: Managers inserting members must ensure the profile belongs to their branch
DROP POLICY IF EXISTS team_members_manager_insert ON team_members;
CREATE POLICY team_members_manager_insert ON team_members
  FOR INSERT TO authenticated
  WITH CHECK (
    is_manager()
    AND EXISTS (SELECT 1 FROM teams t WHERE t.id = team_id AND t.manager_id = auth.uid())
    AND EXISTS (
      SELECT 1 FROM profiles p 
      WHERE p.id = profile_id 
        AND p.branch_id IN (SELECT id FROM branches WHERE manager_id = auth.uid())
    )
  );

-- 3. Lead Assignments: Scoped to Branch
DROP POLICY IF EXISTS la_manager_all ON lead_assignments;
CREATE POLICY la_manager_all ON lead_assignments
  FOR ALL TO authenticated
  USING (
    is_manager()
    AND EXISTS (SELECT 1 FROM leads l WHERE l.id = lead_id AND l.branch_id IN (SELECT id FROM branches WHERE manager_id = auth.uid()))
  )
  WITH CHECK (
    is_manager()
    AND EXISTS (SELECT 1 FROM leads l WHERE l.id = lead_id AND l.branch_id IN (SELECT id FROM branches WHERE manager_id = auth.uid()))
    AND assigned_by = auth.uid()
  );

-- 4. Lead Status History: Scoped to Branch
DROP POLICY IF EXISTS lsh_manager_select ON lead_status_history;
CREATE POLICY lsh_manager_select ON lead_status_history
  FOR SELECT TO authenticated
  USING (
    is_manager()
    AND EXISTS (SELECT 1 FROM leads l WHERE l.id = lead_id AND l.branch_id IN (SELECT id FROM branches WHERE manager_id = auth.uid()))
  );

-- 5. Lead Interactions: Scoped to Branch
DROP POLICY IF EXISTS li_manager_select ON lead_interactions;
CREATE POLICY li_manager_select ON lead_interactions
  FOR SELECT TO authenticated
  USING (
    is_manager()
    AND EXISTS (SELECT 1 FROM leads l WHERE l.id = lead_id AND l.branch_id IN (SELECT id FROM branches WHERE manager_id = auth.uid()))
  );

-- 6. Follow-ups: Scoped to Branch
DROP POLICY IF EXISTS fu_manager_select ON follow_ups;
CREATE POLICY fu_manager_select ON follow_ups
  FOR SELECT TO authenticated
  USING (
    is_manager()
    AND EXISTS (SELECT 1 FROM leads l WHERE l.id = lead_id AND l.branch_id IN (SELECT id FROM branches WHERE manager_id = auth.uid()))
  );

DROP POLICY IF EXISTS fu_manager_update ON follow_ups;
CREATE POLICY fu_manager_update ON follow_ups
  FOR UPDATE TO authenticated
  USING (
    is_manager()
    AND EXISTS (SELECT 1 FROM leads l WHERE l.id = lead_id AND l.branch_id IN (SELECT id FROM branches WHERE manager_id = auth.uid()))
  )
  WITH CHECK (
    is_manager()
    AND EXISTS (SELECT 1 FROM leads l WHERE l.id = lead_id AND l.branch_id IN (SELECT id FROM branches WHERE manager_id = auth.uid()))
  );

DROP POLICY IF EXISTS fu_manager_delete ON follow_ups;
CREATE POLICY fu_manager_delete ON follow_ups
  FOR DELETE TO authenticated
  USING (
    is_manager()
    AND EXISTS (SELECT 1 FROM leads l WHERE l.id = lead_id AND l.branch_id IN (SELECT id FROM branches WHERE manager_id = auth.uid()))
  );
