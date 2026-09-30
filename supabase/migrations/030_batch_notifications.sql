-- ============================================================
-- MIGRATION 030: Batch Notifications for Lead Assignments
-- ============================================================

DROP TRIGGER IF EXISTS trg_notify_lead_assignment ON lead_assignments;
DROP FUNCTION IF EXISTS notify_on_lead_assignment();

CREATE OR REPLACE FUNCTION notify_on_lead_assignments_batch()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
BEGIN
  -- Insert one notification per recipient in the batch
  INSERT INTO notifications (organization_id, recipient_id, type, title, body, metadata)
  SELECT
    l.organization_id,
    n.assigned_to,
    'lead_assigned',
    'New leads assigned',
    'You have been assigned ' || COUNT(*) || ' new lead(s) by your manager.',
    jsonb_build_object('count', COUNT(*))
  FROM new_assignments n
  JOIN leads l ON l.id = n.lead_id
  WHERE n.status = 'active'
  GROUP BY l.organization_id, n.assigned_to;
  
  RETURN NULL;
END;
$$;

CREATE TRIGGER trg_notify_lead_assignments_batch
  AFTER INSERT ON lead_assignments
  REFERENCING NEW TABLE AS new_assignments
  FOR EACH STATEMENT
  EXECUTE FUNCTION notify_on_lead_assignments_batch();
