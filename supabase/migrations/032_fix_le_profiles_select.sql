-- ============================================================
-- MIGRATION 032: Allow Lead Executives to see profiles in their org
-- ============================================================

DROP POLICY IF EXISTS profiles_le_select ON profiles;
CREATE POLICY profiles_le_select ON profiles
  FOR SELECT TO authenticated
  USING (
    organization_id = get_my_org_id()
    AND is_lead_executive()
  );
