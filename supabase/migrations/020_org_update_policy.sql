-- Allow admins to update their own organization settings
CREATE POLICY org_admin_update ON organizations
  FOR UPDATE TO authenticated
  USING (
    id = get_my_org_id()
    AND EXISTS (
      SELECT 1 FROM profiles p2
      WHERE p2.id = auth.uid() AND p2.role = 'admin'
    )
  )
  WITH CHECK (
    id = get_my_org_id()
  );
