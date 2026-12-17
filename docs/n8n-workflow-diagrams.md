# Anggana Cita v1.2b — Visual Workflow Diagrams (Mermaid)

## WF-01: Task & Project Automation
```mermaid
flowchart TD
  A["Schedule 30m / Internal Webhook"] --> B["POST /internal/automation-jobs/claim"]
  B --> C{"Ada Job?"}
  C -- "Tidak" --> D["Selesai (No-op)"]
  C -- "Ya" --> E["Evaluasi Deadline Task & Stale Project"]
  E --> F["Kirim Notifikasi Telegram via Backend"]
  F --> G{"Berhasil?"}
  G -- "Ya" --> H["POST /internal/automation-jobs/:id/complete (succeeded)"]
  G -- "Tidak" --> I["Retry (max 2) / Complete (failed)"]
```

## WF-02: Daily Briefing & Reminder
```mermaid
flowchart TD
  A["Schedule 07:00 WIB"] --> B["POST /internal/briefing/telegram"]
  B --> C{"Terkirim?"}
  C -- "Ya" --> D["Catat Audit Briefing"]
  C -- "Tidak" --> E["Retry Terbatas -> Catat Error"]
  F["Schedule 1m (Reminder)"] --> G["POST /internal/reminders/process-due"]
  G --> H["Dedup Check (dedup_key) -> Kirim Telegram"]
```

## WF-03: Approval Dispatcher
```mermaid
flowchart TD
  A["Backend Seed Approval (High/Critical)"] --> B["Webhook /internal/approval-dispatch"]
  B --> C{"Secret Valid?"}
  C -- "Tidak" --> D["Respond 401"]
  C -- "Ya" --> E["Format Payload Preview + Inline Keyboard"]
  E --> F["Kirim ke Telegram Owner"]
  F --> G["Owner Klik Approve/Reject -> ApprovalEngine (One-Time)"]
```

## WF-04: Backup & Storage
```mermaid
flowchart TD
  A["Schedule 02:00 WIB"] --> B["POST /internal/storage/backup (VACUUM INTO)"]
  B --> C{"Backup & SHA-256 OK?"}
  C -- "Tidak" --> D["Alert Telegram (Critical) — Jangan Prune"]
  C -- "Ya" --> E["POST /internal/storage/restore-drill"]
  E --> F{"PRAGMA integrity_check OK?"}
  F -- "Ya" --> G["Update last_backup & last_restore_drill"]
  F -- "Tidak" --> D
```

## WF-05: System Health Monitor
```mermaid
flowchart TD
  A["Schedule Every 5 Minutes"] --> B["GET /internal/system/status"]
  B --> C["POST /internal/system/heartbeat"]
  C --> D{"Komponen Critical / Offline?"}
  D -- "Tidak" --> E["Ping External Heartbeat (Jika Dikonfigurasi)"]
  D -- "Ya" --> F["Alert Telegram (Cooldown 30m)"]
```

## WF-06: Content Operations (Approval-Gated)
```mermaid
flowchart TD
  A["Claim Content Job"] --> B["Validasi Metadata & Asset Checksum"]
  B --> C["Cek ApprovalEngine (GET /approvals/:id)"]
  C --> D{"Status == approved & Hash Valid?"}
  D -- "Tidak" --> E["Tahan (awaiting_approval) — Blokir Eksternal"]
  D -- "Ya" --> F["Publish ke Layanan Eksternal"]
  F --> G["Complete Job (succeeded / failed)"]
```
