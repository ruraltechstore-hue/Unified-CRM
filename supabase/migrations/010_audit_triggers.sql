-- ============================================================
-- MIGRATION 010: Audit Triggers
-- ============================================================
-- Captures INSERT, UPDATE, DELETE on key tables into audit_logs.
-- SECURITY DEFINER ensures the write bypasses RLS on audit_logs.
-- actor_id is pulled from auth.uid() inside the trigger.
-- ============================================================

-- ============================================================
-- Generic audit trigger function
-- Attach to any table. Uses TG_TABLE_NAME automatically.
-- ============================================================
CREATE OR REPLACE FUNCTION audit_trigger_fn()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_org_id   UUID;
  v_actor_id UUID;
  v_action   audit_action;
  v_old_data JSONB;
  v_new_data JSONB;
  v_record_id UUID;
BEGIN
  v_actor_id := auth.uid();
  v_action   := TG_OP::audit_action;

  IF TG_OP = 'DELETE' THEN
    v_record_id := OLD.id;
    v_old_data  := to_jsonb(OLD);
    -- Attempt to get org_id from old row
    v_org_id    := (to_jsonb(OLD)->>'organization_id')::UUID;
    IF v_org_id IS NULL THEN
      v_org_id  := get_my_org_id();
    END IF;
  ELSE
    v_record_id := NEW.id;
    v_new_data  := to_jsonb(NEW);
    IF TG_OP = 'UPDATE' THEN v_old_data := to_jsonb(OLD); END IF;
    v_org_id    := (to_jsonb(NEW)->>'organization_id')::UUID;
    IF v_org_id IS NULL THEN
      v_org_id  := get_my_org_id();
    END IF;
  END IF;

  INSERT INTO audit_logs (organization_id, actor_id, action, table_name, record_id, old_data, new_data)
  VALUES (v_org_id, v_actor_id, v_action, TG_TABLE_NAME, v_record_id, v_old_data, v_new_data);

  IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$$;

-- ============================================================
-- Attach audit trigger to key tables
-- ============================================================

-- Leads (full audit)
CREATE TRIGGER trg_audit_leads
  AFTER INSERT OR UPDATE OR DELETE ON leads
  FOR EACH ROW EXECUTE FUNCTION audit_trigger_fn();

-- Lead Assignments
CREATE TRIGGER trg_audit_lead_assignments
  AFTER INSERT OR UPDATE ON lead_assignments
  FOR EACH ROW EXECUTE FUNCTION audit_trigger_fn();

-- Teams
CREATE TRIGGER trg_audit_teams
  AFTER INSERT OR UPDATE OR DELETE ON teams
  FOR EACH ROW EXECUTE FUNCTION audit_trigger_fn();

-- Team Members
CREATE TRIGGER trg_audit_team_members
  AFTER INSERT OR UPDATE OR DELETE ON team_members
  FOR EACH ROW EXECUTE FUNCTION audit_trigger_fn();

-- Profiles (track deactivation, role changes - service_role only)
CREATE TRIGGER trg_audit_profiles
  AFTER UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION audit_trigger_fn();

-- Invitations
CREATE TRIGGER trg_audit_invitations
  AFTER INSERT OR UPDATE ON invitations
  FOR EACH ROW EXECUTE FUNCTION audit_trigger_fn();

-- ============================================================
-- NOTIFICATION TRIGGER: fire when a lead is assigned
-- ============================================================
CREATE OR REPLACE FUNCTION notify_on_lead_assignment()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_lead      leads%ROWTYPE;
  v_org_id    UUID;
  v_notif_type notification_type;
BEGIN
  SELECT * INTO v_lead FROM leads WHERE id = NEW.lead_id;
  v_org_id := v_lead.organization_id;

  -- Determine if this is a new assignment or a reassignment
  IF EXISTS (
    SELECT 1 FROM lead_assignments
    WHERE lead_id = NEW.lead_id AND status = 'reassigned'
    LIMIT 1
  ) THEN
    v_notif_type := 'lead_reassigned';
  ELSE
    v_notif_type := 'lead_assigned';
  END IF;

  INSERT INTO notifications (organization_id, recipient_id, type, title, body, metadata)
  VALUES (
    v_org_id,
    NEW.assigned_to,
    v_notif_type,
    'New lead assigned: ' || v_lead.full_name,
    'A lead has been assigned to you by your manager.',
    jsonb_build_object(
      'lead_id',       NEW.lead_id,
      'assignment_id', NEW.id,
      'lead_name',     v_lead.full_name
    )
  );

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_notify_lead_assignment
  AFTER INSERT ON lead_assignments
  FOR EACH ROW
  WHEN (NEW.status = 'active')
  EXECUTE FUNCTION notify_on_lead_assignment();

-- ============================================================
-- NOTIFICATION TRIGGER: fire when a follow-up is due soon
-- (This is a placeholder; in production use a scheduled Edge Function)
-- ============================================================
CREATE OR REPLACE FUNCTION notify_on_follow_up_due()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
BEGIN
  -- Only notify when status changes to 'overdue'
  IF NEW.status = 'overdue' AND OLD.status = 'pending' THEN
    INSERT INTO notifications (organization_id, recipient_id, type, title, body, metadata)
    VALUES (
      NEW.organization_id,
      NEW.assigned_to,
      'follow_up_overdue',
      'Overdue follow-up: ' || NEW.title,
      'A follow-up is past its due date.',
      jsonb_build_object(
        'follow_up_id', NEW.id,
        'lead_id',      NEW.lead_id,
        'due_at',       NEW.due_at
      )
    );
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_notify_follow_up_overdue
  AFTER UPDATE ON follow_ups
  FOR EACH ROW
  WHEN (NEW.status = 'overdue' AND OLD.status = 'pending')
  EXECUTE FUNCTION notify_on_follow_up_due();
