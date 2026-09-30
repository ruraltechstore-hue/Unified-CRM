-- ============================================================
-- MIGRATION 026: Employee Provisioning RPC Update
-- ============================================================

CREATE OR REPLACE FUNCTION provision_employee_account(
    p_email TEXT,
    p_password TEXT,
    p_full_name TEXT,
    p_role TEXT,
    p_organization_id UUID,
    p_team_id UUID DEFAULT NULL,
    p_branch_id UUID DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_user_id UUID;
    v_caller_role TEXT;
    v_caller_id UUID;
BEGIN
    -- 1. Authorization Check
    v_caller_id := auth.uid();
    
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;

    SELECT role::text INTO v_caller_role FROM public.profiles WHERE id = v_caller_id;
    
    IF v_caller_role NOT IN ('admin', 'manager') THEN
        RAISE EXCEPTION 'Unauthorized: Only admins and managers can provision employees';
    END IF;

    -- 2. Create the auth.users record
    v_user_id := gen_random_uuid();
    
    INSERT INTO auth.users (
        id, 
        instance_id, 
        aud, 
        role, 
        email, 
        encrypted_password, 
        email_confirmed_at, 
        raw_app_meta_data, 
        raw_user_meta_data, 
        created_at, 
        updated_at, 
        confirmation_token, 
        email_change, 
        email_change_token_new, 
        recovery_token
    )
    VALUES (
        v_user_id,
        '00000000-0000-0000-0000-000000000000', 
        'authenticated', 
        'authenticated', 
        p_email, 
        crypt(p_password, gen_salt('bf')), 
        NOW(),
        '{"provider":"email","providers":["email"]}'::jsonb, 
        jsonb_build_object('role', p_role, 'full_name', p_full_name, 'organization_id', p_organization_id, 'branch_id', p_branch_id), 
        NOW(), 
        NOW(), 
        '', 
        '', 
        '', 
        ''
    );

    -- 3. Create auth.identities so they can login
    INSERT INTO auth.identities (
        id,
        provider_id,
        user_id,
        identity_data,
        provider,
        last_sign_in_at,
        created_at,
        updated_at
    )
    VALUES (
        gen_random_uuid(),
        v_user_id::text,
        v_user_id,
        jsonb_build_object('sub', v_user_id, 'email', p_email),
        'email',
        NOW(),
        NOW(),
        NOW()
    );

    -- 4. Update the created profile
    UPDATE public.profiles
    SET 
        organization_id = p_organization_id,
        role = p_role::public.user_role,
        full_name = p_full_name,
        branch_id = p_branch_id,
        is_active = TRUE
    WHERE id = v_user_id;

    -- 5. Add to team if specified
    IF p_team_id IS NOT NULL THEN
        INSERT INTO public.team_members (
            id,
            team_id,
            profile_id,
            status
        )
        VALUES (
            gen_random_uuid(),
            p_team_id,
            v_user_id,
            'active'
        );
    END IF;

    RETURN v_user_id;
EXCEPTION
    WHEN unique_violation THEN
        RAISE EXCEPTION 'A user with this email already exists.';
    WHEN OTHERS THEN
        RAISE EXCEPTION 'Failed to provision employee: %', SQLERRM;
END;
$$;
