-- ============================================================
-- MIGRATION 024: Branch RLS Policies
-- ============================================================

ALTER TABLE branches ENABLE ROW LEVEL SECURITY;

-- Helper: get my branch
CREATE OR REPLACE FUNCTION get_my_branch_id()
RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT branch_id FROM profiles WHERE id = auth.uid();
$$;

GRANT EXECUTE ON FUNCTION get_my_branch_id() TO authenticated;

-- Admin: see all branches in their org
CREATE POLICY branches_admin_all ON branches
  FOR ALL TO authenticated
  USING (organization_id = get_my_org_id() AND is_admin())
  WITH CHECK (organization_id = get_my_org_id() AND is_admin());

-- Manager: see only their branch
CREATE POLICY branches_manager_select ON branches
  FOR SELECT TO authenticated
  USING (
    organization_id = get_my_org_id()
    AND is_manager()
    AND manager_id = auth.uid()
  );

-- Lead Executive: see their branch
CREATE POLICY branches_le_select ON branches
  FOR SELECT TO authenticated
  USING (
    organization_id = get_my_org_id()
    AND is_lead_executive()
    AND id = get_my_branch_id()
  );

-- Update teams policies to use branch_id
DROP POLICY IF EXISTS teams_manager_select ON teams;
CREATE POLICY teams_manager_select ON teams
  FOR SELECT TO authenticated
  USING (
    organization_id = get_my_org_id() 
    AND is_manager() 
    AND branch_id IN (SELECT id FROM branches WHERE manager_id = auth.uid())
  );

DROP POLICY IF EXISTS teams_manager_insert ON teams;
CREATE POLICY teams_manager_insert ON teams
  FOR INSERT TO authenticated
  WITH CHECK (
    organization_id = get_my_org_id()
    AND is_manager()
    AND branch_id IN (SELECT id FROM branches WHERE manager_id = auth.uid())
  );

DROP POLICY IF EXISTS teams_manager_update ON teams;
CREATE POLICY teams_manager_update ON teams
  FOR UPDATE TO authenticated
  USING (
    organization_id = get_my_org_id() 
    AND is_manager()
    AND branch_id IN (SELECT id FROM branches WHERE manager_id = auth.uid())
  )
  WITH CHECK (
    organization_id = get_my_org_id()
    AND is_manager()
    AND branch_id IN (SELECT id FROM branches WHERE manager_id = auth.uid())
  );

DROP POLICY IF EXISTS teams_manager_delete ON teams;
CREATE POLICY teams_manager_delete ON teams
  FOR DELETE TO authenticated
  USING (
    organization_id = get_my_org_id() 
    AND is_manager()
    AND branch_id IN (SELECT id FROM branches WHERE manager_id = auth.uid())
  );

-- Update leads policies for manager
DROP POLICY IF EXISTS leads_manager_select ON leads;
CREATE POLICY leads_manager_select ON leads
  FOR SELECT TO authenticated
  USING (
    organization_id = get_my_org_id() 
    AND is_manager()
    AND branch_id IN (SELECT id FROM branches WHERE manager_id = auth.uid())
  );

DROP POLICY IF EXISTS leads_manager_insert ON leads;
CREATE POLICY leads_manager_insert ON leads
  FOR INSERT TO authenticated
  WITH CHECK (
    organization_id = get_my_org_id()
    AND is_manager()
    AND created_by = auth.uid()
    AND branch_id IN (SELECT id FROM branches WHERE manager_id = auth.uid())
  );

DROP POLICY IF EXISTS leads_manager_update ON leads;
CREATE POLICY leads_manager_update ON leads
  FOR UPDATE TO authenticated
  USING (
    organization_id = get_my_org_id() 
    AND is_manager()
    AND branch_id IN (SELECT id FROM branches WHERE manager_id = auth.uid())
  )
  WITH CHECK (
    organization_id = get_my_org_id() 
    AND is_manager()
    AND branch_id IN (SELECT id FROM branches WHERE manager_id = auth.uid())
  );
