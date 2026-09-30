-- ============================================================
-- MIGRATION 034: Follow-up Notifications
-- ============================================================

CREATE OR REPLACE FUNCTION mark_overdue_follow_ups()
RETURNS INT LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_count INT := 0;
  r RECORD;
BEGIN
  FOR r IN 
    SELECT id, assigned_to, organization_id, title
    FROM follow_ups
    WHERE status = 'pending' AND due_at < NOW()
  LOOP
    -- Update status
    UPDATE follow_ups SET status = 'overdue', updated_at = NOW() WHERE id = r.id;
    
    -- Create notification
    INSERT INTO notifications (organization_id, recipient_id, type, title, body, metadata)
    VALUES (
      r.organization_id, 
      r.assigned_to, 
      'follow_up_overdue', 
      'Overdue Follow-up', 
      'Your follow-up "' || r.title || '" is overdue.',
      jsonb_build_object('follow_up_id', r.id)
    );
    
    v_count := v_count + 1;
  END LOOP;
  
  RETURN v_count;
END;
$$;

COMMENT ON FUNCTION mark_overdue_follow_ups() IS
  'Called by a pg_cron job. Marks past-due pending follow_ups as overdue and sends follow_up_overdue notifications.';
