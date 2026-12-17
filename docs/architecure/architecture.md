flowchart LR
  U[User: desktop / mobile] --> FE[Web UI - Vercel]
  FE --> AUTH[Auth + API / RLS]
  AUTH --> DB[(PostgreSQL / Supabase-compatible)]
  TG[Telegram Bot API] <--> POLL[Local Telegram Poller\nLong Polling: getUpdates]
  POLL -->|localhost only| N8N[n8n local automation]
  FE -->|enqueue command| DB
  N8N -->|claim jobs / update statuses| AUTH
  N8N --> DRIVE[Google Drive]
  N8N --> YT[YouTube Data API]
  N8N --> IG[Instagram Graph API]
  N8N --> TT[TikTok Content Posting API]
  N8N --> AI[AI Provider APIs]
  N8N --> MON[External heartbeat monitor]
  DB --> BK[Backup / restore]
  DRIVE --> BK
  BK --> HDD[External HDD archive]
