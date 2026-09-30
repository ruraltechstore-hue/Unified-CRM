-- ============================================================
-- MIGRATION 011: Development Seed Data
-- ============================================================
-- FOR DEVELOPMENT ONLY. Do not run in production.
-- Auth users must be pre-created in Supabase Auth dashboard
-- OR via Supabase Admin API in your seeding script.
--
-- This file seeds:
--   1 organization
--   1 admin
--   1 manager
--   2 lead executives
--   2 teams
--   6 leads (mix of sources/statuses)
--   assignments, interactions, follow-ups
--
-- UUID values are FIXED for reproducible development state.
-- Replace with real auth.users UUIDs from your Supabase project.
-- ============================================================

-- ============================================================
-- 0. Wrap in a transaction for clean rollback on failure
-- ============================================================
BEGIN;

-- Fake an authenticated session for audit triggers
SELECT set_config('request.jwt.claims', '{"sub": "aaaaaaaa-0000-0000-0000-000000000001", "role": "authenticated"}', true);

-- ============================================================
-- 1. ORGANIZATION
-- ============================================================
INSERT INTO organizations (id, name, slug, is_active)
VALUES (
  '00000000-0000-0000-0000-000000000001',
  'Acme Corp (Dev)',
  'acme-corp-dev',
  TRUE
)
ON CONFLICT (id) DO NOTHING;

-- ============================================================
-- 2. PROFILES
-- NOTE: In Supabase, auth.users rows must exist first.
-- Run the companion seeding script (seed_auth_users.sql or
-- Supabase CLI script) before this migration to insert auth users
-- with these exact UUIDs and raw_user_meta_data.
--
-- Profile IDs match auth.users IDs exactly.
-- ============================================================

-- Admin
INSERT INTO profiles (id, organization_id, role, full_name, phone, is_active)
VALUES (
  'aaaaaaaa-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000001',
  'admin',
  'Alice Admin',
  '+911234567890',
  TRUE
) ON CONFLICT (id) DO NOTHING;

-- Manager
INSERT INTO profiles (id, organization_id, role, full_name, phone, is_active)
VALUES (
  'bbbbbbbb-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000001',
  'manager',
  'Bob Manager',
  '+911234567891',
  TRUE
) ON CONFLICT (id) DO NOTHING;

-- Lead Executive 1
INSERT INTO profiles (id, organization_id, role, full_name, phone, is_active)
VALUES (
  'cccccccc-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000001',
  'lead_executive',
  'Carol Executive',
  '+911234567892',
  TRUE
) ON CONFLICT (id) DO NOTHING;

-- Lead Executive 2
INSERT INTO profiles (id, organization_id, role, full_name, phone, is_active)
VALUES (
  'dddddddd-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000001',
  'lead_executive',
  'Dave Executive',
  '+911234567893',
  TRUE
) ON CONFLICT (id) DO NOTHING;

-- ============================================================
-- 3. TEAMS
-- ============================================================
INSERT INTO teams (id, organization_id, name, description, manager_id, is_active)
VALUES (
  'eeeeeeee-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000001',
  'Enterprise Sales',
  'Handles large enterprise accounts',
  'bbbbbbbb-0000-0000-0000-000000000001',
  TRUE
),
(
  'eeeeeeee-0000-0000-0000-000000000002',
  '00000000-0000-0000-0000-000000000001',
  'SMB Sales',
  'Handles small and medium business leads',
  'bbbbbbbb-0000-0000-0000-000000000001',
  TRUE
) ON CONFLICT (id) DO NOTHING;

-- ============================================================
-- 4. TEAM MEMBERS
-- ============================================================
INSERT INTO team_members (id, team_id, profile_id, status)
VALUES
  ('ffffffff-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000001', 'active'),
  ('ffffffff-0000-0000-0000-000000000002', 'eeeeeeee-0000-0000-0000-000000000002', 'dddddddd-0000-0000-0000-000000000001', 'active')
ON CONFLICT DO NOTHING;

-- ============================================================
-- 5. LEADS
-- ============================================================
INSERT INTO leads (id, organization_id, full_name, phone, email, company_name, source, category, location, status, priority, notes, created_by)
VALUES
  (
    '11111111-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000001',
    'Priya Sharma', '+919876543210', 'priya@tatatech.com',
    'Tata Tech', 'manual', 'Enterprise', 'Mumbai',
    'new', 'high', 'Interested in enterprise license', 'bbbbbbbb-0000-0000-0000-000000000001'
  ),
  (
    '11111111-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000001',
    'Rahul Verma', '+919876543211', 'rahul@startupxyz.in',
    'StartupXYZ', 'manual', 'SMB', 'Bangalore',
    'contacted', 'medium', 'Follow up next week', 'bbbbbbbb-0000-0000-0000-000000000001'
  ),
  (
    '11111111-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000001',
    'Anjali Gupta', '+919876543212', 'anjali@medcore.in',
    'MedCore India', 'csv_import', 'Healthcare', 'Hyderabad',
    'interested', 'urgent', 'Wants a demo ASAP', 'bbbbbbbb-0000-0000-0000-000000000001'
  ),
  (
    '11111111-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000001',
    'Vikram Singh', '+919876543213', 'vikram@logistics.co',
    'FastLogistics', 'referral', 'Logistics', 'Delhi',
    'follow_up', 'high', 'Called twice, busy', 'bbbbbbbb-0000-0000-0000-000000000001'
  ),
  (
    '11111111-0000-0000-0000-000000000005',
    '00000000-0000-0000-0000-000000000001',
    'Sunita Rao', '+919876543214', 'sunita@eduplus.org',
    'EduPlus', 'web_form', 'Education', 'Chennai',
    'converted', 'medium', 'Signed 12-month contract', 'bbbbbbbb-0000-0000-0000-000000000001'
  ),
  (
    '11111111-0000-0000-0000-000000000006',
    '00000000-0000-0000-0000-000000000001',
    'Mohit Khanna', '+919876543215', 'mohit@realtygroup.com',
    'Realty Group', 'cold_call', 'Real Estate', 'Pune',
    'not_interested', 'low', 'Declined, try again in Q2', 'bbbbbbbb-0000-0000-0000-000000000001'
  )
ON CONFLICT (id) DO NOTHING;

-- ============================================================
-- 6. LEAD ASSIGNMENTS
-- ============================================================
INSERT INTO lead_assignments (id, lead_id, assigned_to, assigned_by, team_id, status)
VALUES
  ('22222222-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000001', 'active'),
  ('22222222-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000002', 'cccccccc-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000001', 'active'),
  ('22222222-0000-0000-0000-000000000003', '11111111-0000-0000-0000-000000000003', 'dddddddd-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000002', 'active'),
  ('22222222-0000-0000-0000-000000000004', '11111111-0000-0000-0000-000000000004', 'dddddddd-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000002', 'active'),
  ('22222222-0000-0000-0000-000000000005', '11111111-0000-0000-0000-000000000005', 'cccccccc-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000001', 'active'),
  ('22222222-0000-0000-0000-000000000006', '11111111-0000-0000-0000-000000000006', 'dddddddd-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000002', 'active')
ON CONFLICT DO NOTHING;

-- ============================================================
-- 7. LEAD STATUS HISTORY
-- ============================================================
INSERT INTO lead_status_history (lead_id, changed_by, old_status, new_status, notes)
VALUES
  ('11111111-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', NULL,        'new',       'Lead created'),
  ('11111111-0000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000001', NULL,        'new',       'Lead created'),
  ('11111111-0000-0000-0000-000000000002', 'cccccccc-0000-0000-0000-000000000001', 'new',       'contacted', 'Called, spoke briefly'),
  ('11111111-0000-0000-0000-000000000005', 'cccccccc-0000-0000-0000-000000000001', 'interested','qualified', 'Passed qualification'),
  ('11111111-0000-0000-0000-000000000005', 'cccccccc-0000-0000-0000-000000000001', 'qualified', 'converted', 'Contract signed')
ON CONFLICT DO NOTHING;

-- ============================================================
-- 8. LEAD INTERACTIONS
-- ============================================================
INSERT INTO lead_interactions (id, lead_id, organization_id, performed_by, interaction_type, call_outcome, duration_seconds, notes)
VALUES
  (
    '33333333-0000-0000-0000-000000000001',
    '11111111-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000001',
    'cccccccc-0000-0000-0000-000000000001',
    'call', 'connected', 180, 'Brief intro call, will follow up Monday'
  ),
  (
    '33333333-0000-0000-0000-000000000002',
    '11111111-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000001',
    'dddddddd-0000-0000-0000-000000000001',
    'call', 'connected', 420, 'Discussed pricing, very interested'
  ),
  (
    '33333333-0000-0000-0000-000000000003',
    '11111111-0000-0000-0000-000000000005',
    '00000000-0000-0000-0000-000000000001',
    'cccccccc-0000-0000-0000-000000000001',
    'meeting', 'not_applicable', NULL, 'Product demo completed successfully'
  )
ON CONFLICT (id) DO NOTHING;

-- ============================================================
-- 9. FOLLOW-UPS
-- ============================================================
INSERT INTO follow_ups (id, lead_id, organization_id, assigned_to, created_by, title, notes, due_at, status)
VALUES
  (
    '44444444-0000-0000-0000-000000000001',
    '11111111-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000001',
    'cccccccc-0000-0000-0000-000000000001',
    'cccccccc-0000-0000-0000-000000000001',
    'Follow-up call with Rahul',
    'Discuss pricing details',
    NOW() + INTERVAL '2 days',
    'pending'
  ),
  (
    '44444444-0000-0000-0000-000000000002',
    '11111111-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000001',
    'dddddddd-0000-0000-0000-000000000001',
    'dddddddd-0000-0000-0000-000000000001',
    'Schedule demo for Anjali',
    'She wants an enterprise demo',
    NOW() + INTERVAL '1 day',
    'pending'
  ),
  (
    '44444444-0000-0000-0000-000000000003',
    '11111111-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000001',
    'dddddddd-0000-0000-0000-000000000001',
    'dddddddd-0000-0000-0000-000000000001',
    'Retry call with Vikram',
    'Third attempt - try morning slot',
    NOW() + INTERVAL '3 days',
    'pending'
  )
ON CONFLICT (id) DO NOTHING;

COMMIT;
