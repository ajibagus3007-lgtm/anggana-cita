# Anggana Cita v1.2b - Technical Blueprint Package

This package contains the first technical specification bundle for Anggana Cita. It is a draft for audit and implementation planning, not a deployed application.

## Main document

- `Anggana_Cita_Technical_Blueprint_v1.2b.docx` - PRD, architecture, UI/UX design, ERD overview, API outline, integrations, environment/assets and roadmap.

## Supporting implementation artifacts

- `architecture.mmd` - Mermaid component architecture.
- `erd.mmd` - Mermaid ERD.
- `schema.sql` - proposed PostgreSQL/Supabase-compatible schema, indexes, triggers and RLS baseline.
- `telegram-poller-queue.sql` - local SQLite schema for the Telegram Long Polling adapter.
- `openapi.yaml` - OpenAPI 3.1 draft contract for user and internal APIs.
- `integration-spec.md` - Telegram, n8n, YouTube, Instagram, TikTok, Drive and AI provider notes.
- `design-tokens.json` - design system tokens.
- `.env.example` - environment variable template with placeholders only.
- `asset-manifest.md` - asset inventory and naming conventions.
- `references/` - user-provided visual moodboard references. Inspiration only; do not reuse brand artwork.

## Recommended first implementation order

1. Audit the existing Vercel/DIKAJI project, n8n installation, Google Drive access, current backup state, and actual free disk space.
2. Run a small Telegram Long Polling proof of concept. The architecture uses a custom Node.js Poller + SQLite spool + local n8n Webhook node. Do not use n8n's Telegram Trigger for this bot because the inspected node implementation registers a Telegram webhook.
3. Confirm whether n8n runs directly on Windows or inside WSL and test `127.0.0.1` reachability before choosing the poller startup method.
4. Confirm frontend framework and database provider only after repository and cost/limit audit.
5. Implement the minimum schema and RLS, approval engine and audit log before public publishing actions.
6. Start the YouTube short-form pilot before attempting Instagram/TikTok.

## Important constraints

- Telegram `getUpdates` polling and Telegram webhooks are mutually exclusive. Remove any configured webhook before polling. Updates are retained by Telegram for no longer than 24 hours.
- Persist Telegram update payloads locally before advancing the polling offset. Deduplicate by `update_id` in both the Poller and n8n.
- Provider API credentials and quotas are separate from consumer subscriptions.
- Do not expose service role keys, OAuth refresh tokens, bot tokens or encryption keys to the browser or source control.
- The SQL and OpenAPI files are draft artifacts. Review ownership constraints, service-role grants, encryption flow and route permissions before production use.

## Local validation

- Validate OpenAPI syntax with an OpenAPI 3.1 validator.
- Apply SQL to a non-production database first, then test RLS with at least two test user identities.
- Test poller restart, n8n restart, duplicate update delivery, and laptop-offline recovery.
- Test backup restore before considering backup complete.
