-- ============================================================
-- MIGRATION 001: Extensions and Enums
-- CRM Application - Supabase PostgreSQL
-- ============================================================
-- Run this first. All enums and extensions used across the schema.
-- ============================================================

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "pg_trgm"; -- for fuzzy search / duplicate detection

-- ============================================================
-- ENUMS
-- ============================================================

CREATE TYPE user_role AS ENUM (
  'admin',
  'manager',
  'lead_executive'
);

CREATE TYPE lead_status AS ENUM (
  'new',
  'contacted',
  'interested',
  'follow_up',
  'qualified',
  'converted',
  'not_interested',
  'not_connected',
  'unreachable',
  'invalid',
  'lost',
  'on_hold'
);

CREATE TYPE lead_priority AS ENUM (
  'low',
  'medium',
  'high',
  'urgent'
);

CREATE TYPE lead_source AS ENUM (
  'manual',
  'csv_import',
  'web_form',
  'referral',
  'social_media',
  'cold_call',
  'email_campaign',
  'event',
  'other'
);

CREATE TYPE interaction_type AS ENUM (
  'call',
  'email',
  'meeting',
  'whatsapp',
  'sms',
  'note',
  'other'
);

CREATE TYPE call_outcome AS ENUM (
  'connected',
  'not_connected',
  'voicemail',
  'busy',
  'wrong_number',
  'callback_requested',
  'not_applicable'
);

CREATE TYPE follow_up_status AS ENUM (
  'pending',
  'completed',
  'cancelled',
  'overdue'
);

CREATE TYPE invitation_status AS ENUM (
  'pending',
  'accepted',
  'expired',
  'cancelled'
);

CREATE TYPE import_status AS ENUM (
  'pending',
  'processing',
  'completed',
  'failed',
  'partial'
);

CREATE TYPE import_row_status AS ENUM (
  'success',
  'duplicate',
  'invalid',
  'error'
);

CREATE TYPE notification_type AS ENUM (
  'lead_assigned',
  'lead_reassigned',
  'follow_up_due',
  'follow_up_overdue',
  'import_completed',
  'invitation_sent',
  'status_changed',
  'system'
);

CREATE TYPE audit_action AS ENUM (
  'INSERT',
  'UPDATE',
  'DELETE',
  'LOGIN',
  'LOGOUT',
  'INVITE',
  'ASSIGN',
  'REASSIGN',
  'IMPORT',
  'EXPORT',
  'ARCHIVE',
  'RESTORE'
);

CREATE TYPE team_member_status AS ENUM (
  'active',
  'removed'
);

CREATE TYPE assignment_status AS ENUM (
  'active',
  'reassigned',
  'unassigned'
);
