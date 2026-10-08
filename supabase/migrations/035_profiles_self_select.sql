-- ============================================================
-- MIGRATION 035: Allow users to always select their own profile
-- ============================================================

DROP POLICY IF EXISTS profiles_self_select ON profiles;
CREATE POLICY profiles_self_select ON profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid());
