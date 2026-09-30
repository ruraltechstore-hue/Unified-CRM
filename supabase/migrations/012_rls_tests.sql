-- ============================================================
-- MIGRATION 012: RLS Security Tests
-- ============================================================
-- Run these in Supabase SQL Editor AFTER setting the local role.
-- Each test block simulates a specific user using set_config().
--
-- Usage pattern:
--   1. Run the SET block to impersonate a user.
--   2. Run the query below it.
--   3. Verify the EXPECTED result matches actual result.
--
-- In pgTAP or your CI pipeline, wrap these in test functions.
-- ============================================================

-- ============================================================
-- HELPER: Impersonate a user in SQL Editor
-- (Supabase reads request.jwt.claims.sub as auth.uid())
-- ============================================================

-- === TEST SUITE SETUP ===
-- Run this in Supabase SQL Editor (as postgres / service_role):

/*
-- Convenience: switch to impersonating a user
-- Replace <uuid> with actual user UUID from seed data.

SELECT set_config('request.jwt.claims',
  '{"sub": "<uuid>", "role": "authenticated"}',
  TRUE);
*/

-- ============================================================
-- TEST 1: Admin can read all profiles in their org
-- Expected: 4 rows (admin, manager, le1, le2)
-- ============================================================
/*
SELECT set_config('request.jwt.claims',
  '{"sub": "aaaaaaaa-0000-0000-0000-000000000001", "role": "authenticated"}', TRUE);

SELECT COUNT(*) AS expected_4 FROM profiles
WHERE organization_id = '00000000-0000-0000-0000-000000000001';
*/

-- ============================================================
-- TEST 2: Lead Executive can only see their own profile
-- Expected: 1 row (self only)
-- ============================================================
/*
SELECT set_config('request.jwt.claims',
  '{"sub": "cccccccc-0000-0000-0000-000000000001", "role": "authenticated"}', TRUE);

SELECT COUNT(*) AS expected_1 FROM profiles;
-- Should return exactly 1 (only their own)
*/

-- ============================================================
-- TEST 3: Lead Executive cannot read another user's profile
-- Expected: 0 rows
-- ============================================================
/*
SELECT set_config('request.jwt.claims',
  '{"sub": "cccccccc-0000-0000-0000-000000000001", "role": "authenticated"}', TRUE);

SELECT COUNT(*) AS expected_0 FROM profiles
WHERE id = 'dddddddd-0000-0000-0000-000000000001';
*/

-- ============================================================
-- TEST 4: Lead Executive can only see their assigned leads
-- Carol (cccccccc) is assigned leads 1, 2, 5. Expected: 3 rows.
-- ============================================================
/*
SELECT set_config('request.jwt.claims',
  '{"sub": "cccccccc-0000-0000-0000-000000000001", "role": "authenticated"}', TRUE);

SELECT COUNT(*) AS expected_3 FROM leads;
*/

-- ============================================================
-- TEST 5: Lead Executive CANNOT see Dave's leads
-- Expected: 0 rows for leads 3, 4, 6
-- ============================================================
/*
SELECT set_config('request.jwt.claims',
  '{"sub": "cccccccc-0000-0000-0000-000000000001", "role": "authenticated"}', TRUE);

SELECT COUNT(*) AS expected_0 FROM leads
WHERE id IN (
  '11111111-0000-0000-0000-000000000003',
  '11111111-0000-0000-0000-000000000004',
  '11111111-0000-0000-0000-000000000006'
);
*/

-- ============================================================
-- TEST 6: Lead Executive CANNOT insert a lead
-- Expected: ERROR (RLS violation)
-- ============================================================
/*
SELECT set_config('request.jwt.claims',
  '{"sub": "cccccccc-0000-0000-0000-000000000001", "role": "authenticated"}', TRUE);

INSERT INTO leads (organization_id, full_name, phone, source, created_by)
VALUES (
  '00000000-0000-0000-0000-000000000001',
  'Unauthorized Lead',
  '+910000000000',
  'manual',
  'cccccccc-0000-0000-0000-000000000001'
);
-- Should raise: new row violates row-level security policy
*/

-- ============================================================
-- TEST 7: Lead Executive CAN update status of their assigned lead
-- Expected: UPDATE 1
-- ============================================================
/*
SELECT set_config('request.jwt.claims',
  '{"sub": "cccccccc-0000-0000-0000-000000000001", "role": "authenticated"}', TRUE);

UPDATE leads
SET status = 'contacted'
WHERE id = '11111111-0000-0000-0000-000000000001';
-- Expected: 1 row updated
*/

-- ============================================================
-- TEST 8: Lead Executive CANNOT update an unassigned lead
-- Expected: 0 rows updated (RLS silently blocks)
-- ============================================================
/*
SELECT set_config('request.jwt.claims',
  '{"sub": "cccccccc-0000-0000-0000-000000000001", "role": "authenticated"}', TRUE);

UPDATE leads
SET status = 'contacted'
WHERE id = '11111111-0000-0000-0000-000000000003';
-- Expected: 0 rows updated
*/

-- ============================================================
-- TEST 9: Lead Executive CANNOT escalate their own role
-- Expected: UPDATE 0 or ERROR
-- ============================================================
/*
SELECT set_config('request.jwt.claims',
  '{"sub": "cccccccc-0000-0000-0000-000000000001", "role": "authenticated"}', TRUE);

UPDATE profiles
SET role = 'admin'
WHERE id = 'cccccccc-0000-0000-0000-000000000001';
-- Expected: violates WITH CHECK constraint (role must equal existing role)
*/

-- ============================================================
-- TEST 10: Manager can see all leads in their org
-- Expected: 6 rows
-- ============================================================
/*
SELECT set_config('request.jwt.claims',
  '{"sub": "bbbbbbbb-0000-0000-0000-000000000001", "role": "authenticated"}', TRUE);

SELECT COUNT(*) AS expected_6 FROM leads
WHERE organization_id = '00000000-0000-0000-0000-000000000001';
*/

-- ============================================================
-- TEST 11: Manager can create a team only for themselves
-- Expected: INSERT 1
-- ============================================================
/*
SELECT set_config('request.jwt.claims',
  '{"sub": "bbbbbbbb-0000-0000-0000-000000000001", "role": "authenticated"}', TRUE);

INSERT INTO teams (organization_id, name, manager_id)
VALUES (
  '00000000-0000-0000-0000-000000000001',
  'Test Team',
  'bbbbbbbb-0000-0000-0000-000000000001'
);
-- Expected: success
*/

-- ============================================================
-- TEST 12: Manager CANNOT create a team for another manager
-- Expected: ERROR (WITH CHECK violation)
-- ============================================================
/*
SELECT set_config('request.jwt.claims',
  '{"sub": "bbbbbbbb-0000-0000-0000-000000000001", "role": "authenticated"}', TRUE);

INSERT INTO teams (organization_id, name, manager_id)
VALUES (
  '00000000-0000-0000-0000-000000000001',
  'Spoofed Team',
  'aaaaaaaa-0000-0000-0000-000000000001'  -- admin's ID
);
-- Expected: new row violates row-level security policy
*/

-- ============================================================
-- TEST 13: Admin can read audit logs
-- Expected: rows > 0
-- ============================================================
/*
SELECT set_config('request.jwt.claims',
  '{"sub": "aaaaaaaa-0000-0000-0000-000000000001", "role": "authenticated"}', TRUE);

SELECT COUNT(*) FROM audit_logs
WHERE organization_id = '00000000-0000-0000-0000-000000000001';
*/

-- ============================================================
-- TEST 14: Manager CANNOT read audit logs
-- Expected: 0 rows
-- ============================================================
/*
SELECT set_config('request.jwt.claims',
  '{"sub": "bbbbbbbb-0000-0000-0000-000000000001", "role": "authenticated"}', TRUE);

SELECT COUNT(*) AS expected_0 FROM audit_logs;
*/

-- ============================================================
-- TEST 15: Validate invitation token (anon accessible)
-- Expected: JSON with invitation metadata
-- ============================================================
/*
-- First insert a test invitation (as service_role):
INSERT INTO invitations (
  organization_id, invited_by, email, full_name, role,
  token_hash, status, expires_at
)
VALUES (
  '00000000-0000-0000-0000-000000000001',
  'bbbbbbbb-0000-0000-0000-000000000001',
  'newuser@test.com',
  'New User',
  'lead_executive',
  encode(digest('test-raw-token-12345', 'sha256'), 'hex'),
  'pending',
  NOW() + INTERVAL '48 hours'
);

-- Then validate:
SELECT validate_invitation_token('test-raw-token-12345');
*/

-- ============================================================
-- TEST 16: Lead Executive analytics function
-- Expected: JSON with personal metrics
-- ============================================================
/*
SELECT set_config('request.jwt.claims',
  '{"sub": "cccccccc-0000-0000-0000-000000000001", "role": "authenticated"}', TRUE);

SELECT analytics_le_dashboard();
*/

-- ============================================================
-- TEST 17: Lead Executive cannot call admin analytics
-- Expected: EXCEPTION 'UNAUTHORIZED'
-- ============================================================
/*
SELECT set_config('request.jwt.claims',
  '{"sub": "cccccccc-0000-0000-0000-000000000001", "role": "authenticated"}', TRUE);

SELECT analytics_admin_dashboard();
-- Expected: ERROR: UNAUTHORIZED: Admin access required
*/

-- ============================================================
-- TEST 18: Notifications visible only to recipient
-- Expected: Carol sees only her notifications
-- ============================================================
/*
SELECT set_config('request.jwt.claims',
  '{"sub": "cccccccc-0000-0000-0000-000000000001", "role": "authenticated"}', TRUE);

SELECT recipient_id, COUNT(*) FROM notifications
GROUP BY recipient_id;
-- All rows should have recipient_id = cccccccc-0000-0000-0000-000000000001
*/

-- ============================================================
-- END OF TESTS
-- ============================================================
-- In CI, consider using pgTAP:
--   SELECT * FROM runtests();
-- Or Supabase's built-in test runner with Jest/Playwright
-- for end-to-end RLS testing via the Flutter HTTP client.
-- ============================================================
