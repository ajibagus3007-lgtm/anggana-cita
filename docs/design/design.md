# Anggana Cita — UI/UX Design Specification

**Versi:** v1.2b  
**Tanggal basis:** 16 Desember 2026  
**Status:** Design direction dan spesifikasi awal; perlu wireframe serta review sebelum design lock.

## 1. Design Vision

Anggana Cita memakai arah visual **Soft Playful Productivity**: ruang kerja digital yang personal, modern, ringan, dan memiliki kepribadian tanpa terasa seperti dashboard administrasi yang kaku.

Arah visual mengambil inspirasi dari referensi pengguna: rounded surfaces, pastel dengan aksen cerah, ilustrasi/avatars, komposisi mobile yang ramah, serta hierarki editorial yang jelas. Referensi adalah inspirasi arah, bukan aset produksi dan bukan instruksi untuk menyalin tampilan aplikasi lain.

### Prinsip desain

1. **Personal, bukan kekanak-kanakan.** Ilustrasi dan avatar menjadi aksen, tetapi struktur informasi tetap matang.
2. **Playful, bukan ramai.** Warna cerah digunakan untuk fokus, status, dan aksen, bukan memberi warna berbeda pada setiap kartu.
3. **Productivity first.** Task, approval, agenda, dan system status harus cepat dipindai.
4. **Progressive disclosure.** Home menampilkan ringkasan; detail berada di halaman/modul terkait.
5. **Consistent responsive behavior.** Desktop dan mobile memiliki pola navigasi dan komponen yang konsisten.
6. **Accessible by default.** Kontras, ukuran teks, focus state, dan target sentuh harus nyaman.

## 2. Visual Personality

| Atribut | Arah |
|---|---|
| Mood | Optimistis, tenang, terorganisasi, kreatif, personal. |
| Shape | Rounded cards dan controls; radius konsisten, tidak berlebihan. |
| Surface | Latar netral terang, panel putih/soft tint, pemisahan section yang jelas. |
| Color | Violet sebagai kandidat primary; warm orange dan pastel sebagai aksen. Brand lock masih terbuka. |
| Typography | Sans-serif modern; heading tegas, body sangat terbaca, metadata ringkas. |
| Illustration | Ilustrasi personal/karakter dan avatar sebagai aksen, bukan dekorasi di setiap area. |
| Iconography | Satu keluarga ikon outline/filled yang konsisten; gunakan ikon bersama label untuk fungsi penting. |
| Motion | Transisi singkat dan fungsional; hormati reduced-motion preference. |

## 3. Layout System

### 3.1 Desktop

- Sidebar tetap untuk navigasi utama.
- Top bar berisi identitas halaman, pencarian/quick action bila relevan, notifikasi, dan profil.
- Konten utama menggunakan grid responsif dengan lebar baca yang terkontrol.
- Panel sekunder hanya muncul bila membantu tugas saat ini.
- Jangan menumpuk terlalu banyak kartu dalam satu viewport.

### 3.2 Mobile

- Gunakan bottom navigation untuk tujuan utama yang paling sering dipakai.
- Sidebar desktop berubah menjadi drawer/menu yang mudah dijangkau.
- Kartu disusun satu kolom; tindakan utama memiliki target sentuh yang cukup besar.
- Tabel kompleks berubah menjadi list/card yang mempertahankan label dan status.
- Approval detail menggunakan halaman penuh atau bottom sheet yang tidak menutupi informasi penting.

### 3.3 Responsive behavior

- Mobile: satu kolom, navigasi ringkas, CTA utama mudah dijangkau ibu jari.
- Tablet: dua kolom bila ruang cukup; sidebar dapat menjadi collapsible.
- Desktop: sidebar + konten utama; panel samping hanya untuk konteks tambahan.
- Breakpoint final ditentukan saat implementasi setelah pengujian pada perangkat nyata.

## 4. Information Architecture

Navigasi utama:

1. Home
2. Assistant
3. Projects
4. Family Compass
5. Inbox & Approval
6. Automation
7. Knowledge Base
8. Storage
9. System Monitor

Task dan kalender dapat diakses dari Daily Operations dan ringkasan Home. Pengaturan akun dan sistem ditempatkan terpisah dari navigasi aktivitas harian.

## 5. Home Dashboard

Home adalah pusat orientasi harian, bukan halaman analitik penuh.

### Urutan konten yang disarankan

1. **Personal greeting / hero:** sapaan singkat dan identitas Anggana. Ilustrasi atau avatar boleh digunakan sebagai aksen.
2. **Prompt utama:** “Hari ini fokus apa?” sebagai entry point ke Assistant atau quick task.
3. **Top priorities:** maksimal tiga task utama dengan prioritas, deadline, dan status.
4. **Pending approvals:** jumlah dan ringkasan item yang menunggu tindakan; high-risk approval harus jelas.
5. **Daily Briefing:** satu kartu ringkas yang dapat dibuka untuk agenda, deadline terdekat, dan satu saran prioritas.
6. **System status:** indikator ringkas n8n, Telegram poller, dan koneksi platform penting.

Storage, analytics, dan seluruh proyek aktif tidak perlu memenuhi Home. Tampilkan detail hanya ketika pengguna membukanya atau saat ada peringatan.

## 6. Modul dan Pola Halaman

### 6.1 Assistant

- Tampilan percakapan yang ringan dan familiar.
- Bedakan pesan pengguna, Anggana, dan agent spesialis.
- Tampilkan status proses ketika workflow berjalan.
- Jawaban yang menghasilkan tindakan harus menyediakan preview dan status approval.
- Jangan tampilkan secret, raw token, atau data Family Compass tanpa izin eksplisit.

### 6.2 Projects & Tasks

- Project list menggunakan kartu/list ringkas dengan nama, status, progres, dan next milestone.
- Task list mendukung filter status, prioritas, deadline, dan proyek.
- Task detail menampilkan deskripsi, checklist/subtask bila ada, deadline, relasi, dan riwayat.
- Tindakan cepat: tambah task, tandai selesai, ubah prioritas.

### 6.3 Family Compass

- Ruang privat dengan akses yang sengaja dipisahkan secara visual dan permission.
- Profil anggota keluarga dapat memakai foto/ikon yang disediakan pengguna.
- Hindari menampilkan detail sensitif di Home atau notifikasi lock-screen.
- Tampilkan indikator bahwa data tidak dikirim ke AI secara default.

### 6.4 Inbox & Approval Center

- Inbox memiliki filter `new`, `ready`, `needs_fix`, dan status approval.
- Approval item menampilkan tindakan, target, risiko, expiry, serta preview payload.
- Untuk publikasi konten, tampilkan judul, media preview, platform, jadwal, caption/deskripsi, AI label, dan validation status.
- Tombol approve/reject harus jelas dan tidak berdekatan secara membingungkan.
- “Approve all” hanya tersedia jika seluruh item yang disetujui tampil dalam preview dan payload hash tidak berubah.
- Jika payload berubah, tampilkan bahwa approval sebelumnya tidak berlaku.

### 6.5 Automation Hub

- Daftar workflow dengan nama, fungsi, status terakhir, waktu eksekusi, dan error ringkas.
- Tindakan berisiko seperti menjalankan ulang workflow harus menampilkan konsekuensi dan konfirmasi.
- Jangan menampilkan credential value.

### 6.6 Storage & Backup

- Ringkasan kapasitas per media: SSD, HDD eksternal, Google Drive.
- Status backup: last run, verification, restore-test status.
- Tampilkan checksum/verification state untuk file penting.
- Penghapusan file adalah tindakan high-risk dengan preview lokasi, ukuran, dan salinan tujuan.

### 6.7 System Monitor

- Status n8n, poller, database, heartbeat, dan integrasi.
- Bedakan `healthy`, `degraded`, `offline`, dan `unknown`.
- Error harus memiliki waktu, komponen, dampak, dan tindakan pemulihan yang disarankan.

## 7. Component Inventory

| Komponen | Penggunaan | States minimum |
|---|---|---|
| Button | Primary/secondary/destructive action | default, hover, focus, disabled, loading |
| Card | Ringkasan task/project/status | default, interactive, selected |
| Status badge | Status workflow, task, approval | semantic variants |
| Task row | Task ringkas | active, overdue, complete |
| Approval card | Preview tindakan | pending, approved, rejected, expired, stale |
| Media preview | Konten publikasi | loading, ready, invalid, missing |
| Progress indicator | Progres project/goal | normal, complete, delayed |
| Empty state | Modul tanpa data | illustration optional, clear CTA |
| Alert/toast | Feedback sistem | success, info, warning, error |
| Modal/bottom sheet | Detail/konfirmasi | open, closed, loading |
| Navigation item | Perpindahan halaman | default, active, disabled |
| Form field | Input data | default, focus, error, disabled |

## 8. Design Tokens (Draft)

Nilai berikut adalah titik awal, bukan brand lock. Simpan sebagai CSS variables/design tokens dan jangan hard-code warna per komponen.

### 8.1 Color roles

| Token | Draft value | Fungsi |
|---|---|---|
| `color.brand.primary` | `#6657D9` | Primary action dan identitas utama kandidat. |
| `color.brand.primary-soft` | `#EEEAFE` | Soft background untuk highlight. |
| `color.brand.accent` | `#F29A55` | Warm accent dan emphasis terbatas. |
| `color.brand.accent-soft` | `#FFF0E4` | Warm surface. |
| `color.surface.canvas` | `#F7F7FB` | Latar aplikasi. |
| `color.surface.card` | `#FFFFFF` | Kartu utama. |
| `color.surface.subtle` | `#F1F1F6` | Surface sekunder. |
| `color.text.primary` | `#24243A` | Teks utama. |
| `color.text.secondary` | `#77778B` | Teks sekunder. |
| `color.border.default` | `#E7E6EF` | Border dan divider. |
| `color.status.success` | `#27845B` | Berhasil/sehat. |
| `color.status.warning` | `#C9872C` | Perlu perhatian. |
| `color.status.danger` | `#C94F58` | Error/tindakan berbahaya. |
| `color.status.info` | `#477BC4` | Informasi. |

Status tidak boleh dibedakan dengan warna saja; selalu sertakan label/ikon.

### 8.2 Shape and spacing

- Radius card: 16–24 px.
- Radius control: 10–14 px.
- Radius pill: 999 px.
- Spacing scale: 4, 8, 12, 16, 24, 32, 40, 48 px.
- Card padding: 16–24 px tergantung breakpoint.
- Gunakan shadow lembut hanya untuk elevasi; jangan mengandalkan shadow sebagai satu-satunya pemisah.

### 8.3 Typography

- Pilih satu keluarga sans-serif utama yang mendukung karakter Indonesia dan angka dengan baik.
- Heading page: tegas, ringkas, tidak terlalu dekoratif.
- Body: mudah dibaca pada ukuran mobile.
- Metadata: lebih kecil tetapi tetap memenuhi aksesibilitas.
- Gunakan tabular numerals untuk angka statistik, tanggal, dan counter.

## 9. Illustration & Asset Direction

- Ilustrasi karakter/mascot dapat menjadi elemen khas Anggana, tetapi desain karakter final belum ditetapkan.
- Avatar anggota keluarga hanya berasal dari foto/ilustrasi yang dipilih pengguna.
- Ilustrasi empty state harus membantu memahami fungsi atau langkah berikutnya.
- Optimalkan ilustrasi sebagai WebP/SVG sesuai kebutuhan.
- Jangan memakai screenshot referensi yang diunggah sebagai aset UI produksi.
- Jangan menggunakan ilustrasi dekoratif pada setiap kartu; sisakan ruang kosong agar antarmuka tidak ramai.

## 10. Interaction, Feedback, and Motion

- Setiap aksi yang memerlukan waktu menampilkan loading/progress state.
- Setiap aksi selesai menampilkan hasil yang jelas.
- Error menjelaskan apa yang gagal dan langkah aman berikutnya.
- Tindakan destructive selalu meminta konfirmasi dan menampilkan target yang akan terdampak.
- Approval high-risk menampilkan preview immutable sebelum konfirmasi.
- Animasi singkat dan tidak menghambat alur kerja.
- Hormati pengaturan reduced motion.
- Jangan menganggap klik tombol berarti tindakan berhasil sebelum backend mengonfirmasi.

## 11. Accessibility & Responsive Quality

- Kontras teks dan komponen interaktif harus diuji.
- Semua kontrol dapat dioperasikan dengan keyboard.
- Focus indicator harus terlihat.
- Input memiliki label dan pesan error yang jelas.
- Target sentuh mobile harus nyaman.
- Status selalu memiliki teks, bukan warna saja.
- Uji pada ukuran layar mobile, tablet, dan desktop.
- Pastikan layout tetap terbaca pada zoom browser.

## 12. Design Acceptance Criteria

1. Home menampilkan fokus harian, approval pending, dan system status tanpa perlu membuka modul lain.
2. Pengguna dapat menemukan navigasi utama dengan cepat di desktop dan mobile.
3. Approval high-risk memiliki preview lengkap, expiry, dan state stale/expired yang jelas.
4. Family Compass tidak mengekspos detail privat di ringkasan umum.
5. Tampilan tidak bergantung pada warna saja untuk menyampaikan status.
6. Tidak ada ilustrasi dekoratif yang mengganggu pembacaan task/approval.
7. Komponen memiliki states default, focus, disabled, loading, dan error sesuai kebutuhan.
8. Wireframe dan prototype diuji pada perangkat nyata sebelum design lock.

## 13. Design Deliverables Berikutnya

Urutan kerja desain:

1. Sitemap dan user flow untuk Home, Task, Approval, Assistant.
2. Low-fidelity wireframe desktop dan mobile.
3. Design tokens dan komponen dasar.
4. High-fidelity Home desktop/mobile.
5. Approval Center dan content preview.
6. Projects & Tasks.
7. Family Compass dengan privacy states.
8. Prototype interaktif dan usability review.
9. Handoff spesifikasi komponen ke implementasi frontend.

## 14. Open Design Decisions

- Final brand palette dan primary hue.
- Typeface final.
- Apakah Anggana memiliki mascot/character permanen atau hanya avatar/ilustrasi kontekstual.
- Navigasi mobile final: bottom navigation item count dan struktur menu lainnya.
- Detail dark mode: bukan kebutuhan P0 sampai diminta dan diverifikasi.
- Final breakpoints dan grid setelah wireframe diuji.

---

**Batas dokumen:** Ini adalah spesifikasi arah desain v1.2b, bukan mockup final atau bukti implementasi UI. Screenshot referensi hanya menjadi inspirasi visual. Design lock dilakukan setelah wireframe, prototype, dan review pengguna.
