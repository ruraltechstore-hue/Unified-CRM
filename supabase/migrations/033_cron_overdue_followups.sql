-- ============================================================
-- MIGRATION 033: CRON for Overdue Follow-ups
-- ============================================================

-- Ensure pg_cron is enabled
CREATE EXTENSION IF NOT EXISTS pg_cron SCHEMA extensions;

-- Schedule the mark_overdue_follow_ups function to run every 15 minutes
SELECT cron.schedule(
  'invoke-mark-overdue-follow-ups',
  '*/15 * * * *',
  'SELECT public.mark_overdue_follow_ups();'
);
