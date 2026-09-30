-- ============================================================
-- MIGRATION 027: Update Seed Data with Branches
-- ============================================================

BEGIN;

-- 1. Create a Branch for the organization
INSERT INTO branches (id, organization_id, name, slug, manager_id, is_active)
VALUES (
  '11111111-1111-1111-1111-111111111111',
  '00000000-0000-0000-0000-000000000001',
  'HQ Branch',
  'hq-branch',
  'bbbbbbbb-0000-0000-0000-000000000001',
  TRUE
) ON CONFLICT (id) DO NOTHING;

-- 2. Update Profiles with Branch ID
-- Admin might not belong to a specific branch, but manager and leads do.
UPDATE profiles 
SET branch_id = '11111111-1111-1111-1111-111111111111'
WHERE id IN (
  'bbbbbbbb-0000-0000-0000-000000000001', -- Bob Manager
  'cccccccc-0000-0000-0000-000000000001', -- Carol Exec
  'dddddddd-0000-0000-0000-000000000001'  -- Dave Exec
);

-- 3. Update Teams with Branch ID
UPDATE teams 
SET branch_id = '11111111-1111-1111-1111-111111111111'
WHERE organization_id = '00000000-0000-0000-0000-000000000001';

-- 4. Update Leads with Branch ID
UPDATE leads 
SET branch_id = '11111111-1111-1111-1111-111111111111'
WHERE organization_id = '00000000-0000-0000-0000-000000000001';

COMMIT;
