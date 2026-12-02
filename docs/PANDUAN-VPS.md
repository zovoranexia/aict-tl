# Panduan Instalasi & Konfigurasi di VPS Ubuntu

**AICT-TL Website** (situs publik + dashboard admin) dan **Member Portal** (portal anggota + konsol staf) pada **satu VPS Ubuntu 24.04 LTS**.

![Arsitektur](img/arsitektur.svg)

> **Cara memakai panduan ini.** Kerjakan berurutan dari Bagian 1 sampai 12. Setiap bagian diakhiri kotak **✅ Periksa**: jangan lanjut sebelum hasilnya sama.
> Teks seperti `ict.org.tl` dan `member.ict.org.tl` adalah **contoh domain**; ganti dengan domain Anda sendiri di semua tempat.
> Perintah di kotak kode dijalankan di **terminal server** (lewat SSH), kecuali disebut "di komputer Anda".

![Peta jalan](img/tahapan.svg)

## Daftar isi

1. [Yang perlu disiapkan](#1-yang-perlu-disiapkan)
2. [Siapkan Brevo (pengirim email)](#2-siapkan-brevo-pengirim-email)
3. [Arahkan domain (DNS)](#3-arahkan-domain-dns)
4. [Masuk ke server dan amankan](#4-masuk-ke-server-dan-amankan)
5. [Pasang perangkat lunak](#5-pasang-perangkat-lunak)
6. [Siapkan user dan folder aplikasi](#6-siapkan-user-dan-folder-aplikasi)
7. [Ambil kode dari GitHub](#7-ambil-kode-dari-github)
8. [Isi file konfigurasi (.env)](#8-isi-file-konfigurasi-env)
9. [Jalankan aplikasi sebagai service](#9-jalankan-aplikasi-sebagai-service)
10. [Pasang Caddy (HTTPS otomatis)](#10-pasang-caddy-https-otomatis)
11. [Login pertama dan konfigurasi aplikasi](#11-login-pertama-dan-konfigurasi-aplikasi)
12. [Cadangan (backup) harian](#12-cadangan-backup-harian)
13. [Memperbarui aplikasi](#13-memperbarui-aplikasi)
14. [Pemantauan dan perawatan](#14-pemantauan-dan-perawatan)
15. [Pemecahan masalah](#15-pemecahan-masalah)
16. [Memindahkan data dari komputer lokal (opsional)](#16-memindahkan-data-dari-komputer-lokal-opsional)
17. [Daftar periksa akhir](#17-daftar-periksa-akhir)
18. [Lampiran](#18-lampiran)

---

## 1. Yang perlu disiapkan

| Kebutuhan | Keterangan |
|---|---|
| **VPS** | Ubuntu **24.04 LTS**, minimal **1 vCPU, 1 GB RAM, 20 GB disk** (disarankan 2 GB RAM). Catat **alamat IP publik** dan password/kunci `root` dari penyedia VPS. |
| **Domain** | Dua alamat: satu untuk website (mis. `ict.org.tl`) dan satu untuk portal anggota (mis. `member.ict.org.tl`). Anda harus bisa mengubah **DNS**-nya. |
| **Akun Brevo** | Untuk email verifikasi, reset password, kwitansi, pengingat iuran, dan konfirmasi acara. Lihat Bagian 2. |
| **Akun GitHub** | Akun `zovoranexia` (pemilik repositori) untuk mengizinkan server mengambil repositori **privat** Member Portal. |
| **Komputer Anda** | Windows/Mac/Linux dengan terminal dan **SSH** (di Windows 10/11: PowerShell sudah punya `ssh`). |
| **Pengelola kata sandi** | Untuk menyimpan rahasia (`CARD_SECRET`, API key, kata sandi cadangan). **Jangan** menyimpannya hanya di server. |

**Dua repositori:**

| Aplikasi | Repositori | Status |
|---|---|---|
| Website | `https://github.com/zovoranexia/aict-tl` | publik |
| Member Portal | `https://github.com/zovoranexia/aict-tl-member` | **privat** |

> **Penting — alamat portal tertanam di kartu.** `PUBLIC_URL` Member Portal dicetak sebagai QR di **setiap kartu anggota**.
> Putuskan alamat final (`https://member.ict.org.tl`) **sebelum mencetak kartu pertama** dan jangan diubah lagi.

**Versi Node.js.** Aplikasi butuh Node.js **22.13 atau lebih baru** (memakai modul `node:sqlite` bawaan). Panduan ini memasang **Node.js 24 LTS**.

---

## 2. Siapkan Brevo (pengirim email)

Tanpa Brevo aplikasi tetap jalan, tetapi **tidak ada email**: akun anggota baru dianggap terverifikasi tanpa konfirmasi, tautan lupa password tidak terkirim, kwitansi dan pengingat iuran tidak terkirim. Untuk produksi, siapkan Brevo.

1. Daftar di <https://www.brevo.com> dan masuk.
2. **Verifikasi domain pengirim** (agar email tidak masuk spam):
   *Senders, Domains & Dedicated IPs → Domains → Add a domain* → isi `ict.org.tl`.
   Brevo menampilkan beberapa **record DNS** (kode verifikasi Brevo, **DKIM**, dan **DMARC**). Tambahkan semuanya di pengelola DNS domain Anda (Bagian 3), lalu klik **Authenticate** di Brevo. Propagasi bisa beberapa menit sampai beberapa jam.
3. **Tambahkan pengirim**: *Senders → Add a sender* → nama `AICT-TL`, email `no-reply@ict.org.tl` (alamat pada domain yang baru diverifikasi). Pengirim ini yang nanti ditulis di `BREVO_SENDER_EMAIL`.
4. **Buat API key**: *SMTP & API → API Keys → Generate a new API key*, beri nama `aict-vps`. **Salin kuncinya sekarang** (diawali `xkeysib-`, hanya tampil sekali) dan simpan di pengelola kata sandi.
5. Jika di Brevo Anda mengaktifkan pembatasan IP (*Security → Authorised IPs*), tambahkan **IP VPS** Anda, jika tidak API akan menolak permintaan dari server.

> Batas kirim harian paket gratis Brevo terbatas (periksa angka terbaru di akun Anda). Untuk asosiasi kecil biasanya cukup; pantau jika jumlah anggota besar dan pengingat iuran dikirim massal.
> Nama menu Brevo dapat berubah; yang penting hasil akhirnya: **domain terautentikasi + pengirim + API key**.

**✅ Periksa:** domain berstatus *Authenticated* di Brevo, dan Anda memegang API key.

---

## 3. Arahkan domain (DNS)

Masuk ke pengelola DNS domain Anda (registrar atau Cloudflare, dll.) dan tambahkan:

| Tipe | Nama (host) | Nilai | Keterangan |
|---|---|---|---|
| `A` | `@` (atau `ict.org.tl`) | **IP VPS** | website |
| `A` | `www` | **IP VPS** | dialihkan ke domain utama |
| `A` | `member` | **IP VPS** | member portal |
| `TXT`/`CNAME` | *(sesuai petunjuk Brevo)* | *(sesuai petunjuk Brevo)* | verifikasi domain & DKIM (Bagian 2) |

> Jika memakai **Cloudflare**, atur record `A` ke mode **DNS only** (awan abu-abu) selama memasang HTTPS pertama kali. Setelah selesai boleh diaktifkan proxy, dengan SSL mode **Full (strict)**.
> Untuk domain `.tl`, pastikan nameserver di registrar sudah menunjuk ke pengelola DNS yang Anda pakai.

**✅ Periksa (di komputer Anda, tunggu sampai berhasil):**

```powershell
nslookup ict.org.tl
nslookup member.ict.org.tl
```

Keduanya harus menampilkan **IP VPS Anda**. Jika belum, tunggu dan ulangi (bisa sampai beberapa jam).

---

## 4. Masuk ke server dan amankan

### 4.1 Masuk pertama kali

Di komputer Anda (ganti `IP_VPS`):

```powershell
ssh root@IP_VPS
```

Jawab `yes` untuk pertanyaan fingerprint, lalu masukkan password dari penyedia VPS. Perbarui sistem:

```bash
apt update && apt full-upgrade -y
reboot
```

Tunggu ±1 menit, lalu masuk lagi (`ssh root@IP_VPS`).

### 4.2 Buat user admin `deploy`

Jangan bekerja sebagai `root`. Buat user biasa dengan hak `sudo`:

```bash
adduser deploy
usermod -aG sudo deploy
```

Isi password yang kuat (pertanyaan lain boleh dikosongkan dengan Enter).

### 4.3 Pakai kunci SSH (bukan password)

**Di komputer Anda** buat kunci (lewati jika sudah punya `id_ed25519`):

```powershell
ssh-keygen -t ed25519 -C "aict-vps"
```

Tekan Enter untuk lokasi bawaan dan isi passphrase. Kirim kunci publik ke user `deploy` (ganti `IP_VPS`; perintah ini meminta password `deploy` sekali):

```powershell
type $env:USERPROFILE\.ssh\id_ed25519.pub | ssh deploy@IP_VPS "mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys"
```

> Di Mac/Linux cukup: `ssh-copy-id deploy@IP_VPS`

**Buka terminal BARU** dan uji:

```powershell
ssh deploy@IP_VPS
```

Jika masuk **tanpa diminta password akun** (hanya passphrase kunci, bila Anda mengisinya), lanjut. **Jangan tutup sesi `root` sebelum ini berhasil.**

### 4.4 Matikan login root dan login dengan password

Sebagai `deploy` di server:

```bash
sudo nano /etc/ssh/sshd_config.d/99-hardening.conf
```

Isi:

```
PermitRootLogin no
PasswordAuthentication no
```

Simpan (`Ctrl+O`, Enter, `Ctrl+X`), uji konfigurasi lalu muat ulang:

```bash
sudo sshd -t && sudo systemctl reload ssh
```

> Perintah `sshd -t` tidak menampilkan apa pun jika benar. Jika ada galat, perbaiki dulu sebelum `reload`.
> Uji lagi dari terminal baru bahwa `ssh deploy@IP_VPS` masih berhasil.

### 4.5 Firewall

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
sudo ufw status
```

Jawab `y` saat diminta. Hanya port **22 (SSH)**, **80**, dan **443** yang terbuka. Port aplikasi (3010, 4000) **tidak** dibuka.

### 4.6 Pembaruan keamanan otomatis dan perlindungan SSH

```bash
sudo apt install -y unattended-upgrades fail2ban
sudo dpkg-reconfigure -plow unattended-upgrades
```

Pilih **Yes**. `fail2ban` otomatis memblokir IP yang berkali-kali gagal login SSH.

### 4.7 (Opsional) Swap untuk VPS 1 GB

```bash
sudo fallocate -l 1G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

**✅ Periksa:** `sudo ufw status` menampilkan `Status: active` dengan 22, 80, 443; dan Anda bisa `ssh deploy@IP_VPS` dengan kunci.

---

## 5. Pasang perangkat lunak

Semua sebagai user `deploy` (pakai `sudo`).

### 5.1 Paket dasar

```bash
sudo apt install -y git curl sqlite3 gnupg openssl ca-certificates
```

### 5.2 Node.js 24 LTS

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs
node -v
npm -v
```

`node -v` harus menampilkan **v24.x** (apa pun asalkan ≥ v22.13).

### 5.3 Caddy (web server + HTTPS otomatis)

```bash
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update
sudo apt install -y caddy
```

> Perintah di atas mengikuti petunjuk resmi di <https://caddyserver.com/docs/install#debian-ubuntu-raspbian>. Jika petunjuk resminya berubah, ikuti yang terbaru di sana.

**✅ Periksa:**

```bash
node -v && git --version && sqlite3 --version && caddy version
```

Semuanya menampilkan nomor versi.

---

## 6. Siapkan user dan folder aplikasi

Aplikasi berjalan sebagai user sistem **`aict`** yang tidak bisa login dan hanya boleh menulis di folder datanya.

```bash
# user layanan
sudo adduser --system --group --home /var/lib/aict --shell /usr/sbin/nologin aict

# folder
sudo mkdir -p /srv/aict
sudo mkdir -p /etc/aict
sudo mkdir -p /var/lib/aict/website/data /var/lib/aict/website/uploads /var/lib/aict/member/data
sudo mkdir -p /var/backups/aict

# kepemilikan dan izin
sudo chown deploy:deploy /srv/aict
sudo chown -R aict:aict /var/lib/aict
sudo chown root:aict /etc/aict && sudo chmod 750 /etc/aict
sudo chmod 700 /var/backups/aict
```

Susunan folder yang dihasilkan:

```
/srv/aict/website            kode Website            (milik deploy, dibaca aict)
/srv/aict/member             kode Member Portal      (milik deploy, dibaca aict)
/etc/aict/website.env        konfigurasi + rahasia   (root:aict, mode 640)
/etc/aict/member.env
/var/lib/aict/website/data   database Website + kunci sesi
/var/lib/aict/website/uploads  gambar & dokumen resmi
/var/lib/aict/member/data    database Member + foto anggota + kunci
/var/backups/aict            arsip cadangan harian   (root saja)
```

**✅ Periksa:** `ls -ld /srv/aict /etc/aict /var/lib/aict/*` menampilkan pemilik seperti di atas.

---

## 7. Ambil kode dari GitHub

### 7.1 Website (repositori publik)

```bash
git clone https://github.com/zovoranexia/aict-tl.git /srv/aict/website
```

### 7.2 Member Portal (repositori **privat**): pakai *deploy key*

*Deploy key* adalah kunci SSH khusus server ini yang hanya boleh **membaca** satu repositori.

```bash
ssh-keygen -t ed25519 -C "vps-aict-member" -f ~/.ssh/aict_member -N ""
cat ~/.ssh/aict_member.pub
```

Salin satu baris keluarannya (diawali `ssh-ed25519`). Lalu **di browser**:

1. Buka `https://github.com/zovoranexia/aict-tl-member` → **Settings** → **Deploy keys** → **Add deploy key**.
2. *Title*: `vps-aict`, tempel kuncinya, **jangan** centang *Allow write access*, klik **Add key**.

Kembali di server, daftarkan kunci itu untuk GitHub:

```bash
cat >> ~/.ssh/config <<'EOF'
Host github-aict-member
  HostName github.com
  User git
  IdentityFile ~/.ssh/aict_member
  IdentitiesOnly yes
EOF
chmod 600 ~/.ssh/config
ssh -T git@github-aict-member
```

Jawab `yes` untuk fingerprint GitHub. Pesan `Hi zovoranexia/aict-tl-member! You've successfully authenticated...` berarti berhasil. Lalu:

```bash
git clone git@github-aict-member:zovoranexia/aict-tl-member.git /srv/aict/member
```

**✅ Periksa:** `ls /srv/aict/member/package.json` harus menampilkan berkas itu. Jika muncul `No such file or directory`, clone di atas belum berhasil; jangan lanjut ke 7.3 sebelum berhasil. Penyebab umum: `Permission denied (publickey)` (deploy key belum ditambahkan di repositori yang benar atau nama `Host` di `~/.ssh/config` tidak sama dengan yang dipakai pada perintah `git clone`).

### 7.3 Pasang dependensi

```bash
cd /srv/aict/website && npm ci --omit=dev --no-audit --no-fund
cd /srv/aict/member  && npm ci --omit=dev --no-audit --no-fund
```

> Semua dependensi ditulis dengan JavaScript murni, jadi **tidak perlu** kompiler (`build-essential`).

**✅ Periksa:**

```bash
ls /srv/aict/website/server /srv/aict/member/server
ls /srv/aict/website/deploy /srv/aict/website/docs
```

---

## 8. Isi file konfigurasi (.env)

Konfigurasi dan rahasia ada di `/etc/aict/*.env`, **bukan** di dalam kode. Berkas contoh tersedia di `deploy/env/`.

### 8.1 Website

```bash
sudo cp /srv/aict/website/deploy/env/website.env.example /etc/aict/website.env
sudo chown root:aict /etc/aict/website.env && sudo chmod 640 /etc/aict/website.env

# isi kunci sesi acak
sudo sed -i "s|^JWT_SECRET=.*|JWT_SECRET=$(openssl rand -hex 32)|" /etc/aict/website.env

sudo nano /etc/aict/website.env
```

Yang **wajib Anda ubah** di editor:

| Variabel | Isi |
|---|---|
| `PUBLIC_URL` | `https://ict.org.tl` (domain Anda) |
| `ADMIN_EMAIL` | email Super Admin pertama |
| `ADMIN_PASSWORD` | kata sandi awal yang kuat (huruf + angka, ≥ 10 karakter) |
| `BREVO_API_KEY` | API key dari Bagian 2 |
| `BREVO_SENDER_EMAIL` | pengirim yang sudah diverifikasi, mis. `no-reply@ict.org.tl` |

Variabel lain (`PORT=3010`, `HOST=127.0.0.1`, `TRUST_PROXY=true`, `DATA_DIR`, `UPLOAD_DIR`, `NODE_ENV=production`) sudah benar; biarkan.

### 8.2 Member Portal

```bash
sudo cp /srv/aict/website/deploy/env/member.env.example /etc/aict/member.env
sudo chown root:aict /etc/aict/member.env && sudo chmod 640 /etc/aict/member.env

sudo sed -i "s|^JWT_SECRET=.*|JWT_SECRET=$(openssl rand -hex 32)|"  /etc/aict/member.env
sudo sed -i "s|^CARD_SECRET=.*|CARD_SECRET=$(openssl rand -hex 32)|" /etc/aict/member.env

sudo nano /etc/aict/member.env
```

(Berkas contoh untuk kedua aplikasi disimpan di repositori **Website**, folder `deploy/env/`.)

Yang **wajib Anda ubah**:

| Variabel | Isi |
|---|---|
| `PUBLIC_URL` | `https://member.ict.org.tl` — **tertanam di QR kartu, jangan diubah setelah kartu dicetak** |
| `WEBSITE_URL` | `https://ict.org.tl` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Super Admin pertama (login ke `/staff/`) |
| `BREVO_API_KEY`, `BREVO_SENDER_EMAIL` | sama seperti Website |

> ⚠️ **`CARD_SECRET`** menentukan pola anti-pemalsuan dan **kode keamanan** pada kartu. Jika hilang atau berubah, semua kartu yang sudah dicetak tidak lagi lolos pemeriksaan kode.
> **Salin sekarang ke pengelola kata sandi:** `sudo grep CARD_SECRET /etc/aict/member.env`

### 8.3 Aturan penulisan file `.env`

- Satu `KUNCI=nilai` per baris, **tanpa tanda kutip** dan **tanpa spasi** di sekitar `=`.
- Baris yang diawali `#` adalah komentar.
- Setelah mengubah `.env`, **restart service** (Bagian 9) agar berlaku.

**✅ Periksa:** nilai tidak lagi berisi tulisan `PASTE_...` atau `CHOOSE_...`:

```bash
sudo grep -nE "PASTE_|CHOOSE_" /etc/aict/*.env || echo "semua sudah diisi"
```

---

## 9. Jalankan aplikasi sebagai service

*Service* systemd membuat aplikasi **menyala otomatis saat server hidup** dan **dihidupkan ulang bila crash**.

```bash
sudo cp /srv/aict/website/deploy/systemd/aict-website.service /etc/systemd/system/
sudo cp /srv/aict/website/deploy/systemd/aict-member.service  /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now aict-website aict-member
```

Lihat statusnya:

```bash
systemctl status aict-website aict-member --no-pager
```

Keduanya harus **`active (running)`**. Lihat log (tombol `q` untuk keluar):

```bash
sudo journalctl -u aict-website -n 30 --no-pager
sudo journalctl -u aict-member  -n 30 --no-pager
```

Yang normal terlihat:

- Website: `First run: super admin account created` dan `AICT-TL website running → http://127.0.0.1:3010`
- Member: `AICT-TL Member Portal → http://127.0.0.1:4000`; bila Brevo belum diisi muncul peringatan `Brevo is not configured` (wajar untuk sementara).
- Peringatan `ExperimentalWarning: SQLite is an experimental feature` **tidak berbahaya**.

**✅ Periksa dari server:**

```bash
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3010/
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:4000/
```

Keduanya menampilkan `200`. Dan dari **komputer Anda**, port itu tidak boleh terbuka: `Test-NetConnection IP_VPS -Port 3010` harus gagal.

---

## 10. Pasang Caddy (HTTPS otomatis)

Caddy menerima koneksi di port 80/443, mengurus sertifikat HTTPS (Let's Encrypt), dan meneruskan ke aplikasi.

```bash
sudo cp /srv/aict/website/deploy/caddy/Caddyfile /etc/caddy/Caddyfile
sudo nano /etc/caddy/Caddyfile
```

Ganti **semua** `ict.org.tl` dengan domain Anda (4 tempat: email, `www`, domain utama, subdomain `member`). Atau sekaligus. Isi `DOMAIN` dengan domain **asli** Anda (tanpa `www`, tanpa `https://`), lalu jalankan keduanya sebagai satu blok:

```bash
DOMAIN=contoh.tl        # <- ganti dengan domain asli Anda
sudo sed -i "s/ict\.org\.tl/$DOMAIN/g" /etc/caddy/Caddyfile
grep -n "$DOMAIN" /etc/caddy/Caddyfile
```

> ⚠️ Jangan menyalin kata `DOMAIN_ANDA` atau `domain_anda` apa adanya. Itu hanya contoh, dan Caddy akan mencoba meminta sertifikat untuk domain palsu itu.

**✅ Periksa dulu sebelum lanjut:** `grep -c "ict.org.tl" /etc/caddy/Caddyfile` harus `0` (kecuali domain Anda memang `ict.org.tl`), dan baris `www.`, domain utama, serta `member.` harus berisi domain asli Anda dalam teks biasa (tanpa tanda `[...]` atau `(https://...)`; itu sisa salinan dari tampilan yang mengubah teks menjadi tautan).

Uji dan muat ulang:

```bash
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
sudo journalctl -u caddy -n 30 --no-pager
```

Di log harus terlihat sertifikat berhasil diperoleh (`certificate obtained successfully`). Jika DNS belum menunjuk ke server, pemerolehan sertifikat gagal; perbaiki DNS (Bagian 3) lalu `sudo systemctl reload caddy`.

**✅ Periksa di browser:**

- `https://ict.org.tl` → situs AICT-TL (ikon gembok, tanpa peringatan).
- `https://member.ict.org.tl` → halaman Member Portal.
- `http://ict.org.tl` otomatis berpindah ke `https://`.

---

## 11. Login pertama dan konfigurasi aplikasi

### 11.1 Website: `https://ict.org.tl/admin/`

1. Login dengan `ADMIN_EMAIL` dan `ADMIN_PASSWORD` dari `/etc/aict/website.env`.
2. Pilih bahasa di pojok kanan atas (TET · PT · EN · ID).
3. Buka **Pengaturan website** (*Site settings*) dan isi data kontak:

![Pengaturan website](img/website-pengaturan.jpg)

   | Kolom | Isi |
   |---|---|
   | Alamat (4 bahasa) | alamat sekretariat |
   | Nomor telepon | pisahkan dengan koma |
   | Email publik | tampil di situs hanya jika diisi |
   | Website | `https://ict.org.tl` |
   | **URL Portal Anggota** | `https://member.ict.org.tl` (tombol "Buka Portal Anggota" di beranda) |
   | Media sosial | opsional; ikon muncul di situs dan footer jika diisi |

4. Buat akun untuk tim di **Pengguna → Pengguna baru** (jangan berbagi satu akun). Pilih **role** sesuai tugas:

   | Role | Untuk |
   |---|---|
   | Administrator | pengelola penuh konten, tanpa kelola user/role |
   | Editor | menulis dan menerbitkan berita, agenda, dokumen |
   | Contributor | menulis draf berita (editor yang menerbitkan) |
   | Membership Officer | pesan kontak, pendaftar acara |
   | Viewer | hanya melihat |

5. Isi konten: **Berita**, **Acara** (agenda + pendaftaran online), **Dokumen** (unggah Estatuto lalu ubah status ke *Terbit*), **Tim**, **Mitra**.
6. **Ganti kata sandi awal:** klik nama Anda (kanan atas) → **Ubah kata sandi** → pakai kata sandi pribadi yang baru.
7. Bersihkan kata sandi awal dari file konfigurasi (nilainya hanya dipakai saat database masih kosong):

```bash
sudo sed -i '/^ADMIN_PASSWORD=/d' /etc/aict/website.env
sudo systemctl restart aict-website
```

> Dashboard admin **Website** belum punya 2FA, jadi pakai kata sandi panjang dan unik.

### 11.2 Member Portal: `https://member.ict.org.tl/staff/`

1. Login dengan `ADMIN_EMAIL` dan `ADMIN_PASSWORD` dari `/etc/aict/member.env`.
2. **Aktifkan 2FA (wajib di produksi).** Anda akan diarahkan ke pengaturan 2FA saat login pertama:

![Akun dan 2FA](img/member-akun-2fa.jpg)

   *(Tangkapan layar dari lingkungan uji tanpa mode produksi: di produksi halaman ini muncul otomatis dan wajib diselesaikan.)*

   - Pasang aplikasi *authenticator* di ponsel (Google Authenticator, Microsoft Authenticator, Aegis, dll.).
   - Pindai kode QR (atau ketik kunci manual), lalu masukkan kode 6 digit.
   - **Simpan 8 kode pemulihan** di tempat aman (tampil hanya sekali). Kode ini dipakai bila ponsel hilang.
3. Buka **Pengaturan** dan periksa bagian **Email (Brevo)**:

![Pengaturan Member Portal](img/member-pengaturan.jpg)

   - Jika badge **"Belum dikonfigurasi"** → `BREVO_API_KEY`/`BREVO_SENDER_EMAIL` di `/etc/aict/member.env` belum benar atau service belum di-restart.
   - Jika sudah aktif, klik **Kirim email uji ke saya** dan pastikan email masuk (periksa folder spam sekali).
4. Atur nilai organisasi di halaman yang sama:

   | Pengaturan | Catatan |
   |---|---|
   | Masa berlaku kartu (tahun) | bawaan 3 |
   | Kontribusi kartu fisik | teks bebas, mis. "USD 5", dan deskripsi 4 bahasa |
   | Iuran bulanan | nominal, mata uang (USD), tanggal pengingat (bawaan 20, 25, 30), jam kirim |
   | Perpanjangan kartu | berapa hari sebelum kedaluwarsa dibuka (bawaan 90) |
   | Kuitansi | kirim PDF otomatis ke anggota atau tidak |

5. Buat akun staf di **Akun staf** (jangan berbagi akun). Setiap staf akan diminta mengatur 2FA di login pertamanya.

   | Role | Hak |
   |---|---|
   | Super Admin | semua, termasuk akun staf, pengaturan, audit |
   | Membership Officer | tinjau/setujui pendaftar, kelola anggota dan acara |
   | Reception / Check-in | hanya layar penerima tamu |
   | Card Officer | antrean cetak kartu fisik |
   | Treasurer | iuran, kwitansi, laporan |
   | Viewer | hanya membaca |

6. Bersihkan kata sandi awal:

```bash
sudo sed -i '/^ADMIN_PASSWORD=/d' /etc/aict/member.env
sudo systemctl restart aict-member
```

### 11.3 Uji alur anggota dari ujung ke ujung

Lakukan sekali sebelum diumumkan:

1. Buka `https://member.ict.org.tl` di jendela *incognito* → **Daftar** dengan email uji → klik tautan verifikasi di email.
2. Lengkapi aplikasi (foto, data) dan kirim. Di konsol staf, **setujui** aplikasi itu.
3. Di portal, unduh **kartu PDF**. **Pindai QR-nya dengan ponsel**: alamat yang terbuka harus `https://member.ict.org.tl/verify/...` dan menampilkan "Anggota terdaftar".
4. Catat iuran satu bulan sebagai Treasurer → kwitansi PDF terkirim ke email uji.
5. Di Website, buat acara uji dengan pendaftaran online → daftar sebagai pengunjung → email konfirmasi tiba dan tautan **batal** berfungsi. Hapus acara uji setelahnya.
6. Hapus data uji (anggota uji dihapus lewat *Hapus akun* di portal atau oleh staf).

**✅ Periksa:** semua langkah di atas berhasil, dan QR kartu menunjuk ke domain produksi.

---

## 12. Cadangan (backup) harian

![Alur cadangan](img/backup.svg)

Yang dicadangkan: **database** (SQLite, disalin dengan aman saat aplikasi jalan), **foto anggota**, **gambar dan dokumen** Website, **kunci rahasia** (`.jwt-secret`, `.card-secret`), dan **berkas `/etc/aict/*.env`**. Arsip disimpan 14 hari.

### 12.1 Pasang skrip dan timer

```bash
sudo install -m 750 -o root -g root /srv/aict/website/deploy/scripts/backup.sh /usr/local/sbin/aict-backup
sudo cp /srv/aict/website/deploy/systemd/aict-backup.service /etc/systemd/system/
sudo cp /srv/aict/website/deploy/systemd/aict-backup.timer   /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now aict-backup.timer
```

> Skrip dipasang sebagai milik `root` di `/usr/local/sbin`, **bukan** dijalankan dari folder `/srv/aict`, supaya user lain tidak bisa mengubah skrip yang dijalankan sebagai root.

### 12.2 Enkripsi arsip (sangat disarankan)

Arsip berisi data pribadi anggota dan rahasia. Enkripsi dengan GPG:

```bash
sudo bash -c 'umask 077; openssl rand -base64 32 > /root/.aict-backup-pass'
sudo cat /root/.aict-backup-pass          # SALIN ke pengelola kata sandi sekarang
sudo tee /etc/default/aict-backup >/dev/null <<'EOF'
BACKUP_PASSPHRASE_FILE=/root/.aict-backup-pass
BACKUP_GROUP=deploy
EOF
```

> ⚠️ **Tanpa kata sandi ini arsip terenkripsi tidak bisa dibuka.** Simpan salinannya di luar server.
> `BACKUP_GROUP=deploy` membuat arsip dapat diunduh dengan akun `deploy` (lewat `scp`). Atur folder: `sudo chgrp deploy /var/backups/aict && sudo chmod 750 /var/backups/aict`.

### 12.3 Jalankan sekali dan periksa

```bash
sudo systemctl start aict-backup.service
sudo ls -lh /var/backups/aict
systemctl list-timers aict-backup.timer
```

Harus ada tiga arsip (`website-…`, `member-…`, `config-…`, berakhiran `.tar.gz.gpg`) dan timer terjadwal berikutnya pukul ~02:30.

### 12.4 Simpan salinan DI LUAR server (wajib)

Cadangan di disk yang sama tidak menyelamatkan Anda jika VPS hilang. Pilih salah satu:

**A. Unduh berkala ke komputer Anda** (di komputer Anda; ganti `IP_VPS`):

```powershell
scp "deploy@IP_VPS:/var/backups/aict/*-$(Get-Date -Format yyyyMMdd)*" .
```

atau tanpa filter tanggal: `scp "deploy@IP_VPS:/var/backups/aict/*" C:\Cadangan-AICT\`

**B. Otomatis ke Google Drive / penyimpanan lain dengan rclone:**

```bash
curl https://rclone.org/install.sh | sudo bash
sudo rclone config          # ikuti wizard: buat remote bernama "gdrive"
echo 'RCLONE_REMOTE=gdrive:aict-backups' | sudo tee -a /etc/default/aict-backup
```

Untuk login Google dari server tanpa browser, pakai `rclone authorize "drive"` di komputer Anda seperti dijelaskan wizard rclone. Setelah itu cadangan otomatis ikut disalin tiap malam.

### 12.5 Memulihkan dari cadangan

> Latih prosedur ini **sekali** sekarang (di server uji atau sebelum dipakai nyata), bukan saat darurat.

Contoh memulihkan **Member Portal** (Website sama, ganti nama file/folder):

```bash
# 1. buka arsip ke folder sementara
mkdir -p /tmp/restore && cd /tmp/restore
sudo gpg --batch --pinentry-mode loopback --passphrase-file /root/.aict-backup-pass \
  -d /var/backups/aict/member-AAAAMMDD-JJMMDD.tar.gz.gpg | tar -xz

# 2. hentikan aplikasi, ganti data
sudo systemctl stop aict-member
sudo rm -f /var/lib/aict/member/data/member-portal.db-wal /var/lib/aict/member/data/member-portal.db-shm
sudo cp member/member-portal.db /var/lib/aict/member/data/
sudo cp -a member/photos/. /var/lib/aict/member/data/photos/
sudo cp -p member/.jwt-secret member/.card-secret /var/lib/aict/member/data/ 2>/dev/null || true

# 3. perbaiki kepemilikan dan nyalakan
sudo chown -R aict:aict /var/lib/aict/member
sudo systemctl start aict-member
sudo rm -rf /tmp/restore
```

Untuk **Website**: berkas database `aict-tl.db`, folder `uploads` dikembalikan ke `/var/lib/aict/website/uploads`, dan service `aict-website`. Arsip `config-…` berisi salinan `/etc/aict/*.env` bila server baru perlu dibangun dari nol.

**Server baru dari nol?** Ulangi Bagian 4–10, lalu pulihkan data (Bagian 12.5) **sebelum** menyalakan service pertama kali, dan pakai `CARD_SECRET` yang sama.

---

## 13. Memperbarui aplikasi

Jika ada perubahan kode di GitHub, perbarui **satu aplikasi per kali** sebagai user `deploy`:

```bash
bash /srv/aict/website/deploy/scripts/update.sh website
bash /srv/aict/website/deploy/scripts/update.sh member
```

> ⚠️ Jalankan **tanpa `sudo`**. Skrip memakai `sudo` sendiri hanya untuk cadangan dan restart. Jika seluruhnya dijalankan sebagai root, berkas hasil `git pull` menjadi milik root dan pembaruan berikutnya gagal.

Skrip itu: (1) menampilkan daftar perubahan, (2) **membuat cadangan dulu**, (3) `git pull` (hanya fast-forward), (4) `npm ci`, (5) me-restart service, (6) memeriksa aplikasi menjawab. Jika gagal menjawab, skrip mencetak perintah **rollback** ke versi sebelumnya.

Setelah rollback manual (`git checkout <versi-lama>`), sebelum update berikutnya kembalikan ke cabang utama:

```bash
cd /srv/aict/member && git checkout main
```

Jika `.env` perlu variabel baru (disebut di catatan rilis/README), tambahkan di `/etc/aict/*.env` lalu `sudo systemctl restart aict-<nama>`.

---

## 14. Pemantauan dan perawatan

**Cek kesehatan sekilas:**

```bash
bash /srv/aict/website/deploy/scripts/healthcheck.sh ict.org.tl member.ict.org.tl
```

Memeriksa service, port, HTTPS, umur cadangan terakhir, dan penggunaan disk (menampilkan **OK/FAIL** per baris).

**Perintah harian yang berguna:**

| Tujuan | Perintah |
|---|---|
| Status | `systemctl status aict-website aict-member caddy --no-pager` |
| Log langsung | `sudo journalctl -u aict-member -f` (keluar dengan `Ctrl+C`) |
| Log 100 baris terakhir | `sudo journalctl -u aict-website -n 100 --no-pager` |
| Restart | `sudo systemctl restart aict-member` |
| Ruang disk | `df -h /` dan `sudo du -sh /var/lib/aict/* /var/backups/aict` |
| Batasi ukuran log | `sudo journalctl --vacuum-size=300M` |

**Pemantauan dari luar (disarankan):** daftarkan `https://ict.org.tl/` dan `https://member.ict.org.tl/` di layanan gratis seperti UptimeRobot atau Better Stack supaya Anda mendapat email jika situs mati.

**Rutinitas:**

- **Bulanan:** `sudo apt update && sudo apt upgrade -y`, lalu `sudo reboot` bila diminta (aplikasi menyala sendiri).
- **Per kuartal:** latih pemulihan cadangan (Bagian 12.5) dan unduh salinan cadangan ke luar server.
- **Setelah ada staf berhenti:** nonaktifkan akunnya di Website (*Pengguna*) dan Member Portal (*Akun staf*).
- **Sertifikat HTTPS** diperbarui otomatis oleh Caddy; tidak perlu tindakan.

---

## 15. Pemecahan masalah

| Gejala | Penyebab umum | Solusi |
|---|---|---|
| `502 Bad Gateway` di browser | Aplikasi mati atau salah port | `systemctl status aict-member`; `sudo journalctl -u aict-member -n 50`; pastikan `PORT` di `.env` = port di Caddyfile (3010 / 4000) |
| Caddy gagal mendapat sertifikat | DNS belum menunjuk ke server, atau port 80/443 tertutup | `nslookup domain`; `sudo ufw status`; lalu `sudo systemctl reload caddy` |
| Service gagal start, log: `No such built-in module: node:sqlite` | Node.js terlalu lama | `node -v` harus ≥ 22.13; pasang ulang Node 24 (Bagian 5.2) |
| Service gagal start: `EACCES` / `permission denied` pada data | Kepemilikan folder data salah | `sudo chown -R aict:aict /var/lib/aict` lalu restart |
| Service gagal start: `EADDRINUSE` | Port dipakai proses lain | `sudo ss -ltnp \| grep -E '3010\|4000'` |
| Login berhasil tetapi langsung keluar lagi | Cookie `Secure` butuh HTTPS; atau `TRUST_PROXY` salah | Akses lewat `https://`; pastikan `TRUST_PROXY=true` dan `NODE_ENV=production` |
| "Too many requests" untuk banyak orang sekaligus | IP semua pengunjung terlihat sama | `TRUST_PROXY=true` di `.env` + restart; Caddy harus satu-satunya proxy |
| Email tidak terkirim | API key/pengirim salah, domain belum terautentikasi, atau IP diblokir | Badge Brevo di **Pengaturan**; `sudo journalctl -u aict-member \| grep -i brevo`; periksa *Authorised IPs* di Brevo (Bagian 2) |
| Email masuk ke spam | DKIM/DMARC belum terpasang | Lengkapi record DNS dari Brevo (Bagian 2–3) |
| `PUBLIC_URL is not configured` | `PUBLIC_URL` kosong di `member.env` | Isi lalu restart (kartu butuh alamat ini) |
| Staf gagal login 2FA setelah mengganti `JWT_SECRET` atau memulihkan DB tanpa `.jwt-secret` | Rahasia 2FA terenkripsi dengan kunci sesi | Pulihkan `.jwt-secret` lama; atau Super Admin **Reset 2FA** staf itu |
| Kode keamanan kartu lama "tidak cocok" | `CARD_SECRET` berubah | Kembalikan `CARD_SECRET` lama (dari pengelola kata sandi/cadangan) |
| Unggah dokumen gagal | Berkas > 15 MB atau bukan PDF/DOCX/XLSX | Perkecil berkas; Caddy membatasi 20 MB |
| Perubahan `.env` tidak berlaku | Service belum di-restart | `sudo systemctl restart aict-<nama>` |
| Mode offline penerima tamu tidak membuka halaman tanpa internet | Service worker butuh HTTPS dan sekali dibuka saat online | Buka `/staff/` sekali saat online di perangkat itu; gunakan `https://` |
| Kamera tidak bisa memindai QR | Browser mewajibkan HTTPS untuk kamera | Pakai `https://member…` dan izinkan kamera |

Jika masih buntu, kumpulkan keluaran ini lalu minta bantuan:

```bash
systemctl status aict-website aict-member caddy --no-pager
sudo journalctl -u aict-website -u aict-member -u caddy -n 100 --no-pager
```

> **Jangan** menempelkan isi `/etc/aict/*.env` ke chat/forum: berisi rahasia.

---

## 16. Memindahkan data dari komputer lokal (opsional)

Biasanya server produksi **dimulai bersih**. Pindahkan data lokal hanya bila itu data nyata.

> ⚠️ Kartu yang sudah dicetak dengan alamat `localhost` **tidak akan bisa diverifikasi** di domain produksi: QR-nya memuat alamat lama. Cetak ulang kartu setelah pindah, dan pakai `CARD_SECRET` yang sama jika kode kartu harus tetap cocok.

**Di komputer Anda (Windows)**, kirim file (ganti `IP_VPS`):

```powershell
scp D:\AICT-TL\Website\data\aict-tl.db deploy@IP_VPS:/tmp/
scp D:\AICT-TL\WebApps\Member\data\member-portal.db deploy@IP_VPS:/tmp/
scp -r D:\AICT-TL\WebApps\Member\data\photos deploy@IP_VPS:/tmp/member-photos
```

> Hentikan server lokal lebih dulu agar database tidak sedang ditulis. Jika ada file `-wal`/`-shm`, jalankan dulu server lokal sebentar lalu tutup dengan normal, atau salin juga kedua file itu.

**Di server:**

```bash
sudo systemctl stop aict-website aict-member
sudo cp /tmp/aict-tl.db /var/lib/aict/website/data/
sudo cp /tmp/member-portal.db /var/lib/aict/member/data/
sudo cp -a /tmp/member-photos/. /var/lib/aict/member/data/photos/
sudo chown -R aict:aict /var/lib/aict
sudo rm -f /tmp/aict-tl.db /tmp/member-portal.db && rm -rf /tmp/member-photos
sudo systemctl start aict-website aict-member
```

Migrasi skema berjalan otomatis saat aplikasi start. Akun Super Admin dari data lokal tetap berlaku (variabel `ADMIN_*` diabaikan karena database sudah berisi pengguna).

---

## 17. Daftar periksa akhir

**Keamanan**

- [ ] Login `root` dan login password SSH dimatikan; hanya kunci SSH
- [ ] `sudo ufw status`: hanya 22, 80, 443
- [ ] `/etc/aict/*.env` berizin `640` (`root:aict`); baris `ADMIN_PASSWORD` sudah dihapus
- [ ] 2FA aktif untuk **semua** staf Member Portal; kode pemulihan tersimpan
- [ ] Kata sandi awal Website sudah diganti
- [ ] `CARD_SECRET`, API key Brevo, dan kata sandi cadangan tersimpan di pengelola kata sandi

**Fungsi**

- [ ] `https://ict.org.tl` dan `https://member.ict.org.tl` terbuka dengan gembok HTTPS
- [ ] Email uji dari Pengaturan Member Portal masuk; tidak di spam
- [ ] Alur anggota (Bagian 11.3) berhasil, termasuk **QR kartu** → domain produksi
- [ ] Tombol "Buka Portal Anggota" di website mengarah ke portal
- [ ] Estatuto dan dokumen resmi sudah diunggah dan diterbitkan

**Operasi**

- [ ] Cadangan pertama sudah jalan dan **terenkripsi**; salinan di luar server tersedia
- [ ] Latihan pemulihan sudah dilakukan sekali
- [ ] Pemantau uptime eksternal terpasang
- [ ] Teks **Kebijakan Privasi** (`/privacy` di Website, `/privacy.html` di portal) sudah **ditinjau penasihat hukum**
- [ ] Terjemahan Tetum/Portugis/Indonesia sudah ditinjau penutur asli

---

## 18. Lampiran

### 18.1 Variabel lingkungan

**Website** (`/etc/aict/website.env`)

| Variabel | Wajib | Fungsi |
|---|---|---|
| `NODE_ENV=production` | ya | cookie `Secure`, CSP ketat |
| `PORT` | ya | 3010 |
| `HOST` | disarankan | `127.0.0.1` agar hanya Caddy yang bisa mengakses |
| `TRUST_PROXY=true` | ya | percaya satu proxy (Caddy) untuk IP asli |
| `DATA_DIR`, `UPLOAD_DIR` | ya | lokasi database dan unggahan |
| `PUBLIC_URL` | ya | dasar tautan di email (pembatalan pendaftaran) |
| `JWT_SECRET` | ya | ≥ 32 karakter; otomatis dibuat di `DATA_DIR/.jwt-secret` bila kosong |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | sekali | Super Admin pertama (hanya bila database kosong) |
| `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME` | untuk email | pengirim transaksi |
| `REGISTER_RATE_LIMIT` | tidak | batas pendaftaran acara per IP/15 menit (30) |

**Member Portal** (`/etc/aict/member.env`)

| Variabel | Wajib | Fungsi |
|---|---|---|
| `NODE_ENV=production` | ya | cookie `Secure`; 2FA staf wajib |
| `PORT`, `HOST`, `TRUST_PROXY`, `DATA_DIR` | ya | seperti Website; `PORT=4000` |
| `PUBLIC_URL` | **ya** | alamat tertanam di QR kartu — tetapkan sebelum cetak |
| `WEBSITE_URL` | disarankan | tautan "Website AICT-TL" di portal |
| `JWT_SECRET` | ya | ≥ 32 karakter |
| `CARD_SECRET` | **ya** | ≥ 32 karakter; pola & kode keamanan kartu; **jangan hilang** |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | sekali | Super Admin pertama |
| `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME` | untuk email | verifikasi, reset, kwitansi, pengingat |
| `DUES_TIMEZONE` | tidak | zona jadwal (bawaan `Asia/Dili`) |
| `REQUIRE_STAFF_2FA` | tidak | `0` mematikan kewajiban 2FA (hanya darurat) |
| `DUES_SCHEDULER=off` | tidak | mematikan penjadwal pengingat |

### 18.2 Berkas pendukung di repositori

| Berkas | Fungsi |
|---|---|
| `deploy/env/website.env.example`, `member.env.example` | contoh konfigurasi |
| `deploy/systemd/aict-website.service`, `aict-member.service` | service aplikasi |
| `deploy/systemd/aict-backup.service`, `.timer` | cadangan harian |
| `deploy/caddy/Caddyfile` | proxy HTTPS dua domain |
| `deploy/scripts/backup.sh` | cadangan (dipasang ke `/usr/local/sbin/aict-backup`) |
| `deploy/scripts/update.sh` | pembaruan dengan cadangan + rollback |
| `deploy/scripts/healthcheck.sh` | pemeriksaan kesehatan |

### 18.3 Catatan kejujuran tentang panduan ini

- Aplikasi diuji (tes otomatis dan di browser) pada Node.js **26** dan **24** (versi minimum **22.13** menurut `engines` belum diuji); skrip cadangan diuji logikanya dengan `sqlite3` tiruan dan enkripsi GPG; sintaks skrip bash diperiksa. **Panduan ini belum dijalankan penuh di VPS Ubuntu sungguhan** oleh penyusunnya. Jika ada langkah yang berbeda di server Anda (versi paket, nama menu Brevo/penyedia VPS), ikuti pesan galatnya dan perbaiki panduan ini.
- Mode offline penerima tamu (service worker) dan pemindaian kamera **belum diuji di perangkat nyata**; uji di tablet/ponsel yang akan dipakai sebelum hari-H.
