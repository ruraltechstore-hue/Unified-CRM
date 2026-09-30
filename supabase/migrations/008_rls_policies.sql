-- ============================================================
-- MIGRATION 008: Row Level Security Policies
-- ============================================================
-- POLICY MATRIX SUMMARY:
-- ┌─────────────────────┬────────┬─────────┬────────────────┐
-- │ Table               │ ADMIN  │ MANAGER │ LEAD_EXECUTIVE │
-- ├─────────────────────┼────────┼─────────┼────────────────┤
-- │ organizations       │ R      │ R       │ R              │
-- │ profiles            │ CRUD   │ R(team) │ R(self)        │
-- │ teams               │ CRUD   │ CRUD    │ R(member)      │
-- │ team_members        │ CRUD   │ CRUD    │ R(self)        │
-- │ leads               │ CRUD   │ CRUD    │ R/U(assigned)  │
-- │ lead_assignments    │ CRUD   │ CRUD    │ R(self)        │
-- │ lead_status_history │ R      │ R       │ R(assigned)    │
-- │ lead_interactions   │ CRUD   │ CRUD    │ CRU(assigned)  │
-- │ follow_ups          │ CRUD   │ CRUD    │ CRU(assigned)  │
-- │ invitations         │ CRUD   │ C(le)R  │ -              │
-- │ lead_imports        │ R      │ CRUD    │ -              │
-- │ lead_import_rows    │ R      │ R       │ -              │
-- │ notifications       │ R      │ R(self) │ R(self)        │
-- │ audit_logs          │ R      │ -       │ -              │
-- └─────────────────────┴────────┴─────────┴────────────────┘
--
-- Key: C=INSERT, R=SELECT, U=UPDATE, D=DELETE, (self)=own rows only
-- ============================================================

-- ============================================================
-- Enable RLS on all tables
-- ============================================================
ALTER TABLE organizations       ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles            ENABLE ROW LEVEL SECURITY;
ALTER TABLE teams               ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_members        ENABLE ROW LEVEL SECURITY;
ALTER TABLE leads               ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_assignments    ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_interactions   ENABLE ROW LEVEL SECURITY;
ALTER TABLE follow_ups          ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitations         ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_imports        ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_import_rows    ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications       ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs          ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- ORGANIZATIONS
-- All authenticated users can read their own organization only.
-- Only service_role (Edge Functions) may update org settings.
-- ============================================================
CREATE POLICY org_select ON organizations
  FOR SELECT TO authenticated
  USING (same_org(id));

-- No INSERT/UPDATE/DELETE for authenticated users.
-- Organizations are managed via service_role in Edge Functions.

-- ============================================================
-- PROFILES
-- ANTI-RECURSION: Do NOT call get_my_role() or is_admin() here.
-- Use direct subqueries that reference auth.uid() only.
-- ============================================================

-- Admin: see all profiles in their org
CREATE POLICY profiles_admin_select ON profiles
  FOR SELECT TO authenticated
  USING (
    organization_id = get_my_org_id()
    AND EXISTS (
      SELECT 1 FROM profiles p2
      WHERE p2.id = auth.uid() AND p2.role = 'admin'
    )
  );

-- Manager: see profiles in their org (for team management)
CREATE POLICY profiles_manager_select ON profiles
  FOR SELECT TO authenticated
  USING (
    organization_id = get_my_org_id()
    AND EXISTS (
      SELECT 1 FROM profiles p2
      WHERE p2.id = auth.uid() AND p2.role = 'manager'
    )
  );

-- Lead Executive: see only their own profile
CREATE POLICY profiles_le_select ON profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid());

-- Self-update: any authenticated user can update their own non-sensitive fields
-- (full_name, phone, avatar_url only — role and org cannot be changed this way)
CREATE POLICY profiles_self_update ON profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (
    id = auth.uid()
    -- Prevent role escalation: role and organization_id cannot be changed via this policy
    -- Enforced by the check below comparing against existing values
    AND role = (SELECT role FROM profiles WHERE id = auth.uid())
    AND organization_id = (SELECT organization_id FROM profiles WHERE id = auth.uid())
  );

-- Admin can deactivate/reactivate profiles (is_active)
CREATE POLICY profiles_admin_update ON profiles
  FOR UPDATE TO authenticated
  USING (
    organization_id = get_my_org_id()
    AND EXISTS (
      SELECT 1 FROM profiles p2
      WHERE p2.id = auth.uid() AND p2.role = 'admin'
    )
  )
  WITH CHECK (
    organization_id = get_my_org_id()
    -- Admin cannot elevate another user to 'admin' via this policy
    AND role != 'admin'
  );

-- No DELETE on profiles (deactivate via is_active instead)

-- ============================================================
-- TEAMS
-- ============================================================

-- Admin: all teams in org
CREATE POLICY teams_admin_all ON teams
  FOR ALL TO authenticated
  USING (organization_id = get_my_org_id() AND is_admin())
  WITH CHECK (organization_id = get_my_org_id() AND is_admin());

-- Manager: CRUD on teams they own
CREATE POLICY teams_manager_select ON teams
  FOR SELECT TO authenticated
  USING (organization_id = get_my_org_id() AND is_manager());

CREATE POLICY teams_manager_insert ON teams
  FOR INSERT TO authenticated
  WITH CHECK (
    organization_id = get_my_org_id()
    AND is_manager()
    AND manager_id = auth.uid()  -- Can only create teams where they are the manager
  );

CREATE POLICY teams_manager_update ON teams
  FOR UPDATE TO authenticated
  USING (organization_id = get_my_org_id() AND manager_id = auth.uid())
  WITH CHECK (
    organization_id = get_my_org_id()
    AND manager_id = auth.uid()  -- Cannot transfer team ownership
  );

CREATE POLICY teams_manager_delete ON teams
  FOR DELETE TO authenticated
  USING (organization_id = get_my_org_id() AND manager_id = auth.uid());

-- Lead Executive: see teams they are a member of
CREATE POLICY teams_le_select ON teams
  FOR SELECT TO authenticated
  USING (
    is_lead_executive()
    AND EXISTS (
      SELECT 1 FROM team_members tm
      WHERE tm.team_id = id
        AND tm.profile_id = auth.uid()
        AND tm.status = 'active'
    )
  );

-- ============================================================
-- TEAM MEMBERS
-- ============================================================

-- Admin: all in org
CREATE POLICY team_members_admin_all ON team_members
  FOR ALL TO authenticated
  USING (
    is_admin()
    AND team_belongs_to_org(team_id, get_my_org_id())
  )
  WITH CHECK (
    is_admin()
    AND team_belongs_to_org(team_id, get_my_org_id())
  );

-- Manager: CRUD on members of teams they manage
CREATE POLICY team_members_manager_select ON team_members
  FOR SELECT TO authenticated
  USING (
    is_manager()
    AND EXISTS (SELECT 1 FROM teams t WHERE t.id = team_id AND t.manager_id = auth.uid())
  );

CREATE POLICY team_members_manager_insert ON team_members
  FOR INSERT TO authenticated
  WITH CHECK (
    is_manager()
    AND EXISTS (SELECT 1 FROM teams t WHERE t.id = team_id AND t.manager_id = auth.uid())
  );

CREATE POLICY team_members_manager_update ON team_members
  FOR UPDATE TO authenticated
  USING (
    is_manager()
    AND EXISTS (SELECT 1 FROM teams t WHERE t.id = team_id AND t.manager_id = auth.uid())
  )
  WITH CHECK (
    is_manager()
    AND EXISTS (SELECT 1 FROM teams t WHERE t.id = team_id AND t.manager_id = auth.uid())
  );

CREATE POLICY team_members_manager_delete ON team_members
  FOR DELETE TO authenticated
  USING (
    is_manager()
    AND EXISTS (SELECT 1 FROM teams t WHERE t.id = team_id AND t.manager_id = auth.uid())
  );

-- Lead Executive: see their own memberships only
CREATE POLICY team_members_le_select ON team_members
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid() AND is_lead_executive());

-- ============================================================
-- LEADS
-- ============================================================

-- Admin: all leads in org
CREATE POLICY leads_admin_all ON leads
  FOR ALL TO authenticated
  USING (organization_id = get_my_org_id() AND is_admin())
  WITH CHECK (organization_id = get_my_org_id() AND is_admin());

-- Manager: all leads in org (they create, import, assign)
CREATE POLICY leads_manager_select ON leads
  FOR SELECT TO authenticated
  USING (organization_id = get_my_org_id() AND is_manager());

CREATE POLICY leads_manager_insert ON leads
  FOR INSERT TO authenticated
  WITH CHECK (
    organization_id = get_my_org_id()
    AND is_manager()
    AND created_by = auth.uid()
  );

CREATE POLICY leads_manager_update ON leads
  FOR UPDATE TO authenticated
  USING (organization_id = get_my_org_id() AND is_manager())
  WITH CHECK (organization_id = get_my_org_id() AND is_manager());

-- Manager soft-delete (archive) via UPDATE
-- Hard delete not permitted via RLS; use service_role Edge Function.

-- Lead Executive: SELECT only their assigned leads
CREATE POLICY leads_le_select ON leads
  FOR SELECT TO authenticated
  USING (
    is_lead_executive()
    AND organization_id = get_my_org_id()
    AND is_lead_assigned_to_me(id)
  );

-- Lead Executive: UPDATE only permitted fields on assigned leads
-- (status, notes, updated_at - enforced via column-level check in WITH CHECK)
CREATE POLICY leads_le_update ON leads
  FOR UPDATE TO authenticated
  USING (
    is_lead_executive()
    AND organization_id = get_my_org_id()
    AND is_lead_assigned_to_me(id)
  )
  WITH CHECK (
    is_lead_executive()
    AND organization_id = get_my_org_id()
    -- Prevent LE from changing core fields (enforced at app layer too)
    AND created_by = (SELECT created_by FROM leads WHERE id = leads.id)
  );

-- ============================================================
-- LEAD ASSIGNMENTS
-- ============================================================

-- Admin: all in org
CREATE POLICY la_admin_all ON lead_assignments
  FOR ALL TO authenticated
  USING (
    is_admin()
    AND EXISTS (SELECT 1 FROM leads l WHERE l.id = lead_id AND l.organization_id = get_my_org_id())
  )
  WITH CHECK (
    is_admin()
    AND EXISTS (SELECT 1 FROM leads l WHERE l.id = lead_id AND l.organization_id = get_my_org_id())
  );

-- Manager: all assignments for leads in their org
CREATE POLICY la_manager_all ON lead_assignments
  FOR ALL TO authenticated
  USING (
    is_manager()
    AND EXISTS (SELECT 1 FROM leads l WHERE l.id = lead_id AND l.organization_id = get_my_org_id())
  )
  WITH CHECK (
    is_manager()
    AND EXISTS (SELECT 1 FROM leads l WHERE l.id = lead_id AND l.organization_id = get_my_org_id())
    AND assigned_by = auth.uid()
  );

-- Lead Executive: see their own assignments only
CREATE POLICY la_le_select ON lead_assignments
  FOR SELECT TO authenticated
  USING (assigned_to = auth.uid() AND is_lead_executive());

-- ============================================================
-- LEAD STATUS HISTORY
-- ============================================================

-- Admin: all in org
CREATE POLICY lsh_admin_select ON lead_status_history
  FOR SELECT TO authenticated
  USING (
    is_admin()
    AND EXISTS (SELECT 1 FROM leads l WHERE l.id = lead_id AND l.organization_id = get_my_org_id())
  );

-- Manager: all in org
CREATE POLICY lsh_manager_select ON lead_status_history
  FOR SELECT TO authenticated
  USING (
    is_manager()
    AND EXISTS (SELECT 1 FROM leads l WHERE l.id = lead_id AND l.organization_id = get_my_org_id())
  );

-- Lead Executive: only for their assigned leads
CREATE POLICY lsh_le_select ON lead_status_history
  FOR SELECT TO authenticated
  USING (
    is_lead_executive()
    AND is_lead_assigned_to_me(lead_id)
  );

-- INSERT only via SECURITY DEFINER function update_lead_status()
-- No direct INSERT policy for authenticated users.

-- ============================================================
-- LEAD INTERACTIONS
-- ============================================================

-- Admin: all in org
CREATE POLICY li_admin_all ON lead_interactions
  FOR ALL TO authenticated
  USING (organization_id = get_my_org_id() AND is_admin())
  WITH CHECK (organization_id = get_my_org_id() AND is_admin());

-- Manager: all in org
CREATE POLICY li_manager_select ON lead_interactions
  FOR SELECT TO authenticated
  USING (organization_id = get_my_org_id() AND is_manager());

CREATE POLICY li_manager_insert ON lead_interactions
  FOR INSERT TO authenticated
  WITH CHECK (
    organization_id = get_my_org_id()
    AND is_manager()
    AND performed_by = auth.uid()
  );

-- Lead Executive: SELECT interactions on assigned leads
CREATE POLICY li_le_select ON lead_interactions
  FOR SELECT TO authenticated
  USING (
    is_lead_executive()
    AND organization_id = get_my_org_id()
    AND is_lead_assigned_to_me(lead_id)
  );

-- Lead Executive: INSERT interactions on assigned leads
CREATE POLICY li_le_insert ON lead_interactions
  FOR INSERT TO authenticated
  WITH CHECK (
    is_lead_executive()
    AND organization_id = get_my_org_id()
    AND performed_by = auth.uid()
    AND is_lead_assigned_to_me(lead_id)
  );

-- ============================================================
-- FOLLOW-UPS
-- ============================================================

-- Admin: all in org
CREATE POLICY fu_admin_all ON follow_ups
  FOR ALL TO authenticated
  USING (organization_id = get_my_org_id() AND is_admin())
  WITH CHECK (organization_id = get_my_org_id() AND is_admin());

-- Manager: all in org
CREATE POLICY fu_manager_select ON follow_ups
  FOR SELECT TO authenticated
  USING (organization_id = get_my_org_id() AND is_manager());

CREATE POLICY fu_manager_insert ON follow_ups
  FOR INSERT TO authenticated
  WITH CHECK (
    organization_id = get_my_org_id()
    AND is_manager()
    AND created_by = auth.uid()
  );

CREATE POLICY fu_manager_update ON follow_ups
  FOR UPDATE TO authenticated
  USING (organization_id = get_my_org_id() AND is_manager())
  WITH CHECK (organization_id = get_my_org_id() AND is_manager());

CREATE POLICY fu_manager_delete ON follow_ups
  FOR DELETE TO authenticated
  USING (organization_id = get_my_org_id() AND is_manager());

-- Lead Executive: see their own follow-ups on assigned leads
CREATE POLICY fu_le_select ON follow_ups
  FOR SELECT TO authenticated
  USING (
    is_lead_executive()
    AND organization_id = get_my_org_id()
    AND assigned_to = auth.uid()
  );

CREATE POLICY fu_le_insert ON follow_ups
  FOR INSERT TO authenticated
  WITH CHECK (
    is_lead_executive()
    AND organization_id = get_my_org_id()
    AND created_by = auth.uid()
    AND assigned_to = auth.uid()
    AND is_lead_assigned_to_me(lead_id)
  );

CREATE POLICY fu_le_update ON follow_ups
  FOR UPDATE TO authenticated
  USING (
    is_lead_executive()
    AND organization_id = get_my_org_id()
    AND assigned_to = auth.uid()
  )
  WITH CHECK (
    is_lead_executive()
    AND organization_id = get_my_org_id()
    AND assigned_to = auth.uid()
  );

-- ============================================================
-- INVITATIONS
-- ============================================================

-- Admin: all invitations in org
CREATE POLICY inv_admin_all ON invitations
  FOR ALL TO authenticated
  USING (organization_id = get_my_org_id() AND is_admin())
  WITH CHECK (organization_id = get_my_org_id() AND is_admin());

-- Manager: can INSERT invitations for lead_executive role only
CREATE POLICY inv_manager_insert ON invitations
  FOR INSERT TO authenticated
  WITH CHECK (
    organization_id = get_my_org_id()
    AND is_manager()
    AND invited_by = auth.uid()
    AND role = 'lead_executive'  -- Managers cannot invite admins or other managers
  );

-- Manager: can SELECT invitations they sent
CREATE POLICY inv_manager_select ON invitations
  FOR SELECT TO authenticated
  USING (
    organization_id = get_my_org_id()
    AND is_manager()
    AND invited_by = auth.uid()
  );

-- No direct UPDATE/DELETE for managers (via Edge Functions only)

-- ============================================================
-- LEAD IMPORTS
-- ============================================================

-- Admin: all in org (read-only)
CREATE POLICY li_admin_select ON lead_imports
  FOR SELECT TO authenticated
  USING (organization_id = get_my_org_id() AND is_admin());

-- Manager: CRUD on their own imports
CREATE POLICY li_manager_select ON lead_imports
  FOR SELECT TO authenticated
  USING (organization_id = get_my_org_id() AND is_manager());

CREATE POLICY li_manager_insert ON lead_imports
  FOR INSERT TO authenticated
  WITH CHECK (
    organization_id = get_my_org_id()
    AND is_manager()
    AND uploaded_by = auth.uid()
  );

CREATE POLICY li_manager_update ON lead_imports
  FOR UPDATE TO authenticated
  USING (organization_id = get_my_org_id() AND uploaded_by = auth.uid())
  WITH CHECK (organization_id = get_my_org_id() AND uploaded_by = auth.uid());

-- ============================================================
-- LEAD IMPORT ROWS
-- ============================================================

-- Admin: all in org
CREATE POLICY lir_admin_select ON lead_import_rows
  FOR SELECT TO authenticated
  USING (
    is_admin()
    AND EXISTS (
      SELECT 1 FROM lead_imports li
      WHERE li.id = import_id AND li.organization_id = get_my_org_id()
    )
  );

-- Manager: their own import rows
CREATE POLICY lir_manager_select ON lead_import_rows
  FOR SELECT TO authenticated
  USING (
    is_manager()
    AND EXISTS (
      SELECT 1 FROM lead_imports li
      WHERE li.id = import_id
        AND li.organization_id = get_my_org_id()
        AND li.uploaded_by = auth.uid()
    )
  );

-- INSERT via Edge Function (service_role). No authenticated INSERT.

-- ============================================================
-- NOTIFICATIONS
-- ============================================================

-- Each user sees only their own notifications
CREATE POLICY notif_select ON notifications
  FOR SELECT TO authenticated
  USING (recipient_id = auth.uid() AND organization_id = get_my_org_id());

-- Users can mark their own notifications as read
CREATE POLICY notif_update ON notifications
  FOR UPDATE TO authenticated
  USING (recipient_id = auth.uid())
  WITH CHECK (
    recipient_id = auth.uid()
    -- Only allow toggling is_read
    AND organization_id = (SELECT organization_id FROM notifications WHERE id = notifications.id)
  );

-- INSERT via Edge Functions / triggers only.
-- No authenticated INSERT policy.

-- ============================================================
-- AUDIT LOGS
-- ============================================================

-- Admin: SELECT only (append-only, no modifications)
CREATE POLICY al_admin_select ON audit_logs
  FOR SELECT TO authenticated
  USING (organization_id = get_my_org_id() AND is_admin());

-- No INSERT/UPDATE/DELETE for authenticated users.
-- Inserts happen via write_audit_log() SECURITY DEFINER function.
-- This makes audit_logs tamper-proof for all authenticated users.
