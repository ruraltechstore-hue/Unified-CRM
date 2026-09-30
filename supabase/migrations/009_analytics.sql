-- ============================================================
-- MIGRATION 009: Analytics Views and RPC Functions
-- ============================================================
-- All analytics are delivered as SECURITY DEFINER RPC functions.
-- Views are avoided as primary delivery because RLS on underlying
-- tables would be bypassed in views without SECURITY INVOKER.
-- Instead, each function enforces its own org/role check.
--
-- FORMULAS:
--   conversion_rate = (converted_leads / total_assigned_leads) * 100
--   overdue_rate    = (overdue_follow_ups / total_pending_follow_ups) * 100
-- ============================================================

-- ============================================================
-- ADMIN ANALYTICS
-- ============================================================

-- Admin: Company-wide dashboard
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
        SELECT json_agg(row_to_json(r))
        FROM (
          SELECT status, COUNT(*) as count
          FROM leads
          WHERE organization_id = v_org_id AND archived_at IS NULL
          GROUP BY status ORDER BY count DESC
        ) r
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

-- Admin: Team performance breakdown
CREATE OR REPLACE FUNCTION analytics_admin_team_performance()
RETURNS JSON LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_org_id UUID := get_my_org_id();
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Admin access required';
  END IF;

  RETURN (
    SELECT json_agg(row_to_json(r))
    FROM (
      SELECT
        t.id          AS team_id,
        t.name        AS team_name,
        p_mgr.full_name AS manager_name,
        COUNT(DISTINCT tm.profile_id) FILTER (WHERE tm.status = 'active') AS member_count,
        COUNT(DISTINCT la.lead_id) FILTER (WHERE la.status = 'active')    AS active_leads,
        COUNT(DISTINCT l.id) FILTER (WHERE l.status = 'converted')        AS converted_leads,
        CASE
          WHEN COUNT(DISTINCT la.lead_id) FILTER (WHERE la.status = 'active') = 0 THEN 0
          ELSE ROUND(
            (COUNT(DISTINCT l.id) FILTER (WHERE l.status = 'converted')::NUMERIC /
             COUNT(DISTINCT la.lead_id) FILTER (WHERE la.status = 'active')) * 100, 2
          )
        END AS conversion_rate
      FROM teams t
      JOIN profiles p_mgr ON p_mgr.id = t.manager_id
      LEFT JOIN team_members tm ON tm.team_id = t.id
      LEFT JOIN lead_assignments la ON la.team_id = t.id
      LEFT JOIN leads l ON l.id = la.lead_id AND l.archived_at IS NULL
      WHERE t.organization_id = v_org_id
      GROUP BY t.id, t.name, p_mgr.full_name
      ORDER BY converted_leads DESC
    ) r
  );
END;
$$;

-- ============================================================
-- MANAGER ANALYTICS
-- ============================================================

-- Manager: Team dashboard
CREATE OR REPLACE FUNCTION analytics_manager_dashboard(
  p_from TIMESTAMPTZ DEFAULT NOW() - INTERVAL '30 days',
  p_to   TIMESTAMPTZ DEFAULT NOW()
)
RETURNS JSON LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_org_id UUID := get_my_org_id();
BEGIN
  IF NOT is_manager() THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Manager access required';
  END IF;

  RETURN (
    SELECT json_build_object(
      'period', json_build_object('from', p_from, 'to', p_to),

      'my_teams', (
        SELECT COUNT(*) FROM teams WHERE manager_id = auth.uid() AND is_active = TRUE
      ),

      'my_lead_executives', (
        SELECT COUNT(DISTINCT tm.profile_id)
        FROM teams t
        JOIN team_members tm ON tm.team_id = t.id AND tm.status = 'active'
        WHERE t.manager_id = auth.uid()
      ),

      'leads', json_build_object(
        'total', (
          SELECT COUNT(DISTINCT l.id)
          FROM leads l
          JOIN lead_assignments la ON la.lead_id = l.id
          JOIN team_members tm ON tm.profile_id = la.assigned_to AND tm.status = 'active'
          JOIN teams t ON t.id = tm.team_id AND t.manager_id = auth.uid()
          WHERE l.organization_id = v_org_id AND l.archived_at IS NULL
        ),
        'created_in_period', (
          SELECT COUNT(*) FROM leads
          WHERE organization_id = v_org_id
            AND created_by = auth.uid()
            AND created_at BETWEEN p_from AND p_to
        ),
        'converted', (
          SELECT COUNT(DISTINCT l.id)
          FROM leads l
          JOIN lead_assignments la ON la.lead_id = l.id AND la.assigned_by = auth.uid()
          WHERE l.status = 'converted' AND l.organization_id = v_org_id
        )
      ),

      'follow_ups', json_build_object(
        'pending', (
          SELECT COUNT(*) FROM follow_ups
          WHERE organization_id = v_org_id
            AND status = 'pending' AND due_at >= NOW()
            AND created_by = auth.uid()
        ),
        'overdue', (
          SELECT COUNT(*) FROM follow_ups
          WHERE organization_id = v_org_id
            AND status IN ('pending', 'overdue') AND due_at < NOW()
            AND created_by = auth.uid()
        )
      )
    )
  );
END;
$$;

-- Manager: Employee workload
CREATE OR REPLACE FUNCTION analytics_manager_employee_workload()
RETURNS JSON LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_org_id UUID := get_my_org_id();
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
        COUNT(la.id) FILTER (WHERE la.status = 'active')                           AS active_leads,
        COUNT(la.id) FILTER (WHERE la.status = 'active' AND l.status = 'converted') AS converted,
        COUNT(fu.id) FILTER (WHERE fu.status = 'pending' AND fu.due_at >= NOW())    AS pending_follow_ups,
        COUNT(fu.id) FILTER (WHERE fu.status IN ('pending','overdue') AND fu.due_at < NOW()) AS overdue_follow_ups,
        CASE
          WHEN COUNT(la.id) FILTER (WHERE la.status = 'active') = 0 THEN 0
          ELSE ROUND(
            (COUNT(la.id) FILTER (WHERE la.status = 'active' AND l.status = 'converted')::NUMERIC /
             COUNT(la.id) FILTER (WHERE la.status = 'active')) * 100, 2
          )
        END AS conversion_rate
      FROM profiles p
      JOIN team_members tm ON tm.profile_id = p.id AND tm.status = 'active'
      JOIN teams t ON t.id = tm.team_id AND t.manager_id = auth.uid()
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

-- ============================================================
-- LEAD EXECUTIVE ANALYTICS
-- ============================================================

-- Lead Executive: personal dashboard
CREATE OR REPLACE FUNCTION analytics_le_dashboard(
  p_from TIMESTAMPTZ DEFAULT NOW() - INTERVAL '30 days',
  p_to   TIMESTAMPTZ DEFAULT NOW()
)
RETURNS JSON LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_org_id UUID := get_my_org_id();
  v_uid    UUID := auth.uid();
BEGIN
  IF NOT is_lead_executive() THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Lead Executive access required';
  END IF;

  RETURN (
    SELECT json_build_object(
      'period', json_build_object('from', p_from, 'to', p_to),

      'leads', json_build_object(
        'assigned', (
          SELECT COUNT(*) FROM lead_assignments
          WHERE assigned_to = v_uid AND status = 'active'
        ),
        'contacted', (
          SELECT COUNT(DISTINCT la.lead_id)
          FROM lead_assignments la
          JOIN leads l ON l.id = la.lead_id
          WHERE la.assigned_to = v_uid AND la.status = 'active'
            AND l.status IN ('contacted', 'interested', 'follow_up', 'qualified', 'converted')
        ),
        'converted', (
          SELECT COUNT(DISTINCT la.lead_id)
          FROM lead_assignments la
          JOIN leads l ON l.id = la.lead_id
          WHERE la.assigned_to = v_uid AND l.status = 'converted'
        ),
        'conversion_rate', (
          SELECT CASE
            WHEN COUNT(*) = 0 THEN 0
            ELSE ROUND(
              (COUNT(*) FILTER (WHERE l.status = 'converted')::NUMERIC / COUNT(*)) * 100, 2
            )
          END
          FROM lead_assignments la
          JOIN leads l ON l.id = la.lead_id
          WHERE la.assigned_to = v_uid
        )
      ),

      'follow_ups', json_build_object(
        'pending', (
          SELECT COUNT(*) FROM follow_ups
          WHERE assigned_to = v_uid AND status = 'pending' AND due_at >= NOW()
        ),
        'overdue', (
          SELECT COUNT(*) FROM follow_ups
          WHERE assigned_to = v_uid AND status IN ('pending','overdue') AND due_at < NOW()
        ),
        'completed', (
          SELECT COUNT(*) FROM follow_ups
          WHERE assigned_to = v_uid AND status = 'completed'
            AND completed_at BETWEEN p_from AND p_to
        )
      ),

      'interactions', json_build_object(
        'total_in_period', (
          SELECT COUNT(*) FROM lead_interactions
          WHERE performed_by = v_uid AND interacted_at BETWEEN p_from AND p_to
        ),
        'by_type', (
          SELECT json_agg(row_to_json(r))
          FROM (
            SELECT interaction_type, COUNT(*) AS count
            FROM lead_interactions
            WHERE performed_by = v_uid AND interacted_at BETWEEN p_from AND p_to
            GROUP BY interaction_type
          ) r
        )
      )
    )
  );
END;
$$;

-- ============================================================
-- GRANT RPC EXECUTION
-- ============================================================
GRANT EXECUTE ON FUNCTION analytics_admin_dashboard(TIMESTAMPTZ, TIMESTAMPTZ)  TO authenticated;
GRANT EXECUTE ON FUNCTION analytics_admin_team_performance()                    TO authenticated;
GRANT EXECUTE ON FUNCTION analytics_manager_dashboard(TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION analytics_manager_employee_workload()                 TO authenticated;
GRANT EXECUTE ON FUNCTION analytics_le_dashboard(TIMESTAMPTZ, TIMESTAMPTZ)     TO authenticated;

-- ============================================================
-- GRANT RPC for core functions
-- ============================================================
GRANT EXECUTE ON FUNCTION validate_invitation_token(TEXT)                       TO anon;  -- pre-auth flow
GRANT EXECUTE ON FUNCTION update_lead_status(UUID, lead_status, UUID, TEXT)     TO authenticated;
GRANT EXECUTE ON FUNCTION detect_lead_duplicate(UUID, TEXT, TEXT)               TO authenticated;
