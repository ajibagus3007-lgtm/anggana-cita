# Kebijakan Privasi & Keamanan Data AI — Anggana Cita v1.2b

Dokumen ini menjelaskan batasan privasi untuk routing **Hybrid AI Provider** (`Primary: Gemini API` + `Fallback: OpenAI API`).

## 1. Perbedaan Kebijakan Data Provider

| Aspek | Gemini API (Free Tier) | OpenAI API (Paid / Pay-As-You-Go) |
|---|---|---|
| **Penggunaan Data untuk Training / Evaluasi** | Pada tier gratis (tanpa Cloud Billing aktif), Google dapat menggunakan prompt dan respons untuk evaluasi serta peningkatan produk/layanan sesuai ketentuan Gemini API. | Sesuai ketentuan API komersial OpenAI, data yang dikirim via API **tidak** digunakan untuk melatih model secara default (kecuali pengguna mengaktifkan opt-in). |
| **Implikasi untuk Anggana Cita** | Gunakan Gemini Free Tier hanya untuk percakapan umum, brainstorming, dan ringkasan non-sensitif. | Cocok sebagai fallback berbayar yang dibatasi anggaran (`Rp40.000/bulan` operasional + `Rp10.000` cadangan). |

*(Selalu verifikasi ketentuan terbaru masing-masing provider di Google AI Studio / OpenAI Platform sebelum mengaktifkan billing.)*

## 2. Aturan Perlindungan Data Anggana Cita
1. **Family Compass Dilarang Keras Masuk ke AI:** Data dari `family_members` dan `family_private_records` (`ai_access_allowed = false`) tidak pernah dimuat ke `ContextManager` atau dikirim ke provider mana pun.
2. **Filter Structured Memory:** Hanya entri `memories` dengan `aiEligible = true` dan `sensitivity !== 'restricted'` yang boleh masuk ke konteks.
3. **Minimisasi Konteks:** `ContextManager` membatasi riwayat percakapan pada sliding window (`maxMessages = 12`, `maxTotalChars = 6000`).
4. **Usage Log Bebas Prompt & Secret:** `AiBudgetManager` dan `ai_usage_logs` hanya mencatat `provider`, `model`, `inputTokens`, `outputTokens`, `estimatedCostIdr`, `timestamp`, dan `outcome` — **tidak pernah** menyimpan teks prompt lengkap atau API key.
