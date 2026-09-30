-- ============================================================
-- MIGRATION 018: Make audit logs organization_id nullable
-- ============================================================
-- During system-level cascading deletes (e.g., deleting a user from 
-- the Supabase Dashboard), the `audit_trigger_fn` is unable to resolve 
-- `organization_id` for junction tables that lack the column (e.g. 
-- `team_members`, `lead_assignments`) because `auth.uid()` is null.
-- Making this column nullable allows these cascading deletes to succeed.

ALTER TABLE audit_logs ALTER COLUMN organization_id DROP NOT NULL;
