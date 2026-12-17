# Integration Specification - Anggana Cita v1.2b

## 1. Telegram Long Polling adapter

**Decision:** no Telegram webhook and no Cloudflare Tunnel for Telegram ingress.

**Important implementation caveat:** the current n8n Telegram Trigger node implementation registers a Telegram webhook (`setWebhook`). It is therefore not the polling adapter for this architecture. Implement a small local Node.js Telegram Poller process that calls `getUpdates` and forwards accepted updates to a local-only n8n Webhook node at `127.0.0.1`.

**Flow:** Telegram Bot API -> Telegram Poller -> local durable update queue -> local n8n webhook -> command/approval workflows.

Rules:
- Call `deleteWebhook` before enabling polling; Telegram does not permit `getUpdates` while a webhook is configured.
- Request only `message` and `callback_query` updates initially.
- Use a positive long-poll timeout (target 30 seconds; configurable).
- Persist each update by `update_id` before advancing the polling offset.
- Enforce the Telegram user ID whitelist before command execution.
- Use `update_id` as the idempotency key. Callback actions additionally validate approval ID, payload hash, expiry and one-time use.
- If n8n is unavailable, retain the update in the local queue and retry delivery. Do not acknowledge an update upstream before it is durably stored.
- Telegram retains undelivered updates for no longer than 24 hours, so monitor poller health and local queue depth.

## 2. n8n

- Runs locally on the user's laptop.
- Handles publishing, scheduling, file movement, notifications and provider API workflows.
- Keeps provider credentials in n8n credentials or a secure OS secret store, not hard-coded in exported workflow JSON.
- Polls the backend for queued automation jobs or receives updates from the local Telegram Poller.
- Each workflow should have one responsibility and a documented retry policy.

## 3. YouTube Data API

- Use OAuth 2.0 for the target YouTube channel.
- Upload via `videos.insert` media upload endpoint.
- Store returned video ID and upload state.
- For scheduled publication, set `status.privacyStatus=private` and a valid `status.publishAt` date-time; scheduling is subject to the API rule that `publishAt` can be set only while private and before the video has ever been published.
- Verify the returned resource and reconcile status before marking the job verified.
- Current official docs describe a dedicated upload quota bucket with 100 uploads/day default; verify the actual project quota in Google Cloud Console before launch.

## 4. Instagram

- Treat Instagram publishing as gated until credentials, account type, app permissions and publishing path are verified.
- Instagram Login API docs identify `instagram_business_basic` and `instagram_business_content_publishing` permissions; this login path no longer requires a Facebook Page per Meta's changelog. Confirm the current account eligibility and selected API path before implementation.
- Implement container creation, media publishing, status verification and error reconciliation only after account access passes a live test.
- If API publishing cannot be enabled, generate a manual publishing task with caption and asset reference.

## 5. TikTok

- Require a registered developer app, Content Posting API product, approved `video.publish` scope, and end-user authorization.
- Query Creator Info before Direct Post and present available privacy and interaction choices.
- Until the app passes the required audit, Direct Post content is restricted to private viewing.
- Provide Upload-as-Draft/manual fallback when Direct Post is not available or approved.

## 6. Google Drive / DIKAJI

- Google Drive stores source documents and media masters.
- DIKAJI's current flow reads Google Docs/YAML source and converts it into a script for the existing Vercel interactive renderer.
- Store Drive file IDs, not guessed public URLs, as asset references.
- Confirm the existing Vercel app's authentication and Drive access model during audit.

## 7. AI providers

- Provider API credentials and quotas are separate from consumer subscriptions.
- Start with one verified provider route.
- Track request count, token usage when available, errors, latency and cost estimate.
- Do not send Family Compass private records to an AI provider by default.

## 8. Monitoring and backup

- Heartbeat should be sent from the local poller and/or n8n to an external monitor.
- Monitor laptop-offline state, n8n availability, poller availability, queue age, and failed jobs.
- Backup database, n8n workflows, credentials, encryption key and app configuration.
- Restore test is required before declaring backup operational.
