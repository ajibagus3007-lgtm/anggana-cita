# Anggana Cita v1.2b — Stage 9.3: Laporan Pengujian T5–T8

## Ringkasan Status

| Skenario | Status | Catatan Singkat |
| :--- | :--- | :--- |
| **T5. n8n Restart** | **PASS** | Job `STAGE93-T5-JOB` tetap `pending` saat `AngganaN8n` di-restart, lalu diproses WF-01 menjadi `succeeded`. |
| **T6. Callback Timeout** | **PASS (with LIMITATION)** | Replay callback `succeeded` idempoten (`DUP2=True`, `200`). Replay callback `failed` setelah requeue ke `pending` belum idempoten per `attemptCount` (`LIMITATION`). |
| **T7. Notification Reliability** | **LIMITATION** | Tidak dapat mengklaim `exactly-once` delivery. Saat ini berlaku `at-most-once` (`notified_at` ditandai sebelum kirim Telegram); jika persistensi `notified_at` gagal setelah kirim, duplicate delivery dapat terjadi. |
| **T8. Full Recovery** | **PASS** | Setelah restart `AngganaBackend` & `AngganaN8n`, `STAGE93-T8-JOB-1` & `JOB-2` selesai `succeeded` dan `JOB-3` (exhausted) ditandai `failed`. |

---

## Rincian Bukti Pengujian

### T5. n8n Restart — **PASS**
- **Setup**: Task `STAGE93-T5-TASK` & job `STAGE93-T5-JOB` dibuat dengan `status: "pending"`.
- **Aksi**: Proses `n8n` dihentikan dan dinyalakan ulang lewat `Start-ScheduledTask -TaskName "AngganaN8n"`.
- **Hasil**: `http://127.0.0.1:5678/healthz` kembali `ok`. Pemicuan WF-01 mengembalikan `T5_WF01_OK=True JOB_ID=STAGE93-T5-JOB STATUS=succeeded` dengan `claimed_by: "n8n-wf01"` dan `result_json` evaluasi lengkap tersimpan di SQLite.

### T6. Callback Timeout — **PASS (with LIMITATION)**
- **Setup**: Job `STAGE93-T6-JOB` diklaim oleh `stage93-t6-w`.
- **Aksi**: Callback `POST /api/v1/internal/automation-jobs/STAGE93-T6-JOB/complete` (`status: "succeeded"`) dikirim dua kali dengan `Idempotency-Key: stage93-t6-cb-01`.
- **Hasil**: Call pertama `T6_CB1_STATUS=succeeded DUP1=False`, replay ke-2 `CB2_STATUS=succeeded DUP2=True` (HTTP 200, tanpa `409` konflik palsu atau perubahan status).
- **LIMITATION**: Jika callback timeout terjadi pada status `failed` yang langsung me-requeue job kembali ke `pending`, replay berikutnya akan ditolak dengan `409 JOB_NOT_CLAIMED` (aman dari status sukses palsu, namun tidak mengembalikan respons replay dari attempt tersebut).

### T7. Notification Reliability — **LIMITATION**
- **Case A (Telegram gagal)**: `sendTelegramReply` mengembalikan `503 Telegram timeout`. Endpoint `/internal/telegram/notify` mengembalikan HTTP `502` (`delivered: false`). Karena `markJobNotified()` dipanggil sebelum `sendTelegramReply()`, `notified_at` sudah terisi (`notifiedAtSet: true`), sehingga retry berikutnya mengembalikan `skippedDuplicate: true` (mencegah spam, tetapi notifikasi gagal tersebut tidak terkirim ulang secara otomatis — **at-most-once**).
- **Case B (Telegram sukses, persistensi `notified_at` gagal)**: Simulasi kegagalan penyimpanan `notified_at` setelah pengiriman berhasil menghasilkan `telegramCallsOnRetry: 2` (`duplicateRiskConfirmed: true`).
- **Kesimpulan Jujur**: Sistem **tidak menjamin `exactly-once` delivery** untuk notifikasi eksternal Telegram tanpa outbox transaksi 2-fase.

### T8. Full Recovery — **PASS**
- **Setup**: 3 job seeded (`STAGE93-T8-JOB-1` `pending`; `STAGE93-T8-JOB-2` `claimed` lease kedaluwarsa `attempt_count=1/3`; `STAGE93-T8-JOB-3` `claimed` lease kedaluwarsa `attempt_count=3/3`).
- **Aksi**: `AngganaBackend` & `AngganaN8n` di-restart, rekonsiliasi & WF-01 dijalankan.
- **Hasil Akhir di SQLite**:
  - `STAGE93-T8-JOB-1`: `status: "succeeded"`, `attempt_count: 1`, `claimed_by: "n8n-wf01"`
  - `STAGE93-T8-JOB-2`: `status: "succeeded"`, `attempt_count: 2`, `claimed_by: "n8n-wf01"`
  - `STAGE93-T8-JOB-3`: `status: "failed"`, `attempt_count: 3`, `error_message: "Lease expired; max attempts exhausted"`
