# Anggana Cita v1.2b — Production Release Checklist

- [x] **Authentication & Session**: Login/Setup/Logout privat, `scrypt` password hashing, `HttpOnly` session cookie, expiry 24 jam, proteksi `middleware.ts` & 41+ BFF API routes.
- [x] **Security Controls**: CSRF origin verification, sliding-window rate limit, payload hash SHA-256 verification, owner isolation, secret redaction.
- [x] **Persistence**: SQLite (`data/anggana-local.sqlite` & `data/telegram-poller.sqlite`) untuk Memory, Tasks, Projects, Milestones, Conversations, Inbox, Approvals, Calendar, Reminders, Automations, dan Auth.
- [x] **Backup & Restore Drill**: Snapshot `VACUUM INTO` konsisten + SHA-256 manifest + `restore-drill.ps1` lulus `PRAGMA integrity_check`.
- [x] **Auto-Start Reliability**: `AngganaN8n`, `AngganaBackend`, `AngganaWeb`, dan `AngganaPoller` terdaftar (`Ready`) di Windows Task Scheduler.
- [x] **Automated Tests**: `typecheck`, `lint`, `next build`, dan `npm test` (42/42 test lulus).
- [x] **Browser Verification**: Desktop (`1440×900`), Tablet (`768×1024`), dan Mobile (`375×812`) terverifikasi.
