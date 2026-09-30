-- ============================================================
-- MIGRATION 031: Admin Branch Analytics
-- ============================================================

CREATE OR REPLACE FUNCTION analytics_admin_dashboard(
  p_from TIMESTAMPTZ DEFAULT NOW() - INTERVAL '30 days',
  p_to   TIMESTAMPTZ DEFAULT NOW()
)
RETURNS JSON LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_org_id UUID := get_my_org_id();
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Admin access required';
  END IF;

  RETURN (
    SELECT json_build_object(
      'period', json_build_object('from', p_from, 'to', p_to),

      'users', json_build_object(
        'total',         (SELECT COUNT(*) FROM profiles WHERE organization_id = v_org_id),
        'active',        (SELECT COUNT(*) FROM profiles WHERE organization_id = v_org_id AND is_active = TRUE),
        'admins',        (SELECT COUNT(*) FROM profiles WHERE organization_id = v_org_id AND role = 'admin'),
        'managers',      (SELECT COUNT(*) FROM profiles WHERE organization_id = v_org_id AND role = 'manager'),
        'lead_executives',(SELECT COUNT(*) FROM profiles WHERE organization_id = v_org_id AND role = 'lead_executive')
      ),

      'leads', json_build_object(
        'total',         (SELECT COUNT(*) FROM leads WHERE organization_id = v_org_id AND archived_at IS NULL),
        'created_in_period', (SELECT COUNT(*) FROM leads WHERE organization_id = v_org_id AND created_at BETWEEN p_from AND p_to),
        'converted',     (SELECT COUNT(*) FROM leads WHERE organization_id = v_org_id AND status = 'converted'),
        'active',        (SELECT COUNT(*) FROM leads WHERE organization_id = v_org_id AND archived_at IS NULL AND status NOT IN ('converted','lost','invalid'))
      ),

      'conversion_rate', (
        SELECT CASE
          WHEN COUNT(*) = 0 THEN 0
          ELSE ROUND((COUNT(*) FILTER (WHERE status = 'converted')::NUMERIC / COUNT(*)) * 100, 2)
        END
        FROM leads WHERE organization_id = v_org_id AND archived_at IS NULL
      ),

      'lead_status_distribution', (
        SELECT COALESCE(json_agg(row_to_json(r)), '[]'::json)
        FROM (
          SELECT status, COUNT(*) as count
          FROM leads
          WHERE organization_id = v_org_id AND archived_at IS NULL
          GROUP BY status ORDER BY count DESC
        ) r
      ),

      'branches_distribution', (
        SELECT COALESCE(json_agg(row_to_json(b)), '[]'::json)
        FROM (
          SELECT br.name, COUNT(l.id) as leads_count
          FROM branches br
          LEFT JOIN leads l ON l.branch_id = br.id AND l.archived_at IS NULL
          WHERE br.organization_id = v_org_id
          GROUP BY br.id, br.name
          ORDER BY leads_count DESC
        ) b
      ),

      'teams', json_build_object(
        'total', (SELECT COUNT(*) FROM teams WHERE organization_id = v_org_id AND is_active = TRUE)
      ),

      'follow_ups', json_build_object(
        'overdue', (
          SELECT COUNT(*) FROM follow_ups
          WHERE organization_id = v_org_id AND status IN ('pending', 'overdue') AND due_at < NOW()
        )
      )
    )
  );
END;
$$;
