-- Run this in Supabase SQL Editor
-- Adds follow-up scheduling columns to tickets

ALTER TABLE tickets
  ADD COLUMN IF NOT EXISTS followup_status TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS followup_at TIMESTAMPTZ DEFAULT NULL;

-- Index so the scheduler query is fast
CREATE INDEX IF NOT EXISTS idx_tickets_followup
  ON tickets (followup_status, followup_at)
  WHERE followup_status = 'pending';

-- pg_cron job: run follow-up scheduler 3x per day at 9am, 3pm, 9pm PKT (4am, 10am, 4pm UTC)
-- Run this AFTER deploying the ticket-followup-scheduler edge function and replacing <SERVICE_ROLE_KEY>
/*
SELECT cron.schedule(
  'ticket-followup-scheduler',
  '0 4,10,16 * * *',
  $$
  SELECT net.http_post(
    url     := 'https://fswpxkikvrkvsvwifvga.supabase.co/functions/v1/ticket-followup-scheduler',
    headers := jsonb_build_object(
      'Content-Type',  'application/json',
      'Authorization', 'Bearer <SERVICE_ROLE_KEY>'
    ),
    body    := '{}'::jsonb
  ) AS request_id
  $$
);
*/
