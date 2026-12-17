# Anggana Cita v1.2b — Known Limitations

1. **Local-Only Deployment**: Aplikasi terikat pada `127.0.0.1` (Windows lokal) dan belum diekspos ke jaringan publik atau domain eksternal.
2. **Supabase Cloud Sync**: Konfigurasi Supabase masih berupa placeholder; seluruh data produksi lokal menggunakan `data/anggana-local.sqlite` hingga migrasi cloud disetujui.
3. **Google Calendar & Google Drive**: Berstatus `disconnected` karena OAuth token/permission kalender dan Drive belum dikonfigurasi oleh owner.
4. **Social Media Auto-Publishing (YouTube/Instagram/TikTok)**: Belum diaktifkan; eksekusi berisiko tinggi tetap tertahan oleh `ApprovalEngine` (`awaiting_approval`).
5. **First-Time Owner Setup**: Jika `auth_users` masih kosong, halaman `/login` akan meminta owner membuat username & password awal satu kali sebelum mengakses dashboard.
