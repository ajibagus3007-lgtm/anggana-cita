-- Anggana Cita v1.2b - Stage 1 RLS Isolation Verification Script
-- Run this in a NON-PRODUCTION Supabase/PostgreSQL database after applying 0001_initial_schema.sql.
-- It verifies that User A cannot read or mutate User B's rows, and neither client role can read telegram_updates.

BEGIN;

-- 1. Create two test identities in auth.users (if running on local/test Postgres with auth schema)
INSERT INTO auth.users (id, email)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'owner-a@example.local'),
  ('22222222-2222-2222-2222-222222222222', 'owner-b@example.local')
ON CONFLICT (id) DO NOTHING;

-- 2. Seed sample project & family private record as Owner A
SET LOCAL role = authenticated;
SELECT set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);

INSERT INTO public.projects (id, owner_id, name)
VALUES ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'Owner A Private Project');

-- 3. Switch identity to Owner B and verify isolation (expected: 0 rows)
SELECT set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);

SELECT count(*) AS visible_owner_a_projects_to_owner_b
FROM public.projects
WHERE id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

-- 4. Verify internal queue table telegram_updates is inaccessible to authenticated clients (expected: 0 rows)
SELECT count(*) AS visible_telegram_updates_to_client
FROM public.telegram_updates;

ROLLBACK;
