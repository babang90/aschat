# Aschat

Aschat adalah aplikasi web chat dengan Supabase untuk akun email, chat realtime, voice note, dan signaling panggilan WebRTC.

## Menyiapkan Supabase

1. Buat project Supabase milik Anda dan aktifkan autentikasi email dengan kata sandi.
2. Atur konfirmasi email dan SMTP di Supabase Auth. Untuk penggunaan publik, gunakan penyedia SMTP Anda agar pesan verifikasi terkirim dengan andal.
3. Jalankan `supabase/schema.sql` sekali dari Supabase SQL Editor.
4. Salin `.env.example` menjadi `.env.local`, lalu isi URL project dan publishable/anon key dari Supabase. Jangan pernah memasukkan `service_role` key ke aplikasi web.
5. Untuk voice note, bucket privat `aschat-voice` dibuat oleh skrip SQL. Aksesnya dibatasi dengan RLS.

Panggilan memakai WebRTC dan server STUN; beberapa jaringan memerlukan layanan TURN tambahan.
Chat baru dimulai dengan email akun Aschat teman yang sudah terdaftar.

## Menjalankan lokal

```powershell
npm install
npm run dev
```

Buka URL yang ditampilkan Vite (umumnya `http://localhost:5173`). Tanpa `.env.local`, aplikasi menampilkan mode demo. Untuk uji dari HP di Wi-Fi yang sama:

```powershell
npm run dev -- --host 0.0.0.0
```

Gunakan alamat LAN komputer dan port yang ditampilkan. Browser HP memerlukan HTTPS untuk akses mikrofon/kamera pada alamat selain localhost.

## Build

```powershell
npm run build
```

## GitHub Pages

Workflow `.github/workflows/pages.yml` menerbitkan Aschat saat ada push ke branch `main`. Sebelum deploy, tambahkan dua repository secrets melalui **Settings → Secrets and variables → Actions**:

- `VITE_SUPABASE_URL`: URL project Supabase.
- `VITE_SUPABASE_ANON_KEY`: publishable key atau legacy anon key Supabase.

Jangan pernah memakai `service_role` key di aplikasi web atau GitHub Actions. Di **Settings → Pages**, pilih **GitHub Actions** sebagai build and deployment source. Jika secrets belum diisi, hasil build akan berjalan dalam mode demo lokal, bukan chat online.
