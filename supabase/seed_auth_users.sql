-- ============================================================
-- Script to Seed Auth Users (Admin and Manager)
-- Run this in your Supabase SQL Editor to create the auth users
-- matching the UUIDs in 011_seed_data.sql
-- ============================================================

-- Ensure pgcrypto is enabled for the crypt() function
CREATE EXTENSION IF NOT EXISTS pgcrypto;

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
VALUES 
(
    'aaaaaaaa-0000-0000-0000-000000000001', -- Admin UUID
    '00000000-0000-0000-0000-000000000000', 
    'authenticated', 
    'authenticated', 
    'patlolaprashanth@gmail.com', 
    crypt('password123', gen_salt('bf')), 
    NOW(), 
    '{"provider":"email","providers":["email"]}', 
    '{"role": "admin"}', 
    NOW(), 
    NOW(), 
    '', 
    '', 
    '', 
    ''
),
(
    'bbbbbbbb-0000-0000-0000-000000000001', -- Manager UUID
    '00000000-0000-0000-0000-000000000000', 
    'authenticated', 
    'authenticated', 
    'keethireddy0359@gmail.com', 
    crypt('password123', gen_salt('bf')), 
    NOW(), 
    '{"provider":"email","providers":["email"]}', 
    '{"role": "manager"}', 
    NOW(), 
    NOW(), 
    '', 
    '', 
    '', 
    ''
),
(
    'cccccccc-0000-0000-0000-000000000001', -- Carol UUID
    '00000000-0000-0000-0000-000000000000', 
    'authenticated', 
    'authenticated', 
    'carol@acme.com', 
    crypt('password123', gen_salt('bf')), 
    NOW(), 
    '{"provider":"email","providers":["email"]}', 
    '{"role": "lead_executive"}', 
    NOW(), 
    NOW(), 
    '', 
    '', 
    '', 
    ''
),
(
    'dddddddd-0000-0000-0000-000000000001', -- Dave UUID
    '00000000-0000-0000-0000-000000000000', 
    'authenticated', 
    'authenticated', 
    'dave@acme.com', 
    crypt('password123', gen_salt('bf')), 
    NOW(), 
    '{"provider":"email","providers":["email"]}', 
    '{"role": "lead_executive"}', 
    NOW(), 
    NOW(), 
    '', 
    '', 
    '', 
    ''
)
ON CONFLICT (id) DO UPDATE SET 
    email = EXCLUDED.email,
    encrypted_password = EXCLUDED.encrypted_password;

-- Also create auth.identities records for these users so they can log in properly
INSERT INTO auth.identities (
    provider_id,
    user_id,
    identity_data,
    provider,
    last_sign_in_at,
    created_at,
    updated_at,
    id
)
VALUES
(
    'aaaaaaaa-0000-0000-0000-000000000001',
    'aaaaaaaa-0000-0000-0000-000000000001',
    format('{"sub":"%s","email":"%s"}', 'aaaaaaaa-0000-0000-0000-000000000001', 'patlolaprashanth@gmail.com')::jsonb,
    'email',
    NOW(),
    NOW(),
    NOW(),
    gen_random_uuid()
),
(
    'bbbbbbbb-0000-0000-0000-000000000001',
    'bbbbbbbb-0000-0000-0000-000000000001',
    format('{"sub":"%s","email":"%s"}', 'bbbbbbbb-0000-0000-0000-000000000001', 'keethireddy0359@gmail.com')::jsonb,
    'email',
    NOW(),
    NOW(),
    NOW(),
    gen_random_uuid()
),
(
    'cccccccc-0000-0000-0000-000000000001',
    'cccccccc-0000-0000-0000-000000000001',
    format('{"sub":"%s","email":"%s"}', 'cccccccc-0000-0000-0000-000000000001', 'carol@acme.com')::jsonb,
    'email',
    NOW(),
    NOW(),
    NOW(),
    gen_random_uuid()
),
(
    'dddddddd-0000-0000-0000-000000000001',
    'dddddddd-0000-0000-0000-000000000001',
    format('{"sub":"%s","email":"%s"}', 'dddddddd-0000-0000-0000-000000000001', 'dave@acme.com')::jsonb,
    'email',
    NOW(),
    NOW(),
    NOW(),
    gen_random_uuid()
)
ON CONFLICT (provider_id, provider) DO NOTHING;
