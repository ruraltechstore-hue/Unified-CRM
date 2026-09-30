-- ============================================================
-- MIGRATION 017: Cascade Profile Deletions
-- ============================================================
-- Changes foreign key constraints referencing `profiles` to ON DELETE CASCADE,
-- so that deleting a user from auth.users permanently deletes all their data.

-- 1. teams.manager_id
ALTER TABLE teams DROP CONSTRAINT IF EXISTS teams_manager_id_fkey;
ALTER TABLE teams ADD CONSTRAINT teams_manager_id_fkey FOREIGN KEY (manager_id) REFERENCES profiles(id) ON DELETE CASCADE;

-- 2. team_members.profile_id & team_id
ALTER TABLE team_members DROP CONSTRAINT IF EXISTS team_members_profile_id_fkey;
ALTER TABLE team_members ADD CONSTRAINT team_members_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE;

ALTER TABLE team_members DROP CONSTRAINT IF EXISTS team_members_team_id_fkey;
ALTER TABLE team_members ADD CONSTRAINT team_members_team_id_fkey FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE;

-- 3. leads.created_by
ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_created_by_fkey;
ALTER TABLE leads ADD CONSTRAINT leads_created_by_fkey FOREIGN KEY (created_by) REFERENCES profiles(id) ON DELETE CASCADE;

-- 4. lead_assignments.assigned_to
ALTER TABLE lead_assignments DROP CONSTRAINT IF EXISTS lead_assignments_assigned_to_fkey;
ALTER TABLE lead_assignments ADD CONSTRAINT lead_assignments_assigned_to_fkey FOREIGN KEY (assigned_to) REFERENCES profiles(id) ON DELETE CASCADE;

-- 5. lead_assignments.assigned_by
ALTER TABLE lead_assignments DROP CONSTRAINT IF EXISTS lead_assignments_assigned_by_fkey;
ALTER TABLE lead_assignments ADD CONSTRAINT lead_assignments_assigned_by_fkey FOREIGN KEY (assigned_by) REFERENCES profiles(id) ON DELETE CASCADE;

-- 6. lead_status_history.changed_by
ALTER TABLE lead_status_history DROP CONSTRAINT IF EXISTS lead_status_history_changed_by_fkey;
ALTER TABLE lead_status_history ADD CONSTRAINT lead_status_history_changed_by_fkey FOREIGN KEY (changed_by) REFERENCES profiles(id) ON DELETE CASCADE;

-- 7. lead_interactions.performed_by
ALTER TABLE lead_interactions DROP CONSTRAINT IF EXISTS lead_interactions_performed_by_fkey;
ALTER TABLE lead_interactions ADD CONSTRAINT lead_interactions_performed_by_fkey FOREIGN KEY (performed_by) REFERENCES profiles(id) ON DELETE CASCADE;

-- 8. follow_ups.assigned_to
ALTER TABLE follow_ups DROP CONSTRAINT IF EXISTS follow_ups_assigned_to_fkey;
ALTER TABLE follow_ups ADD CONSTRAINT follow_ups_assigned_to_fkey FOREIGN KEY (assigned_to) REFERENCES profiles(id) ON DELETE CASCADE;

-- 9. follow_ups.created_by
ALTER TABLE follow_ups DROP CONSTRAINT IF EXISTS follow_ups_created_by_fkey;
ALTER TABLE follow_ups ADD CONSTRAINT follow_ups_created_by_fkey FOREIGN KEY (created_by) REFERENCES profiles(id) ON DELETE CASCADE;

-- 10. invitations.invited_by
ALTER TABLE invitations DROP CONSTRAINT IF EXISTS invitations_invited_by_fkey;
ALTER TABLE invitations ADD CONSTRAINT invitations_invited_by_fkey FOREIGN KEY (invited_by) REFERENCES profiles(id) ON DELETE CASCADE;

-- 11. lead_imports.uploaded_by
ALTER TABLE lead_imports DROP CONSTRAINT IF EXISTS lead_imports_uploaded_by_fkey;
ALTER TABLE lead_imports ADD CONSTRAINT lead_imports_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES profiles(id) ON DELETE CASCADE;
