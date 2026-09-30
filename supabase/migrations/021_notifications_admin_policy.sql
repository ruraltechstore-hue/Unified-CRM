-- Admins can create and delete notifications for their organization
CREATE POLICY notif_admin_insert ON notifications
  FOR INSERT TO authenticated
  WITH CHECK (
    organization_id = get_my_org_id()
    AND is_admin()
  );

CREATE POLICY notif_admin_delete ON notifications
  FOR DELETE TO authenticated
  USING (
    organization_id = get_my_org_id()
    AND is_admin()
  );
