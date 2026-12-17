# Initial Knowledge Pack — Anggana Cita v1.2b

Panduan pengisian profil awal dan alur **Import → Preview → Review → Approve/Reject** tanpa menyimpan fakta secara otomatis.

## 1. File Template
- [initial-profile.template.json](file:///c:/Projects/Anggana%20Cita/docs/knowledge-pack/initial-profile.template.json) — struktur kosong & contoh format 6 kategori (`Personal`, `Professional`, `Projects`, `Preferences`, `Decisions`, `Goals`).
- [initial-profile.json](file:///c:/Projects/Anggana%20Cita/docs/knowledge-pack/initial-profile.json) — file kerja yang Anda isi sendiri (record dengan `value` kosong otomatis dilewati).

**Aturan Keamanan:** Jangan masukkan API key, token, password, atau data privat Family Compass ke file ini.

## 2. Preview Sebelum Import
Jalankan mode preview terlebih dahulu untuk melihat jumlah record, kategori, `source`, `sensitivity`, dan `aiEligible`:
```powershell
node script/import-initial-profile.mjs docs/knowledge-pack/initial-profile.json
```

## 3. Import sebagai Proposal (`status: proposed`)
Jika preview sudah sesuai, jalankan import ke endpoint `POST /api/v1/memories/bootstrap`:
```powershell
node script/import-initial-profile.mjs docs/knowledge-pack/initial-profile.json --import
```
Seluruh record hasil import **wajib berstatus `proposed`** dan **tidak** langsung masuk ke konteks Gemini AI.

## 4. Meninjau, Menyetujui, & Menolak Proposal
- **Melalui Telegram:**
  - Lihat daftar proposal pending: `@aji memory`
  - Setujui proposal menjadi `active`: `@aji approve <id-singkat>`
  - Tolak & arsipkan proposal: `@aji reject <id-singkat>`
- **Melalui HTTP API (`127.0.0.1:3000/api/v1`):**
  - Review: `GET /api/v1/memories/proposals`
  - Setujui: `POST /api/v1/memories/<id>/approve`
  - Tolak: `POST /api/v1/memories/<id>/reject`
