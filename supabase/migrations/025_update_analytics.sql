-- ============================================================
-- MIGRATION 025: Update Analytics for Branches
-- ============================================================

-- Manager: Team dashboard (branch scoped)
CREATE OR REPLACE FUNCTION analytics_manager_dashboard(
  p_from TIMESTAMPTZ DEFAULT NOW() - INTERVAL '30 days',
  p_to   TIMESTAMPTZ DEFAULT NOW()
)
RETURNS JSON LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_org_id UUID := get_my_org_id();
  v_uid    UUID := auth.uid();
BEGIN
  IF NOT is_manager() THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Manager access required';
  END IF;

  RETURN (
    SELECT json_build_object(
      'period', json_build_object('from', p_from, 'to', p_to),

      'my_teams', (
        SELECT COUNT(*) FROM teams 
        WHERE branch_id IN (SELECT id FROM branches WHERE manager_id = v_uid) 
          AND is_active = TRUE
      ),

      'my_lead_executives', (
        SELECT COUNT(DISTINCT tm.profile_id)
        FROM teams t
        JOIN team_members tm ON tm.team_id = t.id AND tm.status = 'active'
        WHERE t.branch_id IN (SELECT id FROM branches WHERE manager_id = v_uid)
      ),

      'leads', json_build_object(
        'total', (
          SELECT COUNT(DISTINCT l.id)
          FROM leads l
          WHERE l.organization_id = v_org_id 
            AND l.branch_id IN (SELECT id FROM branches WHERE manager_id = v_uid)
            AND l.archived_at IS NULL
        ),
        'created_in_period', (
          SELECT COUNT(*) FROM leads
          WHERE organization_id = v_org_id
            AND branch_id IN (SELECT id FROM branches WHERE manager_id = v_uid)
            AND created_at BETWEEN p_from AND p_to
        ),
        'converted', (
          SELECT COUNT(DISTINCT l.id)
          FROM leads l
          WHERE l.status = 'converted' 
            AND l.organization_id = v_org_id
            AND l.branch_id IN (SELECT id FROM branches WHERE manager_id = v_uid)
        )
      ),

      'follow_ups', json_build_object(
        'pending', (
          SELECT COUNT(DISTINCT fu.id) FROM follow_ups fu
          JOIN leads l ON l.id = fu.lead_id
          WHERE fu.organization_id = v_org_id
            AND l.branch_id IN (SELECT id FROM branches WHERE manager_id = v_uid)
            AND fu.status = 'pending' AND fu.due_at >= NOW()
        ),
        'overdue', (
          SELECT COUNT(DISTINCT fu.id) FROM follow_ups fu
          JOIN leads l ON l.id = fu.lead_id
          WHERE fu.organization_id = v_org_id
            AND l.branch_id IN (SELECT id FROM branches WHERE manager_id = v_uid)
            AND fu.status IN ('pending', 'overdue') AND fu.due_at < NOW()
        )
      )
    )
  );
END;
$$;

-- Manager: Employee workload (branch scoped)
CREATE OR REPLACE FUNCTION analytics_manager_employee_workload()
RETURNS JSON LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_org_id UUID := get_my_org_id();
  v_uid    UUID := auth.uid();
BEGIN
  IF NOT is_manager() THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Manager access required';
  END IF;

  RETURN (
    SELECT json_agg(row_to_json(r))
    FROM (
      SELECT
        p.id                          AS profile_id,
        p.full_name,
        COUNT(DISTINCT la.id) FILTER (WHERE la.status = 'active')                           AS active_leads,
        COUNT(DISTINCT la.id) FILTER (WHERE la.status = 'active' AND l.status = 'converted') AS converted,
        COUNT(DISTINCT fu.id) FILTER (WHERE fu.status = 'pending' AND fu.due_at >= NOW())    AS pending_follow_ups,
        COUNT(DISTINCT fu.id) FILTER (WHERE fu.status IN ('pending','overdue') AND fu.due_at < NOW()) AS overdue_follow_ups,
        CASE
          WHEN COUNT(DISTINCT la.id) FILTER (WHERE la.status = 'active') = 0 THEN 0
          ELSE ROUND(
            (COUNT(DISTINCT la.id) FILTER (WHERE la.status = 'active' AND l.status = 'converted')::NUMERIC /
             COUNT(DISTINCT la.id) FILTER (WHERE la.status = 'active')) * 100, 2
          )
        END AS conversion_rate
      FROM profiles p
      JOIN team_members tm ON tm.profile_id = p.id AND tm.status = 'active'
      JOIN teams t ON t.id = tm.team_id AND t.branch_id IN (SELECT id FROM branches WHERE manager_id = v_uid)
      LEFT JOIN lead_assignments la ON la.assigned_to = p.id
      LEFT JOIN leads l ON l.id = la.lead_id AND l.archived_at IS NULL
      LEFT JOIN follow_ups fu ON fu.assigned_to = p.id AND fu.organization_id = v_org_id
      WHERE p.organization_id = v_org_id AND p.role = 'lead_executive'
      GROUP BY p.id, p.full_name
      ORDER BY active_leads DESC
    ) r
  );
END;
$$;
