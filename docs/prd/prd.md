# Anggana Cita — Product Requirements Document (PRD)

**Versi:** v1.2b  
**Tanggal basis:** 16 Desember 2026  
**Status:** Draft produk untuk audit dan implementasi MVP  
**Model penggunaan awal:** Single-user, privat  
**Zona waktu tampilan:** Asia/Jakarta (WIB); timestamp disimpan dalam UTC  
**Prinsip biaya:** Rp0 selama memungkinkan; kuota, limit, dan biaya layanan diverifikasi sebelum aktivasi.

> Satu langkah menuju cita untuk menggapai Anggana.

## 1. Ringkasan Produk

Anggana Cita adalah Personal Operating System privat yang menggabungkan personal assistant, structured memory, task, proyek, Family Compass, inbox, approval, automation, storage dan backup, system monitoring, serta knowledge base. Tujuannya mengurangi perpindahan antar-aplikasi dan membantu pengguna berpikir, merencanakan, mengingat, mengeksekusi, serta memantau aktivitas pribadi dan proyek.

Anggana adalah nama asisten yang tampil kepada pengguna. Command personal utama adalah `@aji`. Telegram menjadi kanal interaksi cepat untuk instruksi, notifikasi, dan approval. Dashboard web menjadi pusat overview, editing, dan pemantauan pada desktop maupun mobile.

Dokumen ini adalah kebutuhan produk. Rekomendasi teknologi yang belum dikonfirmasi tetap dianggap usulan sampai audit Stage 0 selesai.

## 2. Pengguna dan Prinsip Operasi

- Pengguna awal hanya satu pemilik akun; multi-user dan kolaborasi organisasi bukan target MVP.
- Semua data bisnis terikat pada `owner_id`.
- Telegram Bot adalah kanal perintah dan notifikasi cepat.
- Dashboard web digunakan untuk overview, editing, dan monitoring.
- Desktop dan mobile browser harus didukung.
- Data keluarga dan catatan sensitif bersifat privat serta tidak dikirim ke AI secara default.
- Antigravity dipakai untuk development, debugging, dan maintenance; tidak perlu aktif untuk operasi harian.
- n8n adalah execution engine, bukan sumber kebenaran utama untuk data produk.

## 3. Tujuan Produk

1. Menyediakan satu inbox untuk instruksi, konten, dan informasi yang perlu diproses.
2. Menghubungkan task, proyek, memory, dan agenda.
3. Menyediakan approval sesuai risiko dengan preview nyata dan audit trail.
4. Menyediakan workflow konten untuk validasi, approval, upload, penjadwalan, dan verifikasi publikasi.
5. Melindungi data keluarga dan informasi privat.
6. Memastikan backup dapat dipulihkan, bukan sekadar tersalin.
7. Menampilkan ringkasan aktivitas harian dan kesehatan sistem tanpa membebani Home.

## 4. Bukan Tujuan MVP

- Tidak membangun editor video seperti CapCut.
- Tidak membangun multi-tenant atau kolaborasi organisasi.
- Tidak menjanjikan auto-publishing ke semua platform sebelum API access, izin, dan app review terverifikasi.
- Tidak menjalankan model AI lokal besar pada laptop dengan ruang SSD terbatas.
- Tidak mengganti aplikasi DIKAJI/Vercel yang sudah berjalan sebelum audit membuktikan perlu.
- Tidak menganggap langganan konsumen Gemini atau ChatGPT otomatis menyediakan kredit API.

## 5. Ruang Lingkup Fungsional dan Prioritas

| ID | Area | Kebutuhan | Prioritas |
|---|---|---|---|
| FR-01 | Authentication | Login privat, sesi aman, seluruh data terikat `owner_id`. | P0 |
| FR-02 | Home | Menampilkan maksimal tiga task utama, pending approval, system status, dan ringkasan agenda. | P0 |
| FR-03 | Projects & Tasks | Membuat, mencari, mengubah, menyelesaikan task; CRUD proyek; prioritas, status, deadline, relasi proyek. | P0 |
| FR-04 | Approval Center | Preview tindakan, approve/reject, payload hash, expiry, one-time use. | P0 |
| FR-05 | Automation Hub | Antrean job, worker claim, retry terbatas, audit status. | P0 |
| FR-06 | Content Operations | Metadata konten, AI label, validasi media, target platform; pilot YouTube. | P0 pilot |
| FR-07 | System Monitor | Health n8n/poller/platform, external heartbeat, failed-job alert. | P0 pilot |
| FR-08 | Personal Assistant | Chat/command, pemilihan agent, conversation dan message. | P1 |
| FR-09 | Structured Memory | Membuat, mencari, mengedit, mengategorikan memory; perubahan mengikuti approval sesuai risiko. | P1 |
| FR-10 | Family Compass | Profil anggota keluarga dan catatan privat terenkripsi; AI access default `false`. | P1 |
| FR-11 | Universal Inbox | Menerima dan mengelompokkan materi/instruksi; status `new`, `ready`, `needs_fix`. | P1 |
| FR-12 | Storage & Backup | Asset registry, Drive ID, checksum, backup DB/workflow/credentials/encryption key, restore test. | P1 |
| FR-13 | Knowledge Base | Menyimpan dan mencari dokumen/referensi dengan scope akses pemilik. | P2 |
| FR-14 | Analytics | Laporan publikasi dan engagement secara read-only jika API menyediakan data. | P2 |

### 5.1 Modul produk

1. **Personal Assistant:** pusat percakapan Anggana, command natural language, pemanggilan agent spesialis, ringkasan dan rekomendasi.
2. **Structured Memory:** informasi penting yang terstruktur, dapat dicari dan dihubungkan dengan proyek/task.
3. **Daily Operations:** task, Daily Briefing, prioritas, deadline, reminder, integrasi kalender.
4. **Project Management:** proyek, tujuan, milestone, task, progres, dokumen dan aset.
5. **Family Compass:** visi, kebutuhan, rencana, dan catatan keluarga yang privat.
6. **Universal Inbox & Approval Center:** intake, antrean, preview, persetujuan, dan riwayat.
7. **Automation Hub:** n8n workflows, agent, integrasi layanan, notifikasi, dan retry.
8. **Storage & Backup Manager:** file, kapasitas, backup, arsip, validasi dan restore.
9. **System & Analytics Monitor:** status sistem, workflow, error, token, aktivitas, dan peringatan.
10. **Knowledge Base & Search:** dokumen, referensi, pencarian semantik, dan catatan pembelajaran.

## 6. Approval Berbasis Risiko

| Risiko | Aturan | Contoh |
|---|---|---|
| Low | Boleh otomatis; Undo tersedia. | Membuat task, menyimpan catatan normal. |
| Medium | Konfirmasi satu tap. | Mengubah memory, membuat jadwal, memindahkan file. |
| High | Preview lengkap dan approval eksplisit; payload tidak boleh berubah. | Menghapus file, upload, publikasi, konfigurasi, tindakan eksternal. |

Persyaratan:
- Approval terikat pada tindakan/payload spesifik.
- Payload hash dihitung ulang di sisi server pada saat keputusan dan eksekusi.
- Approval memiliki expiry dan hanya dapat digunakan sekali.
- Perubahan payload membatalkan approval lama.
- Tombol Telegram membawa opaque approval reference dan nonce, bukan payload tindakan atau secret.
- Audit log mencatat pemohon, pemberi persetujuan, waktu, hasil, dan konteks tanpa menyimpan raw secret.

## 7. Persyaratan Operasi Konten

### 7.1 Alur

1. **Intake:** konten memiliki project, format, judul, caption/deskripsi, file reference, target platform, dan metadata AI.
2. **Validation:** periksa ukuran file, MIME, durasi, resolusi/rasio, audio track, batas judul/caption, dan metadata wajib.
3. **Approval:** kartu utama pukul 06.00 WIB; reminder 08.00; cutoff 09.00. Konten susulan memperoleh approval terpisah.
4. **No response:** konten tidak tayang; status menjadi `missed_approval` dan perlu approval/reschedule baru.
5. **Execution:** buat publishing job idempotent; upload; jadwalkan jika didukung; simpan external ID; verifikasi status platform.
6. **Retry:** hanya setelah kegagalan dipastikan. Jangan retry buta pada status `uploading` atau hasil yang belum diketahui.

### 7.2 Akun dan target publikasi

| Proyek | Platform | Identitas/tujuan |
|---|---|---|
| Kibulogi | YouTube, Instagram, TikTok | Akun Kibulogi |
| Cang Ajie | Instagram | `cang.ajie` |
| DIKAJI | Instagram | `dikaji.ai` |
| TOS | YouTube | Kanal YouTube pribadi |

### 7.3 Target produksi Kibulogi

- 4 short reguler per hari = 28 per minggu.
- 2 long-form per minggu.
- Setiap long-form menghasilkan 4 short turunan = 8 short turunan per minggu.
- Total 36 short unik dan 2 long-form, atau 38 aset video unik per minggu.
- Estimasi 110 publishing jobs/minggu hanya jika 36 short dipost ke tiga platform dan 2 long-form ke YouTube. Angka ini estimasi kapasitas, bukan kewajiban MVP.

### 7.4 Penandaan AI

| Proyek/format | Default label |
|---|---|
| Kibulogi | Ya |
| DIKAJI Carousel | Ya |
| TOS | Ya |
| Cang Ajie | Tidak, kecuali ada materi AI |
| Reels dengan wajah asli pengguna | Tidak, kecuali sebagian materi dibuat AI |

Penerapan label pada tiap platform harus mengikuti kebijakan platform yang berlaku.

### 7.5 Kesiapan platform

- **YouTube:** upload melalui YouTube Data API; verifikasi video ID dan status. Untuk penjadwalan, gunakan `privacyStatus=private` dan `publishAt` dalam ISO 8601 jika memenuhi persyaratan platform. Verifikasi kuota aktual di Google Cloud Console.
- **Instagram:** publikasi tetap di balik readiness flag sampai eligibility akun, jalur login, permission, token, dan pemrosesan media diuji. Fallback adalah task publikasi manual.
- **TikTok:** Direct Post memerlukan developer app, Content Posting API, scope `video.publish` yang disetujui, otorisasi creator, dan pemeriksaan creator info. Direct Post bukan janji MVP; siapkan draft/manual fallback.
- **DIKAJI:** audit aplikasi Vercel dan alur Google Drive/YAML terlebih dahulu; pertahankan kode yang sudah bekerja.

## 8. Integrasi dan Arsitektur Produk

### 8.1 Keputusan yang dikunci

- Nama produk Anggana Cita; asisten bernama Anggana; command personal `@aji`.
- Telegram memakai Long Polling `getUpdates`, tanpa Cloudflare Tunnel untuk ingress Telegram.
- n8n berjalan lokal di laptop; workflow modular.
- Antigravity digunakan untuk build dan maintenance.
- Approval tiga tingkat risiko; tindakan eksternal dan publikasi berisiko tinggi wajib approval.
- Google Drive menjadi sumber utama aset media sejauh praktis; file lokal hanya sementara.

### 8.2 Usulan teknis yang harus diaudit

- Frontend: Next.js + TypeScript + responsive UI pada Vercel.
- Auth/data: Supabase-compatible PostgreSQL + Auth + RLS; verifikasi biaya, limit, backup dan fitur.
- Telegram ingress: Node.js poller lokal + SQLite durable spool + local-only n8n webhook.
- n8n: gunakan instalasi lokal yang stabil; jangan menambah Docker/WSL tanpa alasan teknis.

### 8.3 Telegram Long Polling

- Jangan hubungkan n8n Telegram Trigger ke bot yang sama karena node tersebut mendaftarkan webhook.
- Poller memeriksa `getWebhookInfo`; jika webhook aktif, hentikan dan tampilkan error setup.
- Migrasi ke polling dilakukan secara terkendali dengan `deleteWebhook`; jangan membuang pending updates.
- `getUpdates` memakai `timeout=30` dan `allowed_updates=[message, callback_query]`.
- Simpan `update_id` dan payload ke SQLite sebelum offset dimajukan.
- Gunakan unique `update_id` untuk deduplikasi.
- Forward ke `http://127.0.0.1:5678/webhook/telegram-inbound` dengan private local header/token.
- Tandai forwarded hanya setelah menerima respons 2xx; n8n juga melakukan deduplikasi.
- Update Telegram dapat kedaluwarsa setelah maksimum 24 jam; heartbeat dan recovery alert wajib.

### 8.4 Peran n8n

n8n menjalankan job dan melaporkan hasil; database menjadi sumber kebenaran state produk. Workflow dibuat kecil berdasarkan tanggung jawab. Credentials disimpan di credential store, bukan source code atau exported workflow. Job harus memakai claim/lease, attempt counter, idempotency, dan reconciliation untuk hasil yang tidak diketahui.

## 9. Keamanan, Privasi, dan Reliabilitas

- Telegram hanya menerima perintah dari user ID whitelist.
- Callback approval divalidasi, memiliki expiry, nonce/opaque reference, dan one-time use.
- Secret tidak pernah dikirim ke browser atau ditulis ke log.
- Telegram token, OAuth token, AI keys, database credentials, dan n8n encryption key disimpan di secret store/credentials.
- Browser hanya menerima public anon configuration dan user JWT; tidak pernah service role atau provider secrets.
- Family Compass dienkripsi sebelum ditulis ke database; AI access default `false`.
- Laptop mati/tidur menghentikan n8n dan poller; external heartbeat memberi tahu status offline.
- Jika n8n mati tetapi poller aktif, event tetap antre di SQLite dan handoff dicoba ulang.
- Jika poller mati, Telegram update dapat tertahan sampai batas retensi Telegram.
- Jika database tidak tersedia, jangan jalankan tindakan irreversible.
- Jika upload berstatus unknown, lakukan reconciliation ke platform sebelum retry.

## 10. Storage dan Backup

| Media | Penggunaan |
|---|---|
| SSD laptop | Aplikasi, database aktif, file kerja sementara. |
| HDD eksternal | Arsip dan file besar. |
| Google Drive | Backup dan penyimpanan cloud. |

Backup wajib mencakup database, workflow n8n, konfigurasi, project files, conversation history, credentials, dan n8n encryption key. Backup baru dianggap operasional setelah minimal satu restore drill berhasil. File lokal tidak boleh dihapus sebelum salinan tujuan diverifikasi dan tindakan penghapusan memperoleh approval.

Setiap asset menyimpan provider, provider file ID, nama, MIME type, ukuran, checksum, retention class, dan waktu verifikasi. Master video disimpan di Drive bila memungkinkan; SSD hanya menyimpan salinan pemrosesan sementara. File temporary baru boleh dibersihkan setelah upload/salinan diverifikasi.

## 11. Kriteria Keberhasilan

- 100% tindakan high-risk memerlukan approval valid dan belum kedaluwarsa.
- Tidak ada publikasi ganda untuk idempotency key yang sama.
- Pilot berjalan 14 hari berturut-turut tanpa publikasi meleset/ganda untuk item yang disetujui.
- Backup memiliki minimal satu restore drill yang berhasil.
- Setiap Telegram update yang diterima disimpan durable sebelum offset dimajukan.
- Task utama, approval pending, dan system status terlihat di Home tanpa membuka modul sekunder.

## 12. Roadmap dan Definition of Done

| Tahap | Fokus | Exit criteria |
|---|---|---|
| Stage 0 | Audit existing app, Vercel, Drive/YAML DIKAJI, n8n, disk, backup. | Inventaris dan rekomendasi no-rebuild disetujui. |
| Stage 1 | Auth, Postgres schema, RLS, audit log, secrets, backup/restore plan. | Isolasi data owner lulus; restore drill selesai. |
| Stage 2 | Telegram poller, SQLite spool, localhost n8n handoff, whitelist, callback validation. | Message/callback bertahan setelah n8n restart; duplicate update tidak menggandakan tindakan. |
| Stage 3 | Pilot YouTube: validasi, approval, upload, schedule, status verification. | 14 hari tanpa miss/duplicate untuk konten approved. |
| Stage 4 | Instagram/TikTok readiness dan manual fallback. | Direct posting hanya aktif setelah izin dan live tests lolos. |
| Stage 5 | Home, task, project, assistant, memory, inbox, Family Compass. | P0 usable end-to-end di desktop dan mobile. |
| Stage 6 | Provider router, analytics, knowledge search, advanced automation. | Biaya provider terukur; privacy tests lulus. |

Definition of Done P0:
- Pengguna dapat login dan hanya melihat data miliknya.
- Create/update/complete task bekerja di desktop dan mobile.
- Approval menampilkan preview immutable, expiry bekerja, keputusan stale/duplicate ditolak.
- Telegram poller memakai `getUpdates` dan tidak memiliki active webhook.
- n8n menerima event poller lokal dan memproses tindakan low-risk yang sesuai.
- YouTube pilot memverifikasi setiap upload dan tidak blind-retry hasil unknown.
- Heartbeat mendeteksi laptop/poller/n8n offline.
- Backup mencakup database, workflow, credentials, encryption key dan dapat direstore.

## 13. Keputusan Terbuka

Hal berikut belum boleh dianggap final sebelum audit/proof of concept:

1. Reuse atau proyek baru untuk frontend Next.js/Vercel.
2. Provider PostgreSQL/Auth setelah verifikasi free-tier, limit, backup, dan biaya.
3. Packaging poller dan pengelolaan startup Windows Task Scheduler.
4. Key storage, rotasi, dan prosedur restore untuk enkripsi Family Compass.
5. Jalur OAuth Google Drive dan kebutuhan URL media yang dapat diakses platform.
6. Brand lock final setelah wireframe/design review.

## 14. Batas Dokumen

PRD ini adalah spesifikasi kebutuhan produk, bukan bukti bahwa integrasi, akun, permission, deployment, backup, atau workflow sudah aktif. Mulai dari Stage 0 audit, lalu validasi Telegram Long Polling architecture spike sebelum memperluas implementasi.
