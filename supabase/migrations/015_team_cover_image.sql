-- ============================================================
-- MIGRATION 015: Add cover_image_url to teams
-- ============================================================

-- Add column to teams
ALTER TABLE teams ADD COLUMN cover_image_url TEXT;

-- Create storage bucket for team covers
INSERT INTO storage.buckets (id, name, public)
VALUES ('team_covers', 'team_covers', true)
ON CONFLICT (id) DO NOTHING;

-- Set up policies for the bucket
-- Allow authenticated users to upload images
CREATE POLICY "Allow authenticated uploads to team_covers"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'team_covers');

-- Allow authenticated users to update their uploaded images
CREATE POLICY "Allow authenticated updates to team_covers"
ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'team_covers')
WITH CHECK (bucket_id = 'team_covers');

-- Allow anyone to read the images
CREATE POLICY "Allow public read access to team_covers"
ON storage.objects FOR SELECT TO public
USING (bucket_id = 'team_covers');
