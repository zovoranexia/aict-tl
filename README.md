# AICT-TL Website

Landing page, API, database dan dashboard admin untuk **Associação Informação Comunicação e Tecnologia de Timor-Leste (AICT-TL)**.

- **Frontend** — HTML/CSS/JS murni (tanpa build step): loader animasi logo, parallax scrolling (scroll + mouse), mode terang/gelap, responsif.
- **4 bahasa** — Tetum (default), Portugis, Inggris, Indonesia. Teks tetap ada di `public/assets/i18n/*.json`; konten dinamis (berita, program, tim, alamat) disimpan multibahasa di database.
- **Backend** — Node.js + Express. **Database** — SQLite (modul bawaan `node:sqlite`, tanpa kompilasi native).
- **Dashboard admin** — `/admin/` dengan **RBAC** (role + permission yang bisa diatur dari UI), audit log, upload gambar.

## Menjalankan

Butuh Node.js ≥ 22.13.

```powershell
npm install
npm start          # http://localhost:3000   (admin: /admin/)
```

Saat **pertama kali** dijalankan, akun Super Admin dibuat otomatis dan kredensialnya dicetak **sekali** di konsol
(`admin@aict-tl.local` + password acak; wajib diganti saat login pertama). Untuk menentukan sendiri:

```powershell
$env:ADMIN_EMAIL="nama@aict.tl"; $env:ADMIN_PASSWORD="PasswordKuat123"; npm start
```

Tes otomatis (RBAC, CSRF, upload, eskalasi hak akses): `npm test`

## Instalasi di VPS

Panduan lengkap langkah demi langkah (Ubuntu 24.04, Website + Member Portal dalam satu VPS, HTTPS, systemd, backup, update): **[docs/PANDUAN-VPS.md](docs/PANDUAN-VPS.md)**. Berkas pendukung ada di `deploy/`.

## Konfigurasi (environment)

| Variabel | Fungsi |
|---|---|
| `PORT` | Port server (default 3000) |
| `HOST` | Alamat yang didengarkan (default semua antarmuka). Di VPS isi `127.0.0.1` agar hanya reverse proxy yang bisa mengakses |
| `NODE_ENV=production` | Cookie sesi `Secure` + CSP `upgrade-insecure-requests` — **wajib** di belakang HTTPS |
| `TRUST_PROXY` | `true` bila di belakang reverse proxy (Nginx/Caddy) agar rate-limit memakai IP asli |
| `JWT_SECRET` | Kunci sesi (≥ 32 karakter). Bila kosong dibuat otomatis di `data/.jwt-secret` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Akun Super Admin awal (hanya dipakai bila belum ada user) |
| `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME` | Email konfirmasi pendaftaran acara via Brevo. **Hanya dari environment**, tidak pernah disimpan di database/UI. Tanpa ini pendaftaran tetap berjalan, hanya tanpa email |
| `PUBLIC_URL` | Alamat publik website (mis. `https://ict.org.tl`) — dipakai untuk tautan pembatalan di email |
| `REGISTER_RATE_LIMIT` | Batas pendaftaran acara per IP per 15 menit (default 30) |
| `DATA_DIR`, `UPLOAD_DIR` | Lokasi database & unggahan (default `data/`, `uploads/`) — **backup keduanya** |

## RBAC

Role bawaan (dapat diubah dari **Roles & permissions**, atau buat role baru):

| Role | Kemampuan |
|---|---|
| Super Admin | Semua, termasuk kontrol akses (tidak bisa diubah/dihapus) |
| Administrator | Semua konten, keanggotaan, pengaturan, audit — tanpa kelola user/role |
| Editor | Berita (termasuk publish), agenda, dokumen, program, tim, mitra, upload |
| Contributor | Menulis draft berita saja; editor yang mem-publish |
| Membership Officer | Aplikasi anggota, pesan kontak, melihat agenda & data pendaftar acara (ekspor/batalkan) |
| Viewer | Hanya-baca |

Aturan keamanan: izin diperiksa **di server** pada setiap request (UI hanya menyembunyikan menu); perubahan role/nonaktif user berlaku seketika;
pengguna tidak bisa memberi role/izin yang melebihi miliknya; tidak bisa menghapus diri sendiri atau Super Admin terakhir.

## Struktur

```
server/            Express API (db.js skema+seed, auth.js, routes/)
public/            Situs publik (index.html, assets/) dan dashboard (admin/)
public/assets/i18n Terjemahan UI: tet, pt, en, id
test/              Tes integrasi (node:test)
data/, uploads/    Database & unggahan (di-.gitignore)
```

## Mengelola konten

Dari `/admin/`: **News** (multibahasa, draft/publish, gambar sampul), **Programs**, **Organs & Team** (Direção, Conselho Fiscal, Assembleia Geral),
**Partners** (bagian tampil otomatis jika ada), **Site settings** (alamat, telepon, email, media sosial),
serta **Messages** (formulir kontak).

**Pendaftaran anggota & kartu** dikelola aplikasi terpisah, **Member Portal** (`D:\AICT-TL\WebApps\Member`). Tombol di bagian Keanggotaan website menautkan ke sana; atur alamatnya di **Site settings → Member Portal URL** (kosongkan untuk menyembunyikan). Endpoint `/api/public/membership` dan menu *Applications* lama tetap ada hanya untuk data lama.

Konten Estatuto (visi, misi, 5 fins, 8 prinsip, kategori anggota, organ sosial) ada di berkas i18n. Alamat & telepon diambil dari Estatuto.
Email publik dikosongkan (tidak tercantum di Estatuto) — isi di **Site settings**.

> ⚠️ Terjemahan Tetum, Portugis dan Indonesia ditulis berdasarkan Estatuto; mohon **ditinjau penutur asli** sebelum rilis.

## Halaman publik: agenda, dokumen, pendaftaran acara

- **Events** (admin): judul/ringkasan/detail 4 bahasa, waktu (waktu Dili, UTC+9), lokasi, kapasitas, buka/tutup pendaftaran, draft/publish. Tombol **Registrations** menampilkan pendaftar, ekspor CSV (aman dari formula injection, tercatat di audit log), batalkan/hapus.
- Pengunjung membuka kartu acara → dialog detail (tautan langsung `#event/<slug>`), tombol **Add to calendar** (`.ics`), dan formulir pendaftaran dengan **persetujuan Kebijakan Privasi** wajib. Email yang sama tidak bisa dipakai untuk "mengintip" siapa yang sudah terdaftar; saat penuh/tutup ditampilkan pesan yang sesuai.
- Email konfirmasi (Brevo, bahasa pendaftar) memuat tautan **pembatalan sekali pakai** (`#cancel/<token>`; hanya hash token yang disimpan).
- **Documents** (admin): unggah PDF / Word (.docx) / Excel (.xlsx) hingga 15 MB; tipe ditentukan dari isi berkas, bukan ekstensi; berkas **tidak** disajikan statis — hanya lewat endpoint unduhan untuk dokumen berstatus *published* (`Content-Disposition: attachment`). Estatuto **tidak** dipublikasikan otomatis: unggah sendiri lalu publish.
- Halaman `/privacy` (4 bahasa, versi `2026-12`). Formulir kontak dan pendaftaran acara menyimpan versi kebijakan yang disetujui.
- ⚠️ **Teks kebijakan privasi harus ditinjau penasihat hukum** sebelum dipakai resmi. Website memuat Google Fonts (IP pengunjung terkirim ke Google) — sudah diungkap di kebijakan; self-host font bila tidak diinginkan.

## Admin dalam 4 bahasa

Dashboard admin memiliki pengalih **TET · PT · EN · ID** (default Tetum, pilihan diingat di browser). Teks UI ditulis dalam bahasa Inggris dan diterjemahkan saat tampil oleh `public/admin/i18n.js` memakai kamus `public/admin/i18n/{tet,pt,id}.json` (kunci = teks Inggris persis; `{0}` = bagian dinamis). Teks tanpa entri kamus tetap tampil Inggris. Pesan galat server ikut diterjemahkan. Menambah teks baru: tulis dalam bahasa Inggris, tambahkan ke ketiga kamus.
> ⚠️ Terjemahan dibuat dengan bantuan AI dan **harus ditinjau penutur asli**, terutama Tetum (belum ada istilah baku untuk banyak istilah perangkat lunak).

## Catatan keamanan

Sesi JWT di cookie `HttpOnly` + `SameSite=Lax`, header CSRF kustom pada semua request tulis, bcrypt (cost 12), rate-limit login & formulir,
honeypot anti-bot, CSP ketat (tanpa inline script), render konten hanya via `textContent`, upload divalidasi magic-bytes (tanpa SVG), audit log.
