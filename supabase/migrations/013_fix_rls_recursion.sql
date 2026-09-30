-- ============================================================
-- MIGRATION 013: Fix RLS Recursion on Profiles
-- ============================================================
-- The previous policies on the `profiles` table caused infinite
-- recursion because the `EXISTS (SELECT ... FROM profiles)` subqueries
-- did not bypass RLS, leading to the policy evaluating itself over
-- and over again. This switches to using the `is_admin()` and 
-- `is_manager()` SECURITY DEFINER functions.
-- ============================================================

DROP POLICY IF EXISTS profiles_admin_select ON profiles;
DROP POLICY IF EXISTS profiles_manager_select ON profiles;

CREATE POLICY profiles_admin_select ON profiles
  FOR SELECT TO authenticated
  USING (
    organization_id = get_my_org_id()
    AND is_admin()
  );

CREATE POLICY profiles_manager_select ON profiles
  FOR SELECT TO authenticated
  USING (
    organization_id = get_my_org_id()
    AND is_manager()
  );

DROP POLICY IF EXISTS profiles_self_update ON profiles;
CREATE POLICY profiles_self_update ON profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (
    id = auth.uid()
    AND role = get_my_role()
    AND organization_id = get_my_org_id()
  );

DROP POLICY IF EXISTS profiles_admin_update ON profiles;
CREATE POLICY profiles_admin_update ON profiles
  FOR UPDATE TO authenticated
  USING (
    organization_id = get_my_org_id()
    AND is_admin()
  )
  WITH CHECK (
    organization_id = get_my_org_id()
    AND role != 'admin'
  );