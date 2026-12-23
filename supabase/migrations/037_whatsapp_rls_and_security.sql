-- ============================================================
-- MIGRATION 037: WhatsApp RLS Policies + Existing CRM Security Fixes
-- ============================================================
-- Covers:
--   1. Complete RLS isolation for all WhatsApp tables (org / branch / assigned).
--   2. Hardening existing SECURITY DEFINER RPCs:
--      - assign_lead (auth + branch check + safe unassignment when p_assigned_to IS NULL)
--      - bulk_assign_leads (auth + branch check)
--      - update_lead_status (auth + org/branch/assignment check)
--      - provision_employee_account (prevent manager privilege escalation / cross-branch provisioning)
--   3. Fix analytics_admin_team_performance() for branch-era teams (nullable teams.manager_id).
--   4. Ensure branch_covers storage bucket exists.
-- ============================================================

-- ============================================================
-- 1. BRANCH-AWARE HELPER
-- ============================================================
CREATE OR REPLACE FUNCTION is_manager_of_branch(p_branch_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM branches
    WHERE id = p_branch_id
      AND organization_id = get_my_org_id()
      AND manager_id = auth.uid()
  );
$$;

GRANT EXECUTE ON FUNCTION is_manager_of_branch(UUID) TO authenticated;

-- ============================================================
-- 2. ENABLE RLS ON ALL WHATSAPP TABLES
-- ============================================================
ALTER TABLE whatsapp_accounts            ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_templates           ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_conversations       ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_messages            ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_message_events      ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_campaigns           ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_campaign_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_webhook_events      ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_employee_quotas     ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_suppression_list    ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_unmatched_contacts  ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- 3. whatsapp_accounts
-- Org users can read non-secret metadata; only admins can update.
-- ============================================================
DROP POLICY IF EXISTS wa_accounts_select ON whatsapp_accounts;
CREATE POLICY wa_accounts_select ON whatsapp_accounts
  FOR SELECT TO authenticated
  USING (organization_id = get_my_org_id());

DROP POLICY IF EXISTS wa_accounts_admin_all ON whatsapp_accounts;
CREATE POLICY wa_accounts_admin_all ON whatsapp_accounts
  FOR ALL TO authenticated
  USING (organization_id = get_my_org_id() AND is_admin())
  WITH CHECK (organization_id = get_my_org_id() AND is_admin());

-- ============================================================
-- 4. whatsapp_templates
-- All authenticated users in org can read templates; admin manages.
-- ============================================================
DROP POLICY IF EXISTS wa_templates_select ON whatsapp_templates;
CREATE POLICY wa_templates_select ON whatsapp_templates
  FOR SELECT TO authenticated
  USING (organization_id = get_my_org_id());

DROP POLICY IF EXISTS wa_templates_admin_all ON whatsapp_templates;
CREATE POLICY wa_templates_admin_all ON whatsapp_templates
  FOR ALL TO authenticated
  USING (organization_id = get_my_org_id() AND is_admin())
  WITH CHECK (organization_id = get_my_org_id() AND is_admin());

-- ============================================================
-- 5. whatsapp_conversations
-- Admin: all org conversations.
-- Manager: branch conversations only.
-- Lead Executive: assigned conversations or conversations for assigned leads.
-- ============================================================
DROP POLICY IF EXISTS wa_conv_admin_all ON whatsapp_conversations;
CREATE POLICY wa_conv_admin_all ON whatsapp_conversations
  FOR ALL TO authenticated
  USING (organization_id = get_my_org_id() AND is_admin())
  WITH CHECK (organization_id = get_my_org_id() AND is_admin());

DROP POLICY IF EXISTS wa_conv_manager_select ON whatsapp_conversations;
CREATE POLICY wa_conv_manager_select ON whatsapp_conversations
  FOR SELECT TO authenticated
  USING (
    organization_id = get_my_org_id()
    AND is_manager()
    AND branch_id IS NOT NULL
    AND is_manager_of_branch(branch_id)
  );

DROP POLICY IF EXISTS wa_conv_manager_update ON whatsapp_conversations;
CREATE POLICY wa_conv_manager_update ON whatsapp_conversations
  FOR UPDATE TO authenticated
  USING (
    organization_id = get_my_org_id()
    AND is_manager()
    AND branch_id IS NOT NULL
    AND is_manager_of_branch(branch_id)
  )
  WITH CHECK (
    organization_id = get_my_org_id()
    AND is_manager()
    AND branch_id IS NOT NULL
    AND is_manager_of_branch(branch_id)
  );

DROP POLICY IF EXISTS wa_conv_le_select ON whatsapp_conversations;
CREATE POLICY wa_conv_le_select ON whatsapp_conversations
  FOR SELECT TO authenticated
  USING (
    organization_id = get_my_org_id()
    AND is_lead_executive()
    AND (
      assigned_to = auth.uid()
      OR (lead_id IS NOT NULL AND is_lead_assigned_to_me(lead_id))
    )
  );

DROP POLICY IF EXISTS wa_conv_le_update ON whatsapp_conversations;
CREATE POLICY wa_conv_le_update ON whatsapp_conversations
  FOR UPDATE TO authenticated
  USING (
    organization_id = get_my_org_id()
    AND is_lead_executive()
    AND (
      assigned_to = auth.uid()
      OR (lead_id IS NOT NULL AND is_lead_assigned_to_me(lead_id))
    )
  )
  WITH CHECK (
    organization_id = get_my_org_id()
    AND is_lead_executive()
    AND (
      assigned_to = auth.uid()
      OR (lead_id IS NOT NULL AND is_lead_assigned_to_me(lead_id))
    )
  );

-- ============================================================
-- 6. whatsapp_messages
-- Read-only from client; writes go through secure Edge Functions (service_role).
-- ============================================================
DROP POLICY IF EXISTS wa_msg_admin_select ON whatsapp_messages;
CREATE POLICY wa_msg_admin_select ON whatsapp_messages
  FOR SELECT TO authenticated
  USING (organization_id = get_my_org_id() AND is_admin());

DROP POLICY IF EXISTS wa_msg_manager_select ON whatsapp_messages;
CREATE POLICY wa_msg_manager_select ON whatsapp_messages
  FOR SELECT TO authenticated
  USING (
    organization_id = get_my_org_id()
    AND is_manager()
    AND branch_id IS NOT NULL
    AND is_manager_of_branch(branch_id)
  );

DROP POLICY IF EXISTS wa_msg_le_select ON whatsapp_messages;
CREATE POLICY wa_msg_le_select ON whatsapp_messages
  FOR SELECT TO authenticated
  USING (
    organization_id = get_my_org_id()
    AND is_lead_executive()
    AND (
      employee_id = auth.uid()
      OR (lead_id IS NOT NULL AND is_lead_assigned_to_me(lead_id))
      OR EXISTS (
        SELECT 1 FROM whatsapp_conversations c
        WHERE c.id = conversation_id AND c.assigned_to = auth.uid()
      )
    )
  );

-- ============================================================
-- 7. whatsapp_message_events (immutable; read scoped to message visibility)
-- ============================================================
DROP POLICY IF EXISTS wa_msg_events_admin_select ON whatsapp_message_events;
CREATE POLICY wa_msg_events_admin_select ON whatsapp_message_events
  FOR SELECT TO authenticated
  USING (organization_id = get_my_org_id() AND is_admin());

DROP POLICY IF EXISTS wa_msg_events_manager_select ON whatsapp_message_events;
CREATE POLICY wa_msg_events_manager_select ON whatsapp_message_events
  FOR SELECT TO authenticated
  USING (
    organization_id = get_my_org_id()
    AND is_manager()
    AND EXISTS (
      SELECT 1 FROM whatsapp_messages m
      WHERE m.id = message_id AND m.branch_id IS NOT NULL AND is_manager_of_branch(m.branch_id)
    )
  );

-- ============================================================
-- 8. whatsapp_campaigns & whatsapp_campaign_recipients
-- Admin: full CRUD in org.
-- Manager: read branch campaigns & recipients (no org-wide access).
-- ============================================================
DROP POLICY IF EXISTS wa_campaigns_admin_all ON whatsapp_campaigns;
CREATE POLICY wa_campaigns_admin_all ON whatsapp_campaigns
  FOR ALL TO authenticated
  USING (organization_id = get_my_org_id() AND is_admin())
  WITH CHECK (organization_id = get_my_org_id() AND is_admin());

DROP POLICY IF EXISTS wa_campaigns_manager_select ON whatsapp_campaigns;
CREATE POLICY wa_campaigns_manager_select ON whatsapp_campaigns
  FOR SELECT TO authenticated
  USING (
    organization_id = get_my_org_id()
    AND is_manager()
    AND branch_id IS NOT NULL
    AND is_manager_of_branch(branch_id)
  );

DROP POLICY IF EXISTS wa_camp_rec_admin_all ON whatsapp_campaign_recipients;
CREATE POLICY wa_camp_rec_admin_all ON whatsapp_campaign_recipients
  FOR ALL TO authenticated
  USING (organization_id = get_my_org_id() AND is_admin())
  WITH CHECK (organization_id = get_my_org_id() AND is_admin());

DROP POLICY IF EXISTS wa_camp_rec_manager_select ON whatsapp_campaign_recipients;
CREATE POLICY wa_camp_rec_manager_select ON whatsapp_campaign_recipients
  FOR SELECT TO authenticated
  USING (
    organization_id = get_my_org_id()
    AND is_manager()
    AND branch_id IS NOT NULL
    AND is_manager_of_branch(branch_id)
  );

-- ============================================================
-- 9. whatsapp_webhook_events (Admin read-only; service_role inserts)
-- ============================================================
DROP POLICY IF EXISTS wa_webhook_admin_select ON whatsapp_webhook_events;
CREATE POLICY wa_webhook_admin_select ON whatsapp_webhook_events
  FOR SELECT TO authenticated
  USING (organization_id = get_my_org_id() AND is_admin());

-- ============================================================
-- 10. whatsapp_employee_quotas
-- Admin: full CRUD in org.
-- Manager: SELECT branch employees' quotas.
-- Lead Executive: SELECT own quota only.
-- ============================================================
DROP POLICY IF EXISTS wa_quotas_admin_all ON whatsapp_employee_quotas;
CREATE POLICY wa_quotas_admin_all ON whatsapp_employee_quotas
  FOR ALL TO authenticated
  USING (organization_id = get_my_org_id() AND is_admin())
  WITH CHECK (organization_id = get_my_org_id() AND is_admin());

DROP POLICY IF EXISTS wa_quotas_manager_select ON whatsapp_employee_quotas;
CREATE POLICY wa_quotas_manager_select ON whatsapp_employee_quotas
  FOR SELECT TO authenticated
  USING (
    organization_id = get_my_org_id()
    AND is_manager()
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.id = profile_id
        AND p.branch_id IS NOT NULL
        AND is_manager_of_branch(p.branch_id)
    )
  );

DROP POLICY IF EXISTS wa_quotas_self_select ON whatsapp_employee_quotas;
CREATE POLICY wa_quotas_self_select ON whatsapp_employee_quotas
  FOR SELECT TO authenticated
  USING (organization_id = get_my_org_id() AND profile_id = auth.uid());

-- ============================================================
-- 11. whatsapp_suppression_list (Opt-out records)
-- Admin: full CRUD in org. Manager: read-only (to see why sends skip).
-- ============================================================
DROP POLICY IF EXISTS wa_suppression_admin_all ON whatsapp_suppression_list;
CREATE POLICY wa_suppression_admin_all ON whatsapp_suppression_list
  FOR ALL TO authenticated
  USING (organization_id = get_my_org_id() AND is_admin())
  WITH CHECK (organization_id = get_my_org_id() AND is_admin());

DROP POLICY IF EXISTS wa_suppression_manager_select ON whatsapp_suppression_list;
CREATE POLICY wa_suppression_manager_select ON whatsapp_suppression_list
  FOR SELECT TO authenticated
  USING (organization_id = get_my_org_id() AND is_manager());

-- ============================================================
-- 12. whatsapp_unmatched_contacts (Admin only)
-- ============================================================
DROP POLICY IF EXISTS wa_unmatched_admin_all ON whatsapp_unmatched_contacts;
CREATE POLICY wa_unmatched_admin_all ON whatsapp_unmatched_contacts
  FOR ALL TO authenticated
  USING (organization_id = get_my_org_id() AND is_admin())
  WITH CHECK (organization_id = get_my_org_id() AND is_admin());

-- ============================================================
-- 13. HARDEN EXISTING SECURITY DEFINER RPCs
-- Fixes identified security/functional bugs without breaking UI.
-- ============================================================

-- 13a. assign_lead: enforce org/branch auth + cleanly support unassignment (p_assigned_to IS NULL)
CREATE OR REPLACE FUNCTION assign_lead(
  p_lead_id       UUID,
  p_assigned_to   UUID,
  p_assigned_by   UUID,
  p_team_id       UUID DEFAULT NULL,
  p_notes         TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_lead          leads%ROWTYPE;
  v_assignment_id UUID;
  v_caller_id     UUID := auth.uid();
  v_caller_role   user_role := get_my_role();
  v_caller_org    UUID := get_my_org_id();
  v_is_service    BOOLEAN := (current_setting('request.jwt.claim.role', true) = 'service_role');
  v_actor         UUID;
BEGIN
  SELECT * INTO v_lead FROM leads WHERE id = p_lead_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lead % not found', p_lead_id;
  END IF;

  IF NOT v_is_service THEN
    IF v_caller_id IS NULL OR v_caller_org IS DISTINCT FROM v_lead.organization_id THEN
      RAISE EXCEPTION 'UNAUTHORIZED: Cannot assign lead outside your organization';
    END IF;

    IF v_caller_role = 'admin' THEN
      NULL;
    ELSIF v_caller_role = 'manager' THEN
      IF v_lead.branch_id IS NULL OR NOT is_manager_of_branch(v_lead.branch_id) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Cannot assign lead outside your branch';
      END IF;
    ELSE
      RAISE EXCEPTION 'UNAUTHORIZED: Only admins and managers can assign leads';
    END IF;

    v_actor := v_caller_id;
  ELSE
    v_actor := p_assigned_by;
  END IF;

  IF p_assigned_to IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM profiles
      WHERE id = p_assigned_to
        AND organization_id = v_lead.organization_id
        AND is_active = TRUE
    ) THEN
      RAISE EXCEPTION 'Target assignee not found in this organization';
    END IF;
  END IF;

  -- End any existing active assignment
  UPDATE lead_assignments
  SET status   = CASE WHEN p_assigned_to IS NULL THEN 'unassigned'::assignment_status ELSE 'reassigned'::assignment_status END,
      ended_at = NOW()
  WHERE lead_id = p_lead_id
    AND status  = 'active';

  -- Keep WhatsApp conversation assignment aligned with lead assignment
  UPDATE whatsapp_conversations
  SET assigned_to = p_assigned_to
  WHERE lead_id = p_lead_id AND organization_id = v_lead.organization_id;

  -- If unassigning, return NULL instead of inserting a NULL assigned_to
  IF p_assigned_to IS NULL THEN
    RETURN NULL;
  END IF;

  INSERT INTO lead_assignments (lead_id, assigned_to, assigned_by, team_id, status, notes)
  VALUES (p_lead_id, p_assigned_to, v_actor, p_team_id, 'active', p_notes)
  RETURNING id INTO v_assignment_id;

  RETURN v_assignment_id;
END;
$$;

-- 13b. bulk_assign_leads: enforce auth via assign_lead + role pre-check
CREATE OR REPLACE FUNCTION bulk_assign_leads(
  p_lead_ids      UUID[],
  p_assigned_to   UUID,
  p_assigned_by   UUID,
  p_team_id       UUID DEFAULT NULL,
  p_notes         TEXT DEFAULT NULL
)
RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_lead_id    UUID;
  v_count      INT := 0;
  v_is_service BOOLEAN := (current_setting('request.jwt.claim.role', true) = 'service_role');
BEGIN
  IF NOT v_is_service AND (auth.uid() IS NULL OR get_my_role() NOT IN ('admin', 'manager')) THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only admins and managers can bulk assign leads';
  END IF;

  FOREACH v_lead_id IN ARRAY p_lead_ids LOOP
    PERFORM assign_lead(v_lead_id, p_assigned_to, p_assigned_by, p_team_id, p_notes);
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END;
$$;

-- 13c. update_lead_status: enforce org/branch/assignment authorization
CREATE OR REPLACE FUNCTION update_lead_status(
  p_lead_id    UUID,
  p_new_status lead_status,
  p_changed_by UUID,
  p_notes      TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_lead        leads%ROWTYPE;
  v_caller_id   UUID := auth.uid();
  v_caller_role user_role := get_my_role();
  v_caller_org  UUID := get_my_org_id();
  v_is_service  BOOLEAN := (current_setting('request.jwt.claim.role', true) = 'service_role');
  v_actor       UUID;
BEGIN
  SELECT * INTO v_lead FROM leads WHERE id = p_lead_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lead % not found', p_lead_id;
  END IF;

  IF NOT v_is_service THEN
    IF v_caller_id IS NULL OR v_caller_org IS DISTINCT FROM v_lead.organization_id THEN
      RAISE EXCEPTION 'UNAUTHORIZED: Lead outside your organization';
    END IF;

    IF v_caller_role = 'admin' THEN
      NULL;
    ELSIF v_caller_role = 'manager' THEN
      IF v_lead.branch_id IS NULL OR NOT is_manager_of_branch(v_lead.branch_id) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Lead outside your branch';
      END IF;
    ELSIF v_caller_role = 'lead_executive' THEN
      IF NOT is_lead_assigned_to_me(p_lead_id) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Lead not assigned to you';
      END IF;
    ELSE
      RAISE EXCEPTION 'UNAUTHORIZED';
    END IF;

    v_actor := v_caller_id;
  ELSE
    v_actor := p_changed_by;
  END IF;

  IF v_lead.status = p_new_status THEN
    RETURN;
  END IF;

  UPDATE leads SET status = p_new_status WHERE id = p_lead_id;

  INSERT INTO lead_status_history (lead_id, changed_by, old_status, new_status, notes)
  VALUES (p_lead_id, v_actor, v_lead.status, p_new_status, p_notes);
END;
$$;

-- 13d. provision_employee_account: prevent manager privilege escalation / cross-tenant provisioning
CREATE OR REPLACE FUNCTION provision_employee_account(
  p_email           TEXT,
  p_password        TEXT,
  p_full_name       TEXT,
  p_role            TEXT,
  p_organization_id UUID,
  p_team_id         UUID DEFAULT NULL,
  p_branch_id       UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE
  v_user_id     UUID;
  v_caller_role TEXT;
  v_caller_org  UUID;
  v_caller_id   UUID := auth.uid();
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT role::text, organization_id
  INTO v_caller_role, v_caller_org
  FROM public.profiles
  WHERE id = v_caller_id AND is_active = TRUE;

  IF v_caller_role NOT IN ('admin', 'manager') THEN
    RAISE EXCEPTION 'Unauthorized: Only admins and managers can provision employees';
  END IF;

  IF p_organization_id IS DISTINCT FROM v_caller_org THEN
    RAISE EXCEPTION 'Unauthorized: Cannot provision users in another organization';
  END IF;

  IF p_role NOT IN ('admin', 'manager', 'lead_executive') THEN
    RAISE EXCEPTION 'Invalid role specified';
  END IF;

  IF v_caller_role = 'manager' THEN
    IF p_role <> 'lead_executive' THEN
      RAISE EXCEPTION 'Unauthorized: Managers can only provision lead executives';
    END IF;
    IF p_branch_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.branches
      WHERE id = p_branch_id AND organization_id = v_caller_org AND manager_id = v_caller_id
    ) THEN
      RAISE EXCEPTION 'Unauthorized: Managers can only provision users inside their own branch';
    END IF;
  END IF;

  IF p_team_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.teams
    WHERE id = p_team_id AND organization_id = v_caller_org
      AND (p_branch_id IS NULL OR branch_id = p_branch_id)
  ) THEN
    RAISE EXCEPTION 'Invalid team specified for this organisation/branch';
  END IF;

  v_user_id := gen_random_uuid();

  INSERT INTO auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at, confirmation_token, email_change,
    email_change_token_new, recovery_token
  )
  VALUES (
    v_user_id,
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    p_email,
    crypt(p_password, gen_salt('bf')),
    NOW(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('role', p_role, 'full_name', p_full_name, 'organization_id', v_caller_org, 'branch_id', p_branch_id),
    NOW(), NOW(), '', '', '', ''
  );

  INSERT INTO auth.identities (
    id, provider_id, user_id, identity_data, provider,
    last_sign_in_at, created_at, updated_at
  )
  VALUES (
    gen_random_uuid(),
    v_user_id::text,
    v_user_id,
    jsonb_build_object('sub', v_user_id, 'email', p_email),
    'email',
    NOW(), NOW(), NOW()
  );

  INSERT INTO public.profiles (id, organization_id, role, full_name, email, branch_id, is_active)
  VALUES (v_user_id, v_caller_org, p_role::public.user_role, p_full_name, p_email, p_branch_id, TRUE)
  ON CONFLICT (id) DO UPDATE SET
    organization_id = EXCLUDED.organization_id,
    role            = EXCLUDED.role,
    full_name       = EXCLUDED.full_name,
    email           = EXCLUDED.email,
    branch_id       = EXCLUDED.branch_id,
    is_active       = TRUE;

  IF p_team_id IS NOT NULL THEN
    INSERT INTO public.team_members (id, team_id, profile_id, status)
    VALUES (gen_random_uuid(), p_team_id, v_user_id, 'active');
  END IF;

  RETURN v_user_id;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'A user with this email already exists.';
  WHEN OTHERS THEN
    RAISE EXCEPTION 'Failed to provision employee: %', SQLERRM;
END;
$$;

-- 13e. Fix analytics_admin_team_performance() for branch-era teams (nullable teams.manager_id)
CREATE OR REPLACE FUNCTION analytics_admin_team_performance()
RETURNS JSON
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_org_id UUID := get_my_org_id();
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Admin access required';
  END IF;

  RETURN (
    SELECT COALESCE(json_agg(row_to_json(r)), '[]'::json)
    FROM (
      SELECT
        t.id AS team_id,
        t.name AS team_name,
        COALESCE(p_mgr.full_name, 'Unassigned') AS manager_name,
        b.name AS branch_name,
        COUNT(DISTINCT tm.profile_id) FILTER (WHERE tm.status = 'active') AS member_count,
        COUNT(DISTINCT la.lead_id) FILTER (WHERE la.status = 'active') AS active_leads,
        COUNT(DISTINCT l.id) FILTER (WHERE l.status = 'converted') AS converted_leads,
        CASE
          WHEN COUNT(DISTINCT la.lead_id) FILTER (WHERE la.status = 'active') = 0 THEN 0
          ELSE ROUND(
            (COUNT(DISTINCT l.id) FILTER (WHERE l.status = 'converted')::NUMERIC /
             COUNT(DISTINCT la.lead_id) FILTER (WHERE la.status = 'active')) * 100, 2
          )
        END AS conversion_rate
      FROM teams t
      LEFT JOIN branches b ON b.id = t.branch_id
      LEFT JOIN profiles p_mgr ON p_mgr.id = COALESCE(t.manager_id, b.manager_id)
      LEFT JOIN team_members tm ON tm.team_id = t.id
      LEFT JOIN lead_assignments la ON la.team_id = t.id
      LEFT JOIN leads l ON l.id = la.lead_id AND l.archived_at IS NULL
      WHERE t.organization_id = v_org_id
      GROUP BY t.id, t.name, p_mgr.full_name, b.name
      ORDER BY converted_leads DESC, active_leads DESC
    ) r
  );
END;
$$;

-- ============================================================
-- 14. ENSURE branch_covers STORAGE BUCKET EXISTS
-- ============================================================
INSERT INTO storage.buckets (id, name, public)
VALUES ('branch_covers', 'branch_covers', true)
ON CONFLICT (id) DO NOTHING;

DO $$ BEGIN
  CREATE POLICY "Allow authenticated uploads to branch_covers"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'branch_covers');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "Allow authenticated updates to branch_covers"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'branch_covers')
  WITH CHECK (bucket_id = 'branch_covers');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "Allow public read access to branch_covers"
  ON storage.objects FOR SELECT TO public
  USING (bucket_id = 'branch_covers');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ============================================================
-- 15. REVOKE PUBLIC EXECUTE ON PRIVILEGED RPCs
-- ============================================================
REVOKE EXECUTE ON FUNCTION assign_lead(UUID, UUID, UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION bulk_assign_leads(UUID[], UUID, UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION update_lead_status(UUID, lead_status, UUID, TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION provision_employee_account(TEXT, TEXT, TEXT, TEXT, UUID, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION assign_lead(UUID, UUID, UUID, UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION bulk_assign_leads(UUID[], UUID, UUID, UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION update_lead_status(UUID, lead_status, UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION provision_employee_account(TEXT, TEXT, TEXT, TEXT, UUID, UUID, UUID) TO authenticated, service_role;
