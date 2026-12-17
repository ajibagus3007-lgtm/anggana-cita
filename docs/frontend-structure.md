# Frontend Structure & Component Inventory — Anggana Cita v1.2b

**Lokasi:** `apps/web`  
**Stack:** Next.js (App Router), TypeScript, Tailwind CSS v4, `lucide-react`  
**Design Tokens:** `design-tokens.json` → `apps/web/src/styles/tokens.css` (single source of truth)

## 1. Struktur Direktori `apps/web`

```text
apps/web/
├── package.json
├── tsconfig.json
├── next.config.ts
├── postcss.config.mjs
├── eslint.config.mjs
└── src/
    ├── styles/
    │   └── tokens.css                  # CSS variables dari design-tokens.json
    ├── app/
    │   ├── globals.css                 # Tailwind v4 + @theme inline + reduced-motion
    │   ├── layout.tsx                  # Root layout + Google Fonts (Plus Jakarta Sans, Inter, JetBrains Mono) + AppShell
    │   ├── loading.tsx                 # Global loading state
    │   ├── error.tsx                   # Global error boundary state
    │   ├── not-found.tsx               # Global 404 state
    │   ├── page.tsx                    # Home overview (Tahap 1 Shell)
    │   ├── assistant/page.tsx          # Placeholder Assistant (@aji)
    │   ├── projects/page.tsx           # Placeholder Projects & Tasks
    │   ├── family-compass/page.tsx     # Placeholder Family Compass (AI access: OFF)
    │   ├── inbox/page.tsx              # Placeholder Universal Inbox & Approval Center
    │   ├── automation/page.tsx         # Placeholder Automation Hub
    │   ├── knowledge-base/page.tsx     # Placeholder Knowledge Base & Memory Center
    │   ├── storage/page.tsx            # Placeholder Storage & Backup
    │   ├── system-monitor/page.tsx     # Placeholder System Monitor
    │   └── settings/page.tsx           # Placeholder Account & System Settings
    └── components/
        ├── shell/
        │   ├── nav-config.ts           # Konfigurasi 9 modul utama + Settings + 4 mobile primary tabs
        │   └── AppShell.tsx            # Fixed desktop sidebar, collapsible tablet nav, mobile topbar + bottom nav + drawer
        └── ui/
            ├── Button.tsx              # Primary, secondary, ghost, destructive + loading state
            ├── Card.tsx                # Surface card, soft tint, interactive + CardHeader
            ├── StatusBadge.tsx         # Semantic badge (icon + label, tidak bergantung warna saja)
            ├── StateViews.tsx          # LoadingState, EmptyState, ErrorState
            └── ModulePlaceholder.tsx   # Template konsisten untuk modul belum terhubung data
```

## 2. Perilaku Responsif
- **Desktop (`>= 1024px`):** Sidebar tetap (`256px`), topbar sticky, area konten terpusat (`max-w-[1160px]`).
- **Tablet (`768px–1023px`):** Tombol toggle di topbar menciutkan/memperluas sidebar (`80px` rail ↔ `256px` penuh).
- **Mobile (`<= 767px`):** Topbar ringkas + bottom navigation 5 slot (`Home`, `Anggana`, `Projects`, `Inbox`, `Menu` drawer untuk seluruh modul + Settings).
