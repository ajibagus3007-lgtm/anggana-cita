# Anggana Cita v1.2b — Stage 9.4: Known Limitations

1. **Bukan `exactly-once` Delivery ke Telegram**:
   - Telegram Bot API (`sendMessage`) tidak mendukung `Idempotency-Key` eksternal.
   - Dengan Transactional Outbox (`pending` → `claimed` → `Telegram` → `delivered`), jika Telegram berhasil mengirim pesan tetapi koneksi terputus atau backend/SQLite gagal sebelum `/notification-outbox/:id/complete` selesai, rekonsiliasi lease akan mengembalikan event ke `pending` dan pengiriman ulang berpotensi menghasilkan pesan ganda (**at-least-once delivery**).
2. **Eksekusi Live ke Akun Telegram Pribadi**:
   - Simulasi kegagalan Telegram (`502`) dan kegagalan DB pada Stage 9.4 diuji menggunakan mock `sendTelegramReply` sesuai aturan agar tidak mengirim spam ke akun Telegram pribadi.
3. **WF-02 s.d. WF-06**:
   - Belum dibuat dan tetap menunggu persetujuan setelah review Stage 9.4.
