-- MIGRATION 019: User Management RPCs

-- Ensure pgcrypto is enabled
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Create an RPC to reset a user's password
CREATE OR REPLACE FUNCTION reset_employee_password(
    p_user_id UUID,
    p_new_password TEXT
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_caller_role TEXT;
    v_caller_id UUID;
BEGIN
    v_caller_id := auth.uid();
    
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;

    SELECT role::text INTO v_caller_role FROM public.profiles WHERE id = v_caller_id;
    
    IF v_caller_role NOT IN ('admin') THEN
        RAISE EXCEPTION 'Unauthorized: Only admins can reset passwords';
    END IF;

    UPDATE auth.users
    SET encrypted_password = crypt(p_new_password, gen_salt('bf')),
        updated_at = NOW()
    WHERE id = p_user_id;
    
END;
$$;

-- Create an RPC to delete an employee
CREATE OR REPLACE FUNCTION delete_employee(
    p_user_id UUID
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_caller_role TEXT;
    v_caller_id UUID;
BEGIN
    v_caller_id := auth.uid();
    
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;

    SELECT role::text INTO v_caller_role FROM public.profiles WHERE id = v_caller_id;
    
    IF v_caller_role NOT IN ('admin') THEN
        RAISE EXCEPTION 'Unauthorized: Only admins can delete employees';
    END IF;

    -- Delete from auth.users (cascades to profiles due to FK)
    DELETE FROM auth.users WHERE id = p_user_id;
    
END;
$$;
