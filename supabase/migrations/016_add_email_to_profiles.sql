-- ============================================================
-- MIGRATION 016: Add email to profiles
-- ============================================================
-- auth.users contains the email, but profiles needs it for UI rendering.

ALTER TABLE profiles ADD COLUMN email TEXT;

-- Backfill existing profiles
UPDATE profiles
SET email = users.email
FROM auth.users users
WHERE profiles.id = users.id;

-- Update trigger to include email
CREATE OR REPLACE FUNCTION handle_new_auth_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_org_id  UUID;
  v_role    user_role;
  v_name    TEXT;
BEGIN
  -- Extract metadata set by the invitation Edge Function
  v_org_id := (NEW.raw_user_meta_data->>'organization_id')::UUID;
  v_role   := (NEW.raw_user_meta_data->>'role')::user_role;
  v_name   := COALESCE(NEW.raw_user_meta_data->>'full_name', 'Unknown');

  -- Fail silently if no metadata (e.g., direct Supabase dashboard user)
  IF v_org_id IS NULL OR v_role IS NULL THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.profiles (id, organization_id, role, full_name, email)
  VALUES (NEW.id, v_org_id, v_role, v_name, NEW.email)
  ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email;

  RETURN NEW;
END;
$$;
