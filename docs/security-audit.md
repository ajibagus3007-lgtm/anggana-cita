# Anggana Cita v1.2b — Security Audit Report (Stage 8)

## 1. Ringkasan Temuan & Mitigasi
| Severity | Temuan Awal | Status | Mitigasi Terimplementasi |
| :--- | :--- | :--- | :--- |
| **Critical** | Web & Next.js BFF belum memiliki autentikasi sesi privat | **Resolved** | `SqliteAuthStore` (`scryptSync` + random salt), `HttpOnly` cookie `anggana_session`, `middleware.ts` redirect ke `/login`, seluruh 41+ BFF route memanggil `getSessionBearer()`. |
| **High** | Backup SQLite memakai raw `Copy-Item` saat WAL aktif & menyimpan `encryptionKey` n8n mentah | **Resolved** | `script/backup-local.ps1` diupgrade ke `VACUUM INTO` snapshot konsisten, `encryptionKey` diredaksi dari salinan backup `.n8n/config`, manifest SHA-256 diverifikasi sebelum retensi. |
| **High** | Auto-start Windows baru mencakup n8n | **Resolved** | `script/register-autostart.ps1` mendaftarkan `AngganaN8n`, `AngganaBackend`, `AngganaWeb`, dan `AngganaPoller` ke Windows Task Scheduler. |
| **Medium** | `/storage` & `/family-compass` masih placeholder | **Resolved** | Implementasi `StorageBackupWorkspace` dan `FamilyCompassWorkspace` (AES-256-GCM, `AI Access: OFF`). |
| **Low** | Redaksi secret pada log dan error | **Resolved** | `sanitizeProviderError`, `sanitizeTelegramError`, dan tidak ada secret/hash password pada response API. |

## 2. Kontrol Keamanan Aktif
- **Authentication & Session**: `scrypt` password hashing, session token SHA-256 hashed di `auth_sessions`, expiry 24 jam, logout invalidation (`revoked_at`).
- **CSRF & Origin**: Mutating BFF requests (`POST`, `PATCH`, `DELETE`) memverifikasi `Origin`/`Referer` hanya dari `127.0.0.1` / `localhost`.
- **Rate Limiting**: `SlidingRateLimiter` (maks 10 percobaan / 5 menit) pada `/api/v1/auth/login` dan `/api/v1/auth/setup` mengembalikan `429 RATE_LIMITED`.
- **Approval Engine**: Server-side SHA-256 payload hash verification, expiry validation, owner isolation, dan one-time consumption.
- **Privacy Boundary**: Memori `private`/`restricted` dan data `Family Compass` tidak pernah masuk ke konteks AI.
