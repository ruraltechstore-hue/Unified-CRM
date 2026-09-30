-- ============================================================
-- MIGRATION 029: Add Cover Image and Location to Branches
-- ============================================================
ALTER TABLE branches ADD COLUMN cover_image_url TEXT;
ALTER TABLE branches ADD COLUMN location TEXT;
